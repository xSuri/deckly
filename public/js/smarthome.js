import { h, icon, animate, EASE, haptic, plural, uid } from "./utils.js";
import { emit, pages, currentPage } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { createSelect } from "./ui/select.js";
import { confirmDialog } from "./ui/dialog.js";
import { createSegmented } from "./ui/controls.js";
import { input, labelled, markWrong, actButton } from "./addon-kit.js";
import { addPage, addButtons } from "./mutations.js";
import { smartDeviceIcon, isScene, LIMITS } from "./action-types.js";
import { tr } from "./i18n.js";

const TTL = 30000;
let devCache = null;

export async function smartStatus() {
  return api("/smarthome");
}

export async function loadSmartDevices({ refresh = false } = {}) {
  if (!refresh && devCache && Date.now() - devCache.at < TTL) return devCache.devices;
  const res = await api(`/smarthome/devices${refresh ? "?refresh=1" : ""}`);
  devCache = { at: Date.now(), devices: res.devices || [] };
  return devCache.devices;
}

export function openSmartSettings() {
  import("./settings.js").then((m) => m.openSettings("smarthome"));
}

const usable = (d) => Boolean(d.caps?.switch || d.caps?.cover || d.caps?.run);

export const smartButton = (d) => ({
  label: d.name.slice(0, 40),
  icon: smartDeviceIcon(d.category),
  color: isScene(d.id) ? "violet" : "gold",
  size: "1x1",
  action: { type: "smart", device: d.id, op: isScene(d.id) ? "run" : "toggle", name: d.name.slice(0, 80) },
});

const devicesOnPanel = () => new Set(pages().flatMap((p) => p.buttons).filter((b) => b.action?.type === "smart").map((b) => b.action.device));

const GUIDE = [
  [tr("Urządzenia z LSC Smart Connect usuń w tamtej aplikacji i dodaj ponownie w Smart Life (to ta sama platforma Tuya, sparujesz je tak samo)."), "smartphone"],
  [tr("Na komputerze załóż darmowe konto na platform.tuya.com (Tuya Developer Platform)."), "globe"],
  [tr("Cloud > Development > Create Cloud Project. Nazwa dowolna, Industry: Smart Home, Development Method: Smart Home, Data Center: Central Europe. Usługi API zostaw domyślne."), "cloud"],
  [tr("W projekcie otwórz Devices > Link App Account > Add App Account i zeskanuj kod QR w Smart Life (Ja, ikona skanera w prawym górnym rogu)."), "qr-code"],
  [tr("W zakładce Overview skopiuj Access ID i Access Secret i wklej je poniżej."), "key-round"],
];

const HOME_GUIDE = [
  [tr("W Home Assistant kliknij swoje imię w lewym dolnym rogu i otwórz zakładkę Bezpieczeństwo."), "user"],
  [tr("Na samym dole, w części „Tokeny dostępu o długim okresie ważności”, kliknij „Utwórz token” i nazwij go Deckly."), "key-round"],
  [tr("Skopiuj token od razu, bo Home Assistant pokazuje go tylko raz, i wklej go poniżej."), "copy"],
];

function guideList(guide = GUIDE) {
  return h(
    "ol",
    { class: "install-list" },
    guide.map(([text, ic], i) => h("li", {}, h("span", { class: "install-num", text: String(i + 1) }), h("span", { class: "install-ico", "aria-hidden": "true" }, icon(ic)), h("span", { text })))
  );
}

function connectForm(st, onDone) {
  const idId = uid("f");
  const secId = uid("f");
  const accessId = h("input", { class: "input input-mono", id: idId, type: "text", maxlength: "64", autocomplete: "off", spellcheck: "false", autocapitalize: "none", placeholder: tr("Np. 7xk3f9q2m4…") });
  const secret = h("input", { class: "input input-mono", id: secId, type: "password", maxlength: "64", autocomplete: "off", spellcheck: "false", autocapitalize: "none", placeholder: "••••••••••••••••" });
  const eye = h("button", { class: "icon-btn plain sm sh-eye", type: "button", "aria-label": tr("Pokaż Access Secret"), "aria-pressed": "false", onClick: () => {
    const show = secret.type === "password";
    secret.type = show ? "text" : "password";
    eye.setAttribute("aria-pressed", String(show));
    eye.replaceChildren(icon(show ? "eye-off" : "eye"));
  } }, icon("eye"));
  let region = st.region || "eu";
  const regionSel = createSelect({
    label: tr("Region (Data Center)"),
    value: region,
    options: (st.regions || []).map((r) => ({ value: r.value, label: r.label, desc: r.value === "eu" ? tr("Polska i większość Europy") : "" })),
    onChange: (v) => (region = v),
  });
  const btn = h("button", { class: "btn btn-primary", type: "button" }, icon("link"), tr("Połącz"));
  for (const el of [accessId, secret]) el.addEventListener("input", () => (el.value = el.value.replace(/[^A-Za-z0-9]/g, "")));
  const submit = async () => {
    if (accessId.value.length < 10) {
      accessId.setAttribute("aria-invalid", "true");
      accessId.focus();
      return toast(tr("Wklej Access ID z platform.tuya.com"), { type: "err" });
    }
    if (secret.value.length < 16) {
      secret.setAttribute("aria-invalid", "true");
      secret.focus();
      return toast(tr("Wklej Access Secret z platform.tuya.com"), { type: "err" });
    }
    btn.classList.add("is-loading");
    btn.disabled = true;
    try {
      const res = await api("/smarthome", { method: "POST", body: { accessId: accessId.value, accessSecret: secret.value, region } });
      devCache = { at: Date.now(), devices: res.devices || [] };
      secret.value = "";
      const n = devCache.devices.length;
      haptic([10, 40, 10]);
      toast(tr("Połączono ze Smart Life"), { type: "ok", icon: "lightbulb", detail: n ? tr`Znaleziono ${n} ${plural(n, "urządzenie", "urządzenia", "urządzeń")}.` : tr("Nie ma jeszcze urządzeń. Połącz konto Smart Life z projektem (krok 4).") });
      emit("smarthome");
      onDone();
    } catch (err) {
      toast(tr("Nie udało się połączyć"), { type: "err", detail: err.message });
    } finally {
      btn.classList.remove("is-loading");
      btn.disabled = false;
    }
  };
  btn.addEventListener("click", submit);
  secret.addEventListener("keydown", (e) => e.key === "Enter" && submit());
  for (const el of [accessId, secret]) el.addEventListener("input", () => el.removeAttribute("aria-invalid"));
  return h(
    "div",
    { class: "form-stack" },
    h("div", { class: "field" }, h("label", { class: "field-label", for: idId, text: tr("Access ID (Client ID)") }), accessId),
    h("div", { class: "field" }, h("label", { class: "field-label", for: secId, text: tr("Access Secret (Client Secret)") }), h("div", { class: "sh-secret" }, secret, eye)),
    h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Region (Data Center)") }), regionSel.el, h("p", { class: "field-hint", text: tr("Taki sam jak przy tworzeniu projektu Tuya.") })),
    h("div", { class: "btn-row" }, btn)
  );
}

function homeForm(st, onDone) {
  const url = input({ class: "input input-mono", value: st.home?.url || "", inputmode: "url", autocapitalize: "none", spellcheck: "false", maxlength: "200", placeholder: "http://homeassistant.local:8123" });
  const token = input({ class: "input input-mono", type: "password", maxlength: "1000", autocapitalize: "none", spellcheck: "false", placeholder: "••••••••••••••••" });
  const connect = async () => {
    if (!url.value.trim()) return markWrong(url);
    if (token.value.trim().length < 20) {
      toast(tr("Wklej cały token z Home Assistant"), { type: "err" });
      return markWrong(token);
    }
    try {
      const res = await api("/smarthome/ha", { method: "POST", body: { url: url.value, token: token.value } });
      devCache = { at: Date.now(), devices: res.devices || [] };
      token.value = "";
      const n = devCache.devices.filter((d) => d.source === "ha").length;
      haptic([10, 40, 10]);
      toast(tr("Połączono z Home Assistant"), { type: "ok", icon: "house", detail: tr`Znaleziono ${n} ${plural(n, "urządzenie", "urządzenia", "urządzeń")}.` });
      emit("smarthome");
      onDone();
    } catch (err) {
      toast(tr("Nie udało się połączyć"), { type: "err", detail: err.message });
    }
  };
  for (const el of [url, token]) el.addEventListener("keydown", (e) => e.key === "Enter" && connect());
  return h("div", { class: "form-stack" }, labelled(tr("Adres Home Assistant"), url, tr("Taki, jaki wpisujesz w przeglądarce w domu.")), labelled(tr("Token dostępu"), token), h("div", { class: "btn-row" }, actButton("link", tr("Połącz"), connect, "btn-primary").el));
}

const SOURCES = {
  tuya: {
    name: "Smart Life",
    parts: (st, done) => [
      h("p", { class: "field-hint", text: tr("Lampki, taśmy LED i gniazdka z aplikacji Smart Life. Panel łączy się z chmurą Tuya przez internet, tak jak aplikacja w telefonie. Klucze zostają tylko na tym komputerze.") }),
      h("section", { class: "set-section" }, h("div", { class: "set-head" }, h("h3", { class: "section-title", text: tr("Jak połączyć") }), h("p", { class: "field-hint", text: tr("Jednorazowo, około 10 minut.") })), guideList(), h("a", { class: "btn btn-soft sh-link", href: "https://platform.tuya.com/", target: "_blank", rel: "noopener noreferrer" }, icon("external-link"), tr("Otwórz platform.tuya.com"))),
      h("section", { class: "set-section" }, h("div", { class: "set-head" }, h("h3", { class: "section-title", text: tr("Klucze projektu Tuya") }), h("p", { class: "field-hint", text: tr("Najwygodniej wkleić je na komputerze, na którym masz otwartą stronę Tuya.") })), connectForm(st, done)),
    ],
  },
  ha: {
    name: "Home Assistant",
    parts: (st, done) => [
      h("p", { class: "field-hint", text: tr("Światła, gniazdka, rolety, sceny i skrypty z Twojego Home Assistant, prosto przez domową sieć. Zamków i alarmów Deckly nie pokazuje. Token zostaje tylko na tym komputerze.") }),
      h("section", { class: "set-section" }, h("div", { class: "set-head" }, h("h3", { class: "section-title", text: tr("Jak połączyć") }), h("p", { class: "field-hint", text: tr("Jednorazowo, około 2 minut.") })), guideList(HOME_GUIDE)),
      h("section", { class: "set-section" }, h("div", { class: "set-head" }, h("h3", { class: "section-title", text: tr("Połączenie") })), homeForm(st, done)),
    ],
  },
};
const connectedTo = (st, id) => (id === "tuya" ? st.configured : st.home?.configured);

function sourceStatus(id, st, onChange) {
  const tuya = id === "tuya";
  const { name } = SOURCES[id];
  const off = h("button", { class: "btn btn-ghost danger", type: "button", "aria-label": tr`Odłącz: ${name}` }, icon("log-out"), tr("Odłącz"));
  off.addEventListener("click", async () => {
    const yes = await confirmDialog({
      title: tr`Odłączyć ${name}?`,
      message: tuya
        ? tr("Klucze Tuya zostaną usunięte z komputera. Przyciski zostaną, ale nie zadziałają, dopóki nie połączysz się ponownie.")
        : tr("Token zostanie usunięty z komputera. Przyciski zostaną, ale nie zadziałają, dopóki nie połączysz się ponownie."),
      confirmText: tr("Odłącz"),
      danger: true,
      iconName: "log-out",
    });
    if (!yes) return;
    try {
      await api(tuya ? "/smarthome" : "/smarthome/ha", { method: "DELETE" });
      devCache = null;
      toast(tr`Odłączono: ${name}`, { type: "info", icon: "log-out" });
      emit("smarthome");
      onChange();
    } catch (err) {
      toast(tr("Nie udało się odłączyć"), { type: "err", detail: err.message });
    }
  });
  const detail = tuya ? `${(st.regions || []).find((r) => r.value === st.region)?.label || st.region} · ${st.accessId}` : st.home.url;
  return h("div", { class: "sh-status" }, h("span", { class: "sh-status-ico", "aria-hidden": "true" }, icon(tuya ? "cloud" : "house")), h("span", { class: "sh-status-text" }, h("b", { text: tr`Połączono: ${name}` }), h("small", { text: detail })), off);
}

function deviceRow(d, onPanel) {
  const add = h("button", { class: "icon-btn plain sm", type: "button", "aria-label": tr`Dodaj przycisk: ${d.name}`, "data-tip": onPanel ? tr("Jest już na panelu, dodaj kolejny") : tr("Dodaj przycisk na bieżącą stronę"), onClick: () => {
    const page = currentPage();
    if (!page) return;
    if (page.buttons.length >= LIMITS.buttonsPerPage) return toast(tr("Ta strona jest pełna"), { type: "err" });
    addButtons(page.id, [smartButton(d)]);
    haptic(8);
    toast(tr`Dodano: ${d.name}`, { type: "ok", icon: "plus", detail: tr`Na stronie „${page.name}”. Włącza i wyłącza; jasność i kolor ustawisz w edycji przycisku.` });
    row.classList.add("is-added");
  } }, icon("plus"));
  const sub = d.product && d.product !== d.name ? d.product : "";
  const row = h(
    "div",
    { class: `list-item sh-dev${d.online ? "" : " is-offline"}${onPanel ? " is-added" : ""}` },
    h("span", { class: "li-icon sh-dev-ico", "aria-hidden": "true" }, icon(smartDeviceIcon(d.category))),
    h("span", { class: "li-text" }, h("span", { class: "li-title", text: d.name }), sub ? h("span", { class: "li-sub", text: sub }) : null),
    d.online ? h("span", { class: "sh-dot", "aria-label": tr("online") }) : h("span", { class: "tag sh-off", text: tr("Offline") }),
    add
  );
  return row;
}

function connectedView(st, onChange) {
  const list = h("div", { class: "list sh-list" }, h("p", { class: "field-hint", text: tr("Wczytuję urządzenia…") }));
  const count = h("span", { class: "sh-count" });
  let devices = [];

  const addAll = h("button", { class: "btn btn-soft", type: "button", disabled: true }, icon("layers"), tr("Strona „Dom” ze wszystkimi"));
  addAll.addEventListener("click", () => {
    const ready = devices.filter(usable);
    if (!ready.length) return toast(tr("Brak urządzeń z włącznikiem"), { type: "err" });
    if (pages().length >= LIMITS.pages) return toast(tr("Osiągnięto limit stron"), { type: "err" });
    const p = addPage({ name: tr("Dom"), icon: "house" });
    const n = addButtons(p.id, ready.slice(0, LIMITS.buttonsPerPage).map(smartButton));
    emit("goto-page", { id: p.id });
    haptic([10, 40, 10]);
    toast(tr`Dodano ${n} ${plural(n, "przycisk", "przyciski", "przycisków")}`, { type: "ok", icon: "house", detail: tr("Każdy włącza i wyłącza urządzenie. Jasność i kolor ustawisz w edycji przycisku.") });
    paint();
  });

  const refresh = h("button", { class: "btn btn-ghost", type: "button" }, icon("refresh-cw"), tr("Odśwież"));
  const paint = () => {
    const panel = devicesOnPanel();
    count.textContent = devices.length ? String(devices.length) : "";
    addAll.disabled = !devices.some(usable);
    list.replaceChildren(
      ...(devices.length
        ? devices.map((d) => deviceRow(d, panel.has(d.id)))
        : [h("div", { class: "note" }, icon("info"), h("span", { text: st.configured ? tr("Brak urządzeń. Połącz konto Smart Life z projektem: Devices > Link App Account (kod QR w aplikacji), potem Odśwież.") : tr("Home Assistant nie ma jeszcze świateł, gniazdek, rolet ani scen.") }))])
    );
  };
  const load = async (force) => {
    refresh.classList.add("is-loading");
    refresh.disabled = true;
    try {
      devices = await loadSmartDevices({ refresh: force });
      paint();
      if (force) animate(list, [{ opacity: 0.4 }, { opacity: 1 }], { duration: 220, easing: EASE.out });
    } catch (err) {
      list.replaceChildren(h("div", { class: "note warn" }, icon("triangle-alert"), h("span", { text: err.message })));
    } finally {
      refresh.classList.remove("is-loading");
      refresh.disabled = false;
    }
  };
  refresh.addEventListener("click", () => load(true));

  const ids = Object.keys(SOURCES);
  const others = ids.filter((id) => !connectedTo(st, id)).map((id) => {
    const box = h("div", { class: "form-stack", hidden: true });
    const open = h("button", { class: "btn btn-soft", type: "button", "aria-expanded": "false" }, icon("plus"), tr`Połącz też ${SOURCES[id].name}`);
    open.addEventListener("click", () => {
      if (!box.childElementCount) box.append(...SOURCES[id].parts(st, onChange));
      box.hidden = !box.hidden;
      open.setAttribute("aria-expanded", String(!box.hidden));
      if (!box.hidden) animate(box, [{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: EASE.out });
    });
    return h("section", { class: "set-section" }, h("div", { class: "btn-row" }, open), box);
  });

  load(false);
  return [
    ...ids.filter((id) => connectedTo(st, id)).map((id) => sourceStatus(id, st, onChange)),
    h(
      "section",
      { class: "set-section" },
      h("div", { class: "set-head sh-head" }, h("h3", { class: "section-title" }, tr("Urządzenia"), " ", count), refresh),
      list,
      h("div", { class: "btn-row" }, addAll)
    ),
    h("div", { class: "note" }, icon("lightbulb"), h("span", { text: tr("Przycisk dla urządzenia dodasz też w kreatorze: Nowy przycisk > Smarthome. Tam ustawisz jasność, kolor albo samo włączanie, a w Presecie połączysz kilka lampek z programami i dźwiękiem.") })),
    st.configured && h("div", { class: "note warn" }, icon("calendar"), h("span", { text: tr("Darmowy okres usługi IoT Core w projekcie Tuya trzeba co jakiś czas przedłużyć: platform.tuya.com > Cloud > Cloud Services > IoT Core > Extend Trial Period. Gdy wygaśnie, przycisk pokaże o tym komunikat.") })),
    ...others,
  ].filter(Boolean);
}

function firstView(st, done) {
  const box = h("div", { class: "form-stack" });
  const show = (id) => box.replaceChildren(...SOURCES[id].parts(st, done));
  const seg = createSegmented({ options: Object.entries(SOURCES).map(([value, { name }]) => ({ value, label: name })), value: "tuya", full: true, label: tr("Skąd są urządzenia"), onChange: (id) => {
    show(id);
    animate(box, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: EASE.out });
  } });
  show("tuya");
  return [h("div", { class: "note" }, icon("lightbulb"), h("span", { text: tr("Domowe urządzenia jako przyciski na panelu. Wybierz, skąd je wziąć, możesz połączyć też oba źródła.") })), seg.el, box];
}

export function tabSmarthome() {
  const host = h("div", { class: "sh-tab form-stack" }, h("p", { class: "field-hint", text: tr("Sprawdzam połączenie…") }));
  const render = async (animated) => {
    let st;
    try {
      st = await smartStatus();
    } catch (err) {
      host.replaceChildren(h("div", { class: "note warn" }, icon("triangle-alert"), h("span", { text: err.message })));
      return;
    }
    const nodes = Object.keys(SOURCES).some((id) => connectedTo(st, id)) ? connectedView(st, () => render(true)) : firstView(st, () => render(true));
    host.replaceChildren(...nodes.filter(Boolean));
    if (animated) animate(host, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: EASE.out });
  };
  render(false);
  return [host];
}
