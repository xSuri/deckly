import { h, icon, haptic } from "./utils.js";
import { state, on, viewPages, currentPage, isGuest } from "./state.js";
import { goToPage } from "./deck.js";
import { dialogOpen } from "./ui/dialog.js";
import { openMenu } from "./ui/popover.js";
import { appIconEl } from "./app-icons.js";
import { tr } from "./i18n.js";

const QUIET_MS = 8000;
const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

let lastTouch = 0;
let lastApp = null;
let auto = null;
let waitT = 0;
let chip = null;

const pageForApp = (app) => viewPages().findIndex((p) => (p.apps || []).includes(app));
const busy = () => state.editing || dialogOpen() || Date.now() - lastTouch < QUIET_MS;

function apply() {
  clearTimeout(waitT);
  const f = state.live.focus;
  if (!f || f.shell || !state.prefs.autoPage || isGuest()) return;
  if (LOCAL && document.hasFocus()) return;
  if (busy()) {
    waitT = setTimeout(apply, 1500);
    return;
  }
  const idx = pageForApp(f.app);
  const cur = currentPage();
  if (idx >= 0) {
    const target = viewPages()[idx];
    if (target.id !== cur?.id) {
      const from = auto && auto.to === cur?.id ? auto.from : cur?.id;
      auto = { from, to: target.id, name: f.name };
      goToPage(idx, { quiet: true });
    } else if (auto?.to === target.id) auto.name = f.name;
  } else if (auto && cur?.id === auto.to) {
    const back = viewPages().findIndex((p) => p.id === auto.from);
    auto = null;
    if (back >= 0) goToPage(back, { quiet: true });
  } else auto = null;
  paintChip();
}

function setFocus(f) {
  if (!f?.app) return;
  state.live.focus = { app: f.app, name: f.name || f.app, shell: Boolean(f.shell) };
  if (f.app === lastApp) return;
  lastApp = f.app;
  apply();
}

function paintChip() {
  const head = document.querySelector(".page-head");
  if (!head) return;
  const show = Boolean(auto && currentPage()?.id === auto.to);
  if (!chip) {
    chip = h("span", { class: "page-auto", "data-tip": tr("Strona pokazana sama, bo ten program jest na wierzchu na komputerze") }, icon("focus"), h("span"));
  }
  if (show) {
    chip.lastChild.textContent = auto.name;
    if (chip.parentNode !== head) head.append(chip);
  } else chip.remove();
}

export function mountAutoPage() {
  if (isGuest()) return;
  for (const ev of ["pointerdown", "keydown", "wheel"]) addEventListener(ev, () => (lastTouch = Date.now()), { capture: true, passive: true });
  on("ws:hello", (msg) => {
    state.live.recentApps = Array.isArray(msg.recentApps) ? msg.recentApps : [];
    setFocus(msg.focus);
  });
  on("ws:focus", (msg) => {
    if (Array.isArray(msg.recent)) state.live.recentApps = msg.recent;
    setFocus(msg);
  });
  on("grid-rendered", ({ page } = {}) => {
    if (auto && page?.id !== auto.to) auto = null;
    paintChip();
  });
  on("prefs", ({ key }) => {
    if (key !== "autoPage") return;
    if (!state.prefs.autoPage) {
      auto = null;
      paintChip();
      return;
    }
    lastApp = null;
    setFocus(state.live.focus);
  });
}

export function pageAppsField(initial = []) {
  let apps = [...new Set(initial)];
  const nameOf = (app) => state.live.recentApps.find((a) => a.app === app)?.name || app;
  const list = h("div", { class: "chips sm page-apps" });
  const add = h("button", { class: "chip chip-add", type: "button" }, icon("plus"), tr("Dodaj program"));
  const custom = h("input", { class: "input page-apps-input", type: "text", maxlength: "64", autocomplete: "off", spellcheck: "false", placeholder: tr("Nazwa procesu, np. code"), hidden: true, enterkeyhint: "done" });

  const paint = () => {
    list.replaceChildren(
      ...[
        ...apps.map((app) =>
          h(
            "button",
            { class: "chip is-on", type: "button", "aria-label": tr`Usuń ${nameOf(app)}`, "data-tip": tr`Proces: ${app}`, onClick: () => { haptic(6); apps = apps.filter((x) => x !== app); paint(); } },
            appIconEl({ proc: app }, { size: 32, fallback: "app-window", className: "chip-app-ico" }),
            h("span", { text: nameOf(app) }),
            icon("x")
          )
        ),
        apps.length < 12 ? add : null,
      ].filter(Boolean)
    );
  };
  const push = (app) => {
    const v = String(app || "").trim().toLowerCase().replace(/\.exe$/, "");
    if (!/^[a-z0-9][a-z0-9 ._+-]{0,63}$/.test(v) || apps.includes(v)) return false;
    apps.push(v);
    paint();
    return true;
  };
  add.addEventListener("click", () => {
    const recent = state.live.recentApps.filter((a) => !apps.includes(a.app)).slice(0, 10);
    openMenu(
      add,
      [
        recent.length ? { head: h("span", { class: "menu-title" }, icon("history"), h("span", { text: tr("Ostatnio na komputerze") })) } : { head: h("span", { class: "menu-title is-note" }, icon("info"), h("span", { text: tr("Przełącz się na komputerze na program, a pojawi się tutaj") })) },
        ...recent.map((a) => ({ label: a.name, iconNode: appIconEl({ proc: a.app }, { size: 48, fallback: "app-window", className: "menu-app-ico" }), onClick: () => push(a.app) })),
        "sep",
        { label: tr("Wpisz nazwę procesu"), iconNode: icon("keyboard"), onClick: () => { custom.hidden = false; custom.focus(); } },
      ],
      { title: tr("Program") }
    );
  });
  custom.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    if (push(custom.value)) {
      custom.value = "";
      custom.hidden = true;
    }
  });
  paint();
  const el = h(
    "div",
    { class: "field" },
    h("span", { class: "field-label" }, tr("Przy programach"), h("span", { class: "opt", text: tr("strona pokaże się sama") })),
    list,
    custom,
    h("p", { class: "field-hint", text: tr("Gdy na komputerze przejdziesz do takiego programu, panel sam otworzy tę stronę, a potem wróci.") })
  );
  return {
    el,
    get values() {
      if (custom.value.trim()) push(custom.value);
      return apps;
    },
  };
}
