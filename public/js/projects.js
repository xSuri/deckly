import { h, icon, haptic, setText, syncChildren, plural, timeAgo } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { onTick, sizeModes, cascadeIn } from "./widget-kit.js";
import { openMenu } from "./ui/popover.js";
import { CLIENT_ID, DEVICE } from "./state.js";
import { byOs } from "./platform.js";
import { tr } from "./i18n.js";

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
  return g.branch ? `${g.branch} · ${ch}` : ch;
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

  const rows = new Map();
  let items = [];
  let loaded = false;
  let alive = true;
  let tick = 0;
  let busy = false;

  const menuFor = (anchor, p) =>
    openMenu(
      anchor,
      [
        { head: h("span", { class: "menu-title" }, icon("folder-open"), h("span", { text: p.name })) },
        ...OPEN_WITH.map((o) => ({ label: o.label, iconNode: icon(o.icon), onClick: () => openProject(p, o.how) })),
      ]
    );

  function row(p) {
    let r = rows.get(p.id);
    if (!r) {
      const name = h("span", { class: "pj-name", text: p.name });
      const branch = h("span", { class: "pj-branch" });
      const when = h("span", { class: "pj-when" });
      const dot = h("span", { class: "pj-dot", "aria-hidden": "true" });
      const main = h(
        "button",
        { class: "pj-main", type: "button", "aria-label": tr`Otwórz ${p.name} w VS Code`, "data-tip": tr("Otwórz w VS Code"), onClick: () => openProject(p) },
        h("span", { class: "pj-ico" }, icon("code"), dot),
        h("span", { class: "pj-text" }, name, h("span", { class: "pj-sub" }, icon("git-branch"), branch, when)),
        h("span", { class: "w-go", "aria-hidden": "true" }, icon("arrow-up-right"))
      );
      main.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        menuFor(main, r.p);
      });
      const more = h("button", { class: "pj-btn fx", type: "button", "aria-label": tr`Więcej dla ${p.name}`, "data-tip": tr("Terminal, Claude Code, folder"), onClick: (e) => { e.stopPropagation(); menuFor(more, r.p); } }, icon("ellipsis"));
      r = { el: h("div", { class: "pj-row w-row fx-card" }, main, more), branch, when, dot, p };
      rows.set(p.id, r);
    }
    r.p = p;
    const g = p.git;
    r.el.classList.toggle("no-git", !g);
    setText(r.branch, g ? gitText(g) : tr("bez Git"));
    setText(r.when, ` · ${timeAgo(p.at)}`);
    r.dot.dataset.state = !g || g.changes === null ? "" : g.changes ? "dirty" : "clean";
    return r.el;
  }

  function paint() {
    if (!loaded) return;
    el.removeAttribute("data-loading");
    for (const k of [...rows.keys()]) if (!items.some((p) => p.id === k)) rows.delete(k);
    const els = items.map(row);
    syncChildren(list, els);
    cascadeIn(els);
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
