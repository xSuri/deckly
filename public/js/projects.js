import { h, icon, haptic, setText, syncChildren, plural, timeAgo } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { onTick, sizeModes, cascadeIn } from "./widget-kit.js";
import { openMenu } from "./ui/popover.js";
import { confirmDialog, openDialog } from "./ui/dialog.js";
import { CLIENT_ID, DEVICE, isGuest } from "./state.js";
import { byOs } from "./platform.js";
import { tr, lowerFirst } from "./i18n.js";

const POLL_S = 15;

const OPEN_WITH = [
  { how: "code", label: tr("Otwórz w VS Code"), icon: "code" },
  { how: "terminal", label: tr("Terminal w tym folderze"), icon: "terminal" },
  { how: "claude", label: tr("Claude Code w tym folderze"), icon: "bot" },
  { how: "explorer", label: byOs({ windows: tr("Pokaż w Eksploratorze"), macos: tr("Pokaż w Finderze"), other: tr("Pokaż folder") }), icon: "folder-open" },
];

export async function openProject(p, how = "code", { quiet = false } = {}) {
  haptic(10);
  try {
    await api("/projects/open", { method: "POST", body: { id: p.id, how, client: CLIENT_ID, device: DEVICE } });
    if (!quiet) toast(OPEN_WITH.find((o) => o.how === how)?.label || tr("Otwarto"), { type: "ok", icon: OPEN_WITH.find((o) => o.how === how)?.icon || "code", detail: p.name });
    return true;
  } catch (err) {
    if (!err.pin) toast(tr("Nie udało się otworzyć projektu"), { type: "err", detail: err.message });
    return false;
  }
}

function gitText(g) {
  if (!g) return "";
  if (g.changes === null) return g.branch || "";
  const ch = g.changes ? `${g.changes} ${plural(g.changes, "zmiana", "zmiany", "zmian")}` : tr("bez zmian");
  const sync = [g.ahead > 0 && `↑${g.ahead}`, g.behind > 0 && `↓${g.behind}`].filter(Boolean).join(" ");
  return [g.branch, sync, ch].filter(Boolean).join(" · ");
}

const GIT_BUSY = { fetch: tr("Sprawdzam serwer…"), pull: tr("Pobieram zmiany…"), push: tr("Wysyłam zmiany…"), switch: tr("Zmieniam gałąź…") };
const GIT_DONE = { fetch: tr("Sprawdzono serwer"), pull: tr("Pobrano zmiany"), push: tr("Wysłano zmiany"), switch: tr("Zmieniono gałąź") };
const GIT_ICON = { fetch: "refresh-cw", pull: "download", push: "upload", switch: "git-branch" };
const gitBusy = new Map();
const commits = (n) => `${n} ${plural(n, "commit", "commity", "commitów")}`;

function fetchedText(g) {
  if (!g) return "";
  return [g.behind > 0 && tr`Do pobrania: ${commits(g.behind)}`, g.ahead > 0 && tr`Do wysłania: ${commits(g.ahead)}`].filter(Boolean).join(" · ") || tr("Masz najnowszą wersję");
}

async function doGit(p, op, refresh, branch = "") {
  if (gitBusy.has(p.id)) return;
  if (op === "push") {
    const g = p.git || {};
    const ok = await confirmDialog({
      title: tr`Wysłać zmiany z projektu ${p.name}?`,
      message: g.upstream === false ? tr`Gałąź ${g.branch} pojawi się na serwerze po raz pierwszy.` : tr`Gałąź ${g.branch}, ${commits(g.ahead || 0)}.`,
      confirmText: tr("Wyślij"),
      iconName: "upload",
    });
    if (!ok) return;
  }
  gitBusy.set(p.id, GIT_BUSY[op]);
  refresh();
  haptic(10);
  try {
    const res = await api("/projects/git", { method: "POST", body: { id: p.id, op, branch } });
    p.git = res.git || p.git;
    toast(`${p.name}: ${lowerFirst(GIT_DONE[op])}`, { type: "ok", icon: GIT_ICON[op], detail: op === "fetch" ? fetchedText(p.git) : p.git?.branch || "" });
  } catch (err) {
    if (!err.pin) toast(tr`${p.name}: nie udało się`, { type: "err", detail: err.message, duration: 7000 });
  } finally {
    gitBusy.delete(p.id);
    refresh();
  }
}

async function openBranches(anchor, p, refresh) {
  let list;
  try {
    list = (await api(`/projects/branches?id=${encodeURIComponent(p.id)}`)).branches;
  } catch (err) {
    if (!err.pin) toast(tr("Nie udało się odczytać gałęzi"), { type: "err", detail: err.message });
    return;
  }
  if (!anchor.isConnected) return;
  openMenu(
    anchor,
    [
      { head: h("span", { class: "menu-title" }, icon("git-branch"), h("span", { text: p.name })) },
      ...list.map((b) => ({ label: b.remote ? tr`${b.name} (z serwera)` : b.name, iconNode: icon(b.remote ? "globe" : "git-branch"), checked: b.here, onClick: () => b.here || doGit(p, "switch", refresh, b.name) })),
    ],
    { title: tr("Zmień gałąź") }
  );
}

function gitItems(anchor, p, refresh) {
  const g = p.git;
  if (!g || isGuest()) return [];
  if (gitBusy.has(p.id)) return ["sep", { head: h("span", { class: "menu-title is-note", text: gitBusy.get(p.id) }) }];
  const canPush = g.branch && (g.ahead > 0 || g.upstream === false);
  return [
    "sep",
    { label: tr("Sprawdź, co nowego na serwerze"), iconNode: icon("refresh-cw"), onClick: () => doGit(p, "fetch", refresh) },
    g.upstream === false ? null : { label: g.behind > 0 ? tr`Pobierz zmiany (${g.behind})` : tr("Pobierz zmiany"), iconNode: icon("download"), onClick: () => doGit(p, "pull", refresh) },
    canPush ? { label: g.ahead > 0 ? tr`Wyślij zmiany (${g.ahead})` : tr("Wyślij gałąź na serwer"), iconNode: icon("upload"), onClick: () => doGit(p, "push", refresh) } : null,
    { label: tr("Zmień gałąź…"), iconNode: icon("git-branch"), onClick: () => openBranches(anchor, p, refresh) },
  ].filter(Boolean);
}

function projectRows(refresh, opened) {
  const rows = new Map();
  const menuFor = (anchor, p) =>
    openMenu(anchor, [
      { head: h("span", { class: "menu-title" }, icon("folder-open"), h("span", { text: p.name })) },
      ...OPEN_WITH.map((o) => ({ label: o.label, iconNode: icon(o.icon), onClick: () => openProject(p, o.how).then((ok) => ok && opened?.()) })),
      ...gitItems(anchor, p, refresh),
    ]);

  function row(p) {
    let r = rows.get(p.id);
    if (!r) {
      const name = h("span", { class: "pj-name", text: p.name });
      const branch = h("span", { class: "pj-branch" });
      const when = h("span", { class: "pj-when" });
      const dot = h("span", { class: "pj-dot", "aria-hidden": "true" });
      const main = h(
        "button",
        { class: "pj-main", type: "button", "aria-label": tr`Otwórz ${p.name} w VS Code`, "data-tip": tr("Otwórz w VS Code"), onClick: () => openProject(r.p).then((ok) => ok && opened?.()) },
        h("span", { class: "pj-ico" }, icon("code"), dot),
        h("span", { class: "pj-text" }, name, h("span", { class: "pj-sub" }, icon("git-branch"), branch, when)),
        h("span", { class: "w-go", "aria-hidden": "true" }, icon("arrow-up-right"))
      );
      main.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        menuFor(main, r.p);
      });
      const more = h("button", { class: "pj-btn fx", type: "button", "aria-label": tr`Więcej dla ${p.name}`, "data-tip": tr("Terminal, Claude Code, Git"), onClick: (e) => { e.stopPropagation(); menuFor(more, r.p); } }, icon("ellipsis"));
      const sheen = h("span", { class: "w-sheen", "aria-hidden": "true" });
      r = { el: h("div", { class: "pj-row w-row fx-card" }, sheen, main, more), branch, when, dot, p };
      rows.set(p.id, r);
    }
    r.p = p;
    const g = p.git;
    const busy = gitBusy.get(p.id);
    r.el.classList.toggle("no-git", !g);
    r.el.classList.toggle("is-busy", Boolean(busy));
    setText(r.branch, busy || (g ? gitText(g) : tr("bez Git")));
    setText(r.when, busy ? "" : ` · ${timeAgo(p.at)}`);
    r.dot.dataset.state = !g || g.changes === null ? "" : g.changes ? "dirty" : "clean";
    return r.el;
  }

  return {
    sync(list, items) {
      for (const k of [...rows.keys()]) if (!items.some((p) => p.id === k)) rows.delete(k);
      const els = items.map(row);
      syncChildren(list, els);
      cascadeIn(els);
    },
  };
}

export function openProjects({ instant = false } = {}) {
  let items = [];
  let state = "load";
  const find = h("input", { class: "input", type: "text", placeholder: tr("Szukaj projektu"), "aria-label": tr("Szukaj projektu"), autocomplete: "off", autocapitalize: "none", spellcheck: "false", enterkeyhint: "go", hidden: true });
  const list = h("div", { class: "pj-window" });
  const note = h("p", { class: "field-hint", text: tr("Wczytuję projekty…") });
  const rows = projectRows(() => paint(), () => ctrl.close());
  const shown = () => {
    const q = find.value.trim().toLocaleLowerCase();
    return q ? items.filter((p) => `${p.name} ${p.git?.branch || ""}`.toLocaleLowerCase().includes(q)) : items;
  };
  function paint() {
    const now = shown();
    rows.sync(list, now);
    find.hidden = items.length < 7;
    note.hidden = now.length > 0;
    if (state === "ready") note.textContent = items.length ? tr("Nic nie pasuje") : tr("Otwórz folder w VS Code, a pojawi się tutaj");
  }
  find.addEventListener("input", paint);
  find.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !shown().length) return;
    e.preventDefault();
    openProject(shown()[0]).then((ok) => ok && ctrl.close());
  });
  const ctrl = openDialog({ title: tr("Projekty"), subtitle: tr("Dotknij, aby otworzyć w VS Code"), icon: "folder-open", size: "md", className: "dlg-projects", instant, body: [find, note, list] });
  api("/projects").then(
    (res) => {
      items = Array.isArray(res.projects) ? res.projects : [];
      state = "ready";
      paint();
      if (!find.hidden && matchMedia("(pointer: fine)").matches) find.focus({ preventScroll: true });
    },
    (err) => (note.textContent = err.message || tr("Nie udało się odczytać projektów"))
  );
  return ctrl;
}

export function projectsWidget() {
  const count = h("span", { class: "pj-count" });
  const head = h("div", { class: "pj-head" }, h("span", { class: "w-title" }, icon("folder-open"), tr("Projekty")), count);
  const list = h("div", { class: "pj-list" });
  const emptyText = h("span", { text: tr("Otwórz folder w VS Code, a pojawi się tutaj") });
  const empty = h("div", { class: "pj-empty" }, icon("folder-open"), h("b", { text: tr("Brak projektów") }), emptyText);
  const mini = h("button", { class: "pj-mini fx", type: "button", "aria-label": tr("Ostatnie projekty") }, icon("folder-open"), h("span", { class: "pj-mini-l", text: tr("Projekty") }));
  mini.addEventListener("click", () => {
    haptic(6);
    if (!items.length) return toast(tr("Brak ostatnich projektów"), { type: "info", icon: "folder-open" });
    openMenu(mini, items.map((p) => ({ label: p.name, iconNode: icon("code"), onClick: () => openProject(p) })), { title: tr("Otwórz w VS Code") });
  });
  const el = h("div", { class: "widget w-pj", "data-loading": "" }, head, list, empty, mini);

  const rows = projectRows(() => paint());
  let items = [];
  let loaded = false;
  let alive = true;
  let tick = 0;
  let busy = false;

  function paint() {
    if (!loaded) return;
    el.removeAttribute("data-loading");
    rows.sync(list, items);
    el.classList.toggle("is-empty", !items.length);
    const dirty = items.filter((p) => p.git?.changes > 0).length;
    rollText(count, dirty ? String(dirty) : "");
    count.dataset.tip = dirty ? tr`${plural(dirty, "projekt ma", "projekty mają", "projektów ma")} niezapisane w Git zmiany` : "";
  }

  async function load() {
    if (!alive || busy || document.visibilityState !== "visible") return;
    busy = true;
    try {
      const res = await api("/projects");
      items = Array.isArray(res.projects) ? res.projects : [];
      loaded = true;
      el.classList.remove("is-err");
      paint();
    } catch (err) {
      if (!loaded) {
        loaded = true;
        items = [];
        emptyText.textContent = err.message || tr("Nie udało się odczytać projektów");
        paint();
      }
      el.classList.add("is-err");
    } finally {
      busy = false;
    }
  }

  const stopModes = sizeModes(el, (w, hgt) => (w < 170 || hgt < 70 ? "mini" : hgt < 150 ? "bar" : "list"));
  const offTick = onTick(() => {
    if (!el.isConnected) return;
    tick += 1;
    if (tick === 5 || tick % POLL_S === 0) load();
  });
  load();
  const onVis = () => document.visibilityState === "visible" && load();
  document.addEventListener("visibilitychange", onVis);
  return {
    el,
    destroy() {
      alive = false;
      offTick();
      stopModes();
      document.removeEventListener("visibilitychange", onVis);
    },
  };
}
