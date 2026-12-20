import { h, icon, haptic, timeAgo } from "./utils.js";
import { state } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { confirmDialog } from "./ui/dialog.js";
import { panelAddresses, loadQr, pinFirst } from "./connect.js";
import { hasPin } from "./pin-form.js";
import { tr } from "./i18n.js";

const APP_STORE = "https://apps.apple.com/app/scriptable/id1405459188";
const isPhone = () => /iPhone|iPod|Android/.test(navigator.userAgent);

function busy(btn, on) {
  btn.classList.toggle("is-loading", on);
  btn.disabled = on;
}

function previewData() {
  const c = state.live?.claude;
  const u = c?.usage;
  const W = Number.isFinite(u?.week?.pct) ? { long: tr("Tydzień"), mid: tr("Tydz."), short: tr("TYDZ"), pct: Math.round(u.week.pct) } : null;
  const F = Number.isFinite(u?.five?.pct) ? { long: tr("5 godzin"), mid: tr("5 godz."), short: tr("5H"), pct: Math.round(u.five.pct) } : null;
  if (!W && !F) return { main: { long: tr("Tydzień"), short: tr("TYDZ"), pct: 87 }, line: `${tr("5 godz.")} 34% · ${tr`${2} w toku`}` };
  const main = W && F ? (F.pct > W.pct ? F : W) : W || F;
  const other = main === W ? F : W;
  const n = c?.counts || {};
  const sess = [n.waiting ? tr`${n.waiting} czeka` : "", n.busy ? tr`${n.busy} w toku` : "", !n.waiting && !n.busy && n.idle ? tr`${n.idle} gotowe` : ""].filter(Boolean).join(" · ") || tr("bez sesji");
  return { main, line: [other ? `${other.mid} ${other.pct}%` : "", sess].filter(Boolean).join(" · ") };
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

async function copyFrom(ta) {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(ta.value);
      return true;
    } catch {
    }
  }
  const ro = ta.readOnly;
  ta.readOnly = false;
  ta.focus({ preventScroll: true });
  ta.select();
  ta.setSelectionRange(0, ta.value.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.readOnly = ro;
  if (ok) ta.blur();
  return ok;
}

export function widgetTab(section) {
  const host = h("div", { class: "lw-host" }, h("p", { class: "field-hint", text: tr("Sprawdzam…") }));
  let st = null;
  let script = "";

  async function load() {
    try {
      st = await api("/widget/key");
    } catch {
      host.replaceChildren(note("circle-alert", tr("Nie udało się sprawdzić widżetu. Spróbuj za chwilę."), "warn"));
      return;
    }
    render();
  }

  function render() {
    if (!host.isConnected && st) return;
    host.replaceChildren(...[script ? setup() : st.on ? statusCard() : intro(), !isPhone() ? qrHint() : null].filter(Boolean));
  }

  async function create(btn) {
    if (st?.on) {
      const ok = await confirmDialog({
        title: tr("Zrobić nowy skrypt?"),
        message: tr("Widżet z poprzednim skryptem przestanie się odświeżać i napisze, że klucz jest nieaktualny. Wklej wtedy nowy skrypt w Scriptable."),
        confirmText: tr("Nowy skrypt"),
        iconName: "key-round",
      });
      if (!ok) return;
    }
    haptic(8);
    busy(btn, true);
    try {
      const res = await api("/widget/key", { method: "POST", body: {} });
      script = res.script;
      st = res;
      render();
      host.querySelector(".lw-copy")?.focus({ preventScroll: true });
    } catch (err) {
      toast(tr("Nie udało się zrobić skryptu"), { type: "err", detail: err.message });
      busy(btn, false);
    }
  }

  function createBtn(label, primary = true) {
    const btn = h("button", { class: `btn ${primary ? "btn-primary" : "btn-soft btn-sm"}`, type: "button" }, icon("key-round"), label);
    btn.addEventListener("click", () => create(btn));
    return btn;
  }

  function intro() {
    const p = previewData();
    return h(
      "div",
      { class: "form-stack" },
      h(
        "div",
        { class: "lw-shapes", "aria-hidden": "true" },
        h("span", { class: "lw-shape lw-round", style: { "--p": `${p.main.pct}%` } }, h("b", { text: String(p.main.pct) }), h("small", { text: p.main.short })),
        h(
          "span",
          { class: "lw-shape lw-rect" },
          h("b", { text: `${p.main.long} ${p.main.pct}%` }),
          h("i", { class: "lw-bar" }, h("i", { style: { transform: `scaleX(${Math.max(0.02, p.main.pct / 100)})` } })),
          h("small", { text: p.line })
        )
      ),
      note("lock", tr("Działa przez darmową aplikację Scriptable. Telefon w domowej sieci co kilkanaście minut pyta Deckly o limity i sesje, poza domem widżet pokazuje ostatni stan z godziną. Klucz w skrypcie pozwala tylko odczytać te liczby, nic nie uruchomi.")),
      h("div", {}, createBtn(tr("Zrób skrypt widżetu")))
    );
  }

  function setup() {
    const ta = h("textarea", { class: "lw-code", readOnly: true, spellcheck: "false", autocapitalize: "off", autocorrect: "off", rows: 5, inputmode: "none", "aria-label": tr("Skrypt widżetu") });
    ta.value = script;
    const copy = h("button", { class: "btn btn-primary btn-sm lw-copy", type: "button" }, icon("copy"), tr("Skopiuj skrypt"));
    copy.addEventListener("click", async () => {
      haptic(8);
      if (await copyFrom(ta)) toast(tr("Skopiowano skrypt"), { type: "ok", icon: "copy" });
      else toast(tr("Nie udało się skopiować"), { type: "err", detail: tr("Tekst jest zaznaczony, skopiuj go ręcznie.") });
    });
    const store = h("a", { class: "btn btn-soft btn-sm", href: APP_STORE, target: "_blank", rel: "noopener" }, icon("download"), tr("Scriptable w App Store"));
    const done = h("button", { class: "btn btn-ghost btn-sm", type: "button" }, icon("circle-check"), tr("Gotowe"));
    done.addEventListener("click", () => {
      script = "";
      load();
    });
    return h(
      "div",
      { class: "form-stack" },
      steps([
        [tr("Zainstaluj darmową aplikację Scriptable."), "download", store],
        [tr("Skopiuj skrypt. Widać go tylko teraz, później zrobisz nowy."), "copy", h("div", { class: "lw-code-box" }, ta, h("div", { class: "push-step-act" }, copy))],
        [tr("W Scriptable stuknij plus w rogu, wklej skrypt i nazwij go Deckly. Stuknij przycisk odtwarzania na dole: iPhone zapyta o dostęp do sieci lokalnej, pozwól."), "play"],
        [tr("Przytrzymaj palec na ekranie blokady, stuknij Dostosuj, potem Ekran blokady i pole widżetów pod zegarem. Wybierz Scriptable: okrągły, prostokątny albo w jednej linii nad zegarem."), "smartphone"],
        [tr("Stuknij dodany widżet i w polu Script wybierz Deckly. W Parameter wpisz 5h, jeśli wolisz okno 5 godzin zamiast limitu tygodnia."), "gauge"],
      ]),
      note("info", tr("Ten sam skrypt działa też na ekranie początkowym, wtedy z oboma limitami i kolorami. Stuknięcie widżetu otwiera Claude w panelu.")),
      h("div", { class: "push-dev-btns" }, done)
    );
  }

  function statusCard() {
    const last = st.usedAt ? tr`Telefon ostatnio pytał ${timeAgo(st.usedAt)}.` : tr("Telefon jeszcze nie pytał. Uruchom skrypt raz w Scriptable.");
    const off = h("button", { class: "btn btn-ghost btn-sm", type: "button" }, icon("power"), tr("Wyłącz"));
    off.addEventListener("click", async () => {
      const ok = await confirmDialog({
        title: tr("Wyłączyć widżet?"),
        message: tr("Deckly przestanie odpowiadać na pytania widżetu. Na telefonie zostanie ostatni stan i komunikat o nieaktualnym kluczu."),
        confirmText: tr("Wyłącz"),
        danger: true,
        iconName: "power",
      });
      if (!ok) return;
      try {
        st = await api("/widget/key", { method: "DELETE" });
        render();
      } catch (err) {
        toast(tr("Nie udało się wyłączyć"), { type: "err", detail: err.message });
      }
    });
    return h(
      "div",
      { class: "form-stack" },
      h(
        "div",
        { class: `push-here${st.usedAt ? " is-on" : ""}` },
        h("span", { class: "push-here-ico", "aria-hidden": "true" }, icon("smartphone")),
        h("div", { class: "push-here-text" }, h("b", { text: tr("Widżet jest włączony") }), h("small", { text: last }))
      ),
      h("div", { class: "push-dev-btns" }, createBtn(tr("Nowy skrypt"), false), off)
    );
  }

  function qrHint() {
    if (!hasPin()) return pinFirst();
    const url = `${panelAddresses().main}/?open=widget`;
    const img = h("img", { alt: tr("Kod QR do ustawień widżetu"), width: "132", height: "132" });
    loadQr(img, url).catch(() => img.removeAttribute("src"));
    return h(
      "div",
      { class: "lw-qr" },
      h("div", { class: "qr-img", style: { width: "148px", height: "148px" } }, img),
      h("p", { class: "field-hint", text: tr("Najprościej zrobić to na iPhonie: zeskanuj kod aparatem, otworzy się ta sekcja i skopiujesz skrypt prosto do Scriptable.") })
    );
  }

  load();
  return [h("div", { "data-sec": "widget" }, section(tr("Widżet na ekranie blokady"), tr("Limity Claude i sesje na zablokowanym iPhonie, bez otwierania czegokolwiek."), host))];
}
