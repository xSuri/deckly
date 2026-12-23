import { h, icon, haptic, timeAgo, copyText } from "./utils.js";
import { state, on, isGuest, setPref } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { confirmDialog } from "./ui/dialog.js";
import { toggleRow, createSegmented } from "./ui/controls.js";
import { panelAddresses, loadQr, pinFirst } from "./connect.js";
import { hasPin } from "./pin-form.js";
import { tr } from "./i18n.js";

const ID_KEY = "deckly-push-id";

function platform() {
  const iPadOS = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) || iPadOS) return "ios";
  if (/Android/.test(navigator.userAgent)) return "android";
  return "pc";
}
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const onSecure = () => location.protocol === "https:";
const pushable = () => window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function keyBytes(b64) {
  const s = b64.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function endpointId(endpoint) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
}

async function currentSub() {
  if (!pushable()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription().catch(() => null) : null;
}

const storedId = () => {
  try {
    return localStorage.getItem(ID_KEY) || "";
  } catch {
    return "";
  }
};
const storeId = (id) => {
  try {
    localStorage.setItem(ID_KEY, id);
  } catch {
  }
};

async function subscribeHere(key) {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") {
    throw new Error(perm === "denied" ? tr("Powiadomienia są wyłączone w ustawieniach telefonu") : tr("Bez zgody telefon nie pokaże powiadomień"));
  }
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const old = await reg.pushManager.getSubscription();
  if (old) await old.unsubscribe().catch(() => {});
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  const res = await api("/push/subscribe", { method: "POST", body: { subscription: sub.toJSON(), replaces: storedId() || undefined } });
  storeId(res.device.id);
  return res;
}

async function syncPush() {
  const was = storedId();
  if (!was || Notification.permission !== "granted") return;
  const sub = await currentSub();
  if (!sub) return;
  const id = await endpointId(sub.endpoint);
  if (id === was) return;
  const res = await api("/push/subscribe", { method: "POST", body: { subscription: sub.toJSON(), replaces: was } }).catch(() => null);
  if (res) storeId(res.device.id);
}

function busy(btn, on) {
  btn.classList.toggle("is-loading", on);
  btn.disabled = on;
}

const note = (ic, text, kind = "") => h("div", { class: `note${kind ? ` ${kind}` : ""}` }, icon(ic), h("span", { text }));

function steps(list) {
  return h(
    "ol",
    { class: "install-list push-steps" },
    list.filter(Boolean).map(([text, ic, extra], i) =>
      h(
        "li",
        {},
        h("span", { class: "install-num", text: String(i + 1) }),
        h("span", { class: "install-ico", "aria-hidden": "true" }, icon(ic)),
        h("div", { class: "push-step" }, h("span", { text }), extra || null)
      )
    )
  );
}

const KIND_ICON = { iphone: "smartphone", android: "smartphone", ipad: "tablet", other: "globe" };
const SUMMARY_HOURS = [
  { value: "-1", label: tr("Nie") },
  { value: "9", label: "9:00" },
  { value: "13", label: "13:00" },
  { value: "18", label: "18:00" },
  { value: "22", label: "22:00" },
];

export function pushTab(section) {
  const host = h("div", { class: "push-host" }, h("p", { class: "field-hint", text: tr("Sprawdzam…") }));
  let st = null;
  let myId = "";
  let probeTimer = 0;
  let probeRun = 0;

  async function load() {
    try {
      st = await api("/push");
    } catch {
      host.replaceChildren(note("circle-alert", tr("Nie udało się sprawdzić powiadomień. Spróbuj za chwilę."), "warn"));
      return;
    }
    await render();
  }

  async function render() {
    if (!host.isConnected && st) return;
    const sub = onSecure() ? await currentSub() : null;
    myId = sub ? await endpointId(sub.endpoint) : "";
    const parts = [];
    if (!st.https.on) {
      parts.push(section(tr("Powiadomienia na telefonie"), tr("Claude czeka na Ciebie, skończył pracę albo kończy się limit. Także poza domem, a na ikonie Deckly widać, ile sesji czeka."), setupCard()));
    } else {
      const pf = platform();
      if (onSecure()) parts.push(section(tr("To urządzenie"), "", ...hereCard(pf, sub)));
      else if (pf === "pc") parts.push(section(tr("Dodaj telefon"), tr("Zeskanuj kod aparatem telefonu. Otworzy się ta sekcja z instrukcją krok po kroku."), qrCard()));
      else parts.push(section(tr("Dodaj ten telefon"), tr("Kilka kroków, tylko raz. Potem powiadomienia przychodzą same."), guide(pf)));
      if (st.devices.length) parts.push(section(tr("Telefony z powiadomieniami"), tr("Każdy telefon wybiera, co chce dostawać."), h("div", { class: "push-devs" }, st.devices.map(deviceCard))));
      parts.push(section(tr("Bezpieczny adres"), tr("Ten sam panel pod adresem https, z certyfikatem Deckly ważnym tylko w Twojej sieci domowej."), addrCard()));
    }
    host.replaceChildren(...parts);
  }

  function setupCard() {
    const btn = h("button", { class: "btn btn-primary", type: "button" }, icon("bell-ring"), tr("Włącz powiadomienia na telefon"));
    btn.addEventListener("click", async () => {
      haptic(8);
      busy(btn, true);
      try {
        st = await api("/push/setup", { method: "POST", body: { on: true } });
        toast(tr("Bezpieczny adres działa"), { type: "ok", icon: "lock" });
        await render();
      } catch (err) {
        toast(tr("Nie udało się włączyć"), { type: "err", detail: err.message });
        busy(btn, false);
      }
    });
    return h(
      "div",
      { class: "form-stack" },
      note("lock", tr("Telefon pokazuje powiadomienia tylko ze strony pod bezpiecznym adresem. Deckly wystawi sobie certyfikat, który działa wyłącznie w Twojej sieci domowej, a telefon raz mu zaufa. Samo powiadomienie idzie przez Apple albo Google, zaszyfrowane kluczem telefonu, więc nikt po drodze go nie przeczyta.")),
      h("div", {}, btn)
    );
  }

  function hereCard(pf, sub) {
    if (pf === "ios" && !standalone()) {
      return [
        steps([
          [tr("Stuknij Udostępnij, czyli kwadrat ze strzałką w górę, na dole Safari."), "share"],
          [tr("Wybierz Do ekranu początkowego i potwierdź Dodaj."), "square-plus"],
          [tr("Otwórz Deckly z nowej ikony i wróć tutaj: Ustawienia, Powiadomienia."), "smartphone"],
        ]),
        note("info", tr("iPhone pozwala na powiadomienia tylko aplikacjom z ekranu początkowego. Starą ikonę Deckly, dodaną ze zwykłego adresu, możesz potem usunąć.")),
      ];
    }
    if (!pushable()) return [note("bell-off", pf === "ios" ? tr("Ten iPhone nie obsługuje powiadomień ze stron. Potrzebny jest iOS 16.4 lub nowszy.") : tr("Ta przeglądarka nie obsługuje powiadomień. Na Androidzie użyj Chrome."), "warn")];
    if (Notification.permission === "denied") {
      return [note("bell-off", pf === "ios" ? tr("Powiadomienia dla Deckly są wyłączone w ustawieniach telefonu: Ustawienia, Powiadomienia, Deckly. Włącz je tam i wróć.") : tr("Powiadomienia dla tej strony są zablokowane. Odblokuj je w ustawieniach strony (kłódka obok adresu) i wróć."), "warn")];
    }
    const mine = sub && st.devices.find((d) => d.id === myId);
    if (mine) {
      return [
        h(
          "div",
          { class: "push-here is-on" },
          h("span", { class: "push-here-ico", "aria-hidden": "true" }, icon("bell-ring")),
          h("div", { class: "push-here-text" }, h("b", { text: tr("Ten telefon dostaje powiadomienia") }), h("small", { text: tr("Wybory poniżej, przy nazwie telefonu.") }))
        ),
      ];
    }
    const btn = h("button", { class: "btn btn-primary", type: "button" }, icon("bell-ring"), tr("Włącz powiadomienia"));
    btn.addEventListener("click", async () => {
      haptic(8);
      busy(btn, true);
      try {
        const res = await subscribeHere(st.key);
        st.devices = res.devices;
        try {
          st.devices = (await api("/push/test", { method: "POST", body: { id: res.device.id } })).devices;
          toast(tr("Gotowe. Zaraz przyjdzie próbne powiadomienie"), { type: "ok", icon: "bell-ring" });
        } catch (err) {
          st = await api("/push").catch(() => st);
          toast(tr("Próbne powiadomienie nie doszło"), { type: "err", detail: tr`${err.message}. Stuknij Włącz jeszcze raz.` });
        }
        await render();
      } catch (err) {
        toast(tr("Nie udało się włączyć powiadomień"), { type: "err", detail: err.message });
        busy(btn, false);
      }
    });
    return [
      h(
        "div",
        { class: "push-here" },
        h("span", { class: "push-here-ico", "aria-hidden": "true" }, icon("bell")),
        h("div", { class: "push-here-text" }, h("b", { text: tr("Powiadomienia są wyłączone") }), h("small", { text: tr("Telefon zapyta o zgodę. Wybierzesz potem, co ma przychodzić.") })),
        btn
      ),
    ];
  }

  function guide(pf) {
    const urls = st.https.urls;
    const link = h("a", { class: "btn btn-soft btn-sm", href: `${urls[0] || ""}/?open=push` }, icon("lock"), tr("Otwórz bezpieczny adres"));
    const probeState = h("small", { class: "push-probe", text: "" });
    const run = ++probeRun;
    async function probe() {
      if (run !== probeRun) return;
      clearTimeout(probeTimer);
      if (!host.isConnected) return;
      for (const u of urls) {
        try {
          await fetch(`${u}/icons/icon-192.png`, { mode: "no-cors", cache: "no-store", signal: AbortSignal.timeout(3500) });
          if (run !== probeRun) return;
          link.href = `${u}/?open=push`;
          probeState.textContent = tr("Telefon ufa certyfikatowi, adres działa.");
          probeState.className = "push-probe is-ok";
          return;
        } catch {
        }
      }
      if (run !== probeRun) return;
      probeState.textContent = tr("Telefon jeszcze nie ufa certyfikatowi. Najpierw kroki wyżej.");
      probeState.className = "push-probe";
      probeTimer = setTimeout(probe, 5000);
    }
    clearTimeout(probeTimer);
    probeTimer = setTimeout(probe, 300);
    const dl = (href, label) => h("a", { class: "btn btn-soft btn-sm", href, download: "" }, icon("download"), label);
    const host_ = state.info?.hostname || "";
    const open = h("div", { class: "push-step-act" }, link, probeState);
    if (pf === "ios") {
      return steps([
        [tr("Pobierz profil z certyfikatem Deckly. Safari zapyta o pozwolenie, stuknij Zezwól."), "download", dl("/deckly.mobileconfig", tr("Pobierz profil"))],
        [tr("Otwórz Ustawienia telefonu, stuknij Pobrano profil u góry listy i zainstaluj go."), "settings"],
        [tr`Ustawienia, Ogólne, Informacje, Ustawienia zaufania certyfikatów: włącz „Deckly na ${host_}”.`, "shield-check"],
        [tr("Wróć tutaj i otwórz bezpieczny adres."), "lock", open],
        [tr("Tam stuknij Udostępnij, Do ekranu początkowego. Otwórz Deckly z nowej ikony i włącz powiadomienia."), "share"],
      ]);
    }
    return steps([
      [tr("Pobierz certyfikat Deckly."), "download", dl("/deckly-ca.crt", tr("Pobierz certyfikat"))],
      [tr("Zainstaluj go jako certyfikat CA: w Ustawieniach wpisz w wyszukiwarkę „certyfikat CA” i wybierz pobrany plik."), "shield-check"],
      [tr("Otwórz bezpieczny adres."), "lock", open],
      [tr("Stuknij tam Włącz powiadomienia. Telefon zapyta o zgodę."), "bell-ring"],
    ]);
  }

  function qrCard() {
    if (!hasPin()) return pinFirst();
    const url = `${panelAddresses().main}/?open=push`;
    const img = h("img", { alt: tr("Kod QR do ustawień powiadomień"), width: "180", height: "180" });
    loadQr(img, url).catch(() => img.removeAttribute("src"));
    return h(
      "div",
      { class: "qr-card" },
      h("div", { class: "qr-img", style: { width: "200px", height: "200px" } }, img),
      h(
        "div",
        { class: "addr-col" },
        h("p", { class: "field-hint", text: tr("Na telefonie przejdziesz przez trzy rzeczy: certyfikat Deckly, bezpieczny adres i ikonę na ekranie początkowym. Robi się to raz.") }),
        h("p", { class: "field-hint", text: tr("Bez kodu: otwórz panel na telefonie, potem Ustawienia, Powiadomienia.") })
      )
    );
  }

  function deviceCard(d) {
    const mine = d.id === myId;
    const two = Boolean(state.live.codex?.on);
    const save = async (prefs, revert) => {
      try {
        const res = await api("/push/prefs", { method: "POST", body: { id: d.id, prefs } });
        Object.assign(d.prefs, res.device.prefs);
      } catch (err) {
        toast(tr("Nie udało się zapisać"), { type: "err", detail: err.message });
        revert?.();
      }
    };
    const row = (key, title, desc, ic) => {
      const t = toggleRow({ title, desc, iconName: ic, checked: d.prefs[key], onChange: (v) => save({ [key]: v }, () => t.set(!v, false)) });
      return t.el;
    };
    const summary = createSegmented({
      full: true,
      label: tr("Podsumowanie dnia"),
      value: String(d.prefs.summary),
      options: SUMMARY_HOURS,
      onChange: (v) => {
        const prev = String(d.prefs.summary);
        save({ summary: Number(v) }, () => summary.set(prev, false));
      },
    });
    const lastText = (at) => [mine && tr("To urządzenie."), at ? tr`Ostatnie powiadomienie ${timeAgo(at)}` : tr("Jeszcze bez powiadomień")].filter(Boolean).join(" ");
    const sub = h("small", { text: lastText(d.last) });
    const test = h("button", { class: "btn btn-soft btn-sm", type: "button" }, icon("send"), tr("Wyślij próbne"));
    test.addEventListener("click", async () => {
      haptic(8);
      busy(test, true);
      try {
        const res = await api("/push/test", { method: "POST", body: { id: d.id } });
        toast(tr`Wysłano na ${d.name}`, { type: "ok", icon: "send" });
        const fresh = res.devices.find((x) => x.id === d.id);
        if (fresh?.last) sub.textContent = lastText(fresh.last);
      } catch (err) {
        toast(tr("Nie doszło"), { type: "err", detail: err.message });
      } finally {
        busy(test, false);
      }
    });
    const del = h("button", { class: "btn btn-ghost btn-sm", type: "button" }, icon("trash-2"), tr("Usuń"));
    del.addEventListener("click", async () => {
      const ok = await confirmDialog({
        title: tr`Usunąć ${d.name}?`,
        message: tr("Telefon przestanie dostawać powiadomienia. Dodasz go z powrotem w tej sekcji na telefonie."),
        confirmText: tr("Usuń"),
        danger: true,
        iconName: "trash-2",
      });
      if (!ok) return;
      try {
        const res = await api(`/push/${d.id}`, { method: "DELETE" });
        if (mine) {
          (await currentSub())?.unsubscribe().catch(() => {});
          storeId("");
        }
        st.devices = res.devices;
        toast(tr("Usunięto"), { type: "ok", icon: "trash-2" });
        await render();
      } catch (err) {
        toast(tr("Nie udało się usunąć"), { type: "err", detail: err.message });
      }
    });
    return h(
      "div",
      { class: `push-dev fx-card${mine ? " is-mine" : ""}` },
      h(
        "div",
        { class: "push-dev-head" },
        h("span", { class: "push-dev-ico", "aria-hidden": "true" }, icon(KIND_ICON[d.kind] || "smartphone")),
        h("div", { class: "push-dev-text" }, h("b", { text: d.name }), sub)
      ),
      h(
        "div",
        { class: "form-stack" },
        row("wait", two ? tr("Claude albo Codex czeka na Ciebie") : tr("Claude czeka na Ciebie"), two ? tr("Pytanie albo prośba o zgodę w otwartej sesji") : tr("Pytanie albo prośba o zgodę w sesji Claude Code"), "hand"),
        row("done", two ? tr("Claude albo Codex skończył") : tr("Claude skończył"), tr("Sesja zakończyła pracę i czeka na kolejne zadanie"), "check"),
        row("limit", two ? tr("Limity Claude i Codex") : tr("Limit Claude"), tr("Przy 80% i 95% limitu tygodnia albo 5 godzin"), "gauge"),
        row("auto", tr("Automatyzacje"), tr("Także zakończone polecenia, testy na GitHubie, awarie stron i przypomnienia o spotkaniach, jeśli je włączysz"), "bell"),
        row("away", two ? tr("Claude i Codex tylko pod Twoją nieobecność") : tr("Claude tylko pod Twoją nieobecność"), two ? tr("Gdy przez 2 minuty nie ruszasz myszą ani klawiaturą.") : tr("Gdy przez 2 minuty nie ruszasz myszą ani klawiaturą. Przy komputerze widzisz to w samym Claude."), "moon")
      ),
      h("div", { class: "push-sum" }, h("span", { class: "push-sum-label" }, icon("clock"), tr("Podsumowanie dnia: limity i tokeny")), summary.el),
      h("div", { class: "push-dev-btns" }, test, del)
    );
  }

  function addrCard() {
    const off = h("button", { class: "btn btn-ghost btn-sm", type: "button" }, icon("power"), tr("Wyłącz bezpieczny adres"));
    off.addEventListener("click", async () => {
      const ok = await confirmDialog({
        title: tr("Wyłączyć bezpieczny adres?"),
        message: onSecure()
          ? tr("Ta strona i aplikacja Deckly dodana z tego adresu przestaną się otwierać. Zapisane telefony dalej dostaną powiadomienia, dopóki ich nie usuniesz.")
          : tr("Aplikacja Deckly dodana z bezpiecznego adresu przestanie się otwierać. Zapisane telefony dalej dostaną powiadomienia, dopóki ich nie usuniesz."),
        confirmText: tr("Wyłącz"),
        danger: true,
        iconName: "power",
      });
      if (!ok) return;
      try {
        st = await api("/push/setup", { method: "POST", body: { on: false } });
        await render();
      } catch (err) {
        toast(tr("Nie udało się wyłączyć"), { type: "err", detail: err.message });
      }
    });
    const rows = st.https.urls.map((u) =>
      h(
        "div",
        { class: "addr" },
        h("span", { text: u }),
        h("button", { class: "icon-btn plain sm", type: "button", "aria-label": tr`Kopiuj ${u}`, "data-tip": tr("Kopiuj adres"), onClick: async () => {
          if (await copyText(u)) toast(tr("Skopiowano adres"), { type: "ok", icon: "copy" });
        } }, icon("copy"))
      )
    );
    return h(
      "div",
      { class: "form-stack" },
      st.https.running ? null : note("circle-alert", tr`Bezpieczny adres jest włączony, ale nie działa. Port ${st.https.port} może zajmować inny program.`, "warn"),
      h("div", { class: "addr-list push-addrs" }, rows),
      h("div", {}, off)
    );
  }

  const onVis = () => {
    if (!host.isConnected) return document.removeEventListener("visibilitychange", onVis);
    if (document.visibilityState === "visible" && st) render();
  };
  document.addEventListener("visibilitychange", onVis);
  load();
  return [host];
}

export function initPushBadge() {
  if (isGuest()) return;
  if (standalone() && "setAppBadge" in navigator) {
    let last = -1;
    const sync = () => {
      const n = (state.live.claude?.counts?.waiting || 0) + (state.live.codex?.counts?.waiting || 0);
      if (n === last) return;
      last = n;
      (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
    };
    on("live:claude", sync);
    on("live:codex", sync);
  }
  if (onSecure() && pushable()) syncPush().catch(() => {});
  if (onSecure() && pushable() && Notification.permission === "default" && !state.prefs.pushHint && platform() !== "pc") {
    setTimeout(() => {
      setPref("pushHint", true);
      toast(tr("Włącz powiadomienia z Claude na tym telefonie"), {
        type: "info",
        icon: "bell-ring",
        action: { label: tr("Włącz"), onClick: () => import("./settings.js").then((m) => m.openSettings("push")) },
      });
    }, 2500);
  }
}
