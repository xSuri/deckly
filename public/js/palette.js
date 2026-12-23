import { h, icon, fuzzy, fold, isNarrow } from "./utils.js";
import { viewPages, allButtons } from "./state.js";
import { openDialog } from "./ui/dialog.js";
import { runButton } from "./run.js";
import { describeAction, accentVar, contentsText } from "./action-types.js";
import { buttonIconName, pageIconName } from "./glyphs.js";
import { tr } from "./i18n.js";

let open = null;
let commands = [];

export function setCommands(list) {
  commands = list.filter(Boolean);
}

const USAGE_KEY = "deckly-usage";
function loadUsage() {
  try {
    return JSON.parse(localStorage.getItem(USAGE_KEY) || "{}") || {};
  } catch {
    return {};
  }
}
function bump(key) {
  if (!key) return;
  const u = loadUsage();
  const cur = u[key] || { n: 0, at: 0 };
  u[key] = { n: Math.min(999, cur.n + 1), at: Date.now() };
  const keys = Object.keys(u);
  if (keys.length > 80) keys.sort((a, b) => u[a].at - u[b].at).slice(0, keys.length - 80).forEach((k) => delete u[k]);
  try {
    localStorage.setItem(USAGE_KEY, JSON.stringify(u));
  } catch {
  }
}
const usageBonus = (u) => (u ? Math.log2(1 + u.n) * 6 + (Date.now() - u.at < 864e5 ? 6 : 0) : 0);

function highlight(text, query) {
  const q = fold(query.trim());
  if (!q) return [text];
  const i = fold(text).indexOf(q);
  if (i < 0) return [text];
  return [text.slice(0, i), h("mark", { text: text.slice(i, i + q.length) }), text.slice(i + q.length)];
}

export function openPalette({ keyboard = false } = {}) {
  if (open) {
    open.close();
    return;
  }
  const input = h("input", { class: "input pal-input", type: "search", placeholder: isNarrow() ? tr("Szukaj albo „głośność 30”…") : tr("Szukaj przycisku albo wpisz np. „głośność 30”, „> git status”…"), autocomplete: "off", spellcheck: "false", enterkeyhint: "go", "aria-label": tr("Szukaj"), role: "combobox", "aria-expanded": "true", "aria-controls": "pal-list" });
  const list = h("ul", { class: "pal-list", id: "pal-list", role: "listbox" });
  let items = [];
  let active = 0;

  function build(query) {
    const q = query.trim();
    const fq = fold(q);
    const usage = loadUsage();
    const out = [];
    if (q) {
      for (const c of commands) {
        if (!c.parse) continue;
        const it = c.parse(fq, q);
        if (it) out.push({ score: 10000, group: tr("Szybka akcja"), quick: true, ...it, iconNode: icon(it.icon || "zap") });
      }
    }
    for (const { button: b, page } of allButtons()) {
      if (b.action?.type === "widget") continue;
      const label = b.label || describeAction(b.action);
      const score = fuzzy(q, `${label} ${describeAction(b.action)} ${page.name}`);
      if (score <= 0) continue;
      const key = `b:${b.id}`;
      out.push({
        key,
        score: score + (q ? usageBonus(usage[key]) : 0),
        group: tr("Przyciski"),
        label,
        sub: `${page.name} · ${describeAction(b.action)}`,
        iconNode: icon(buttonIconName(b)),
        accent: accentVar(b.color),
        run: () => runButton(b, { source: "palette" }),
      });
    }
    viewPages().forEach((p, i) => {
      const score = fuzzy(q, tr`strona ${p.name}`);
      if (score <= 0) return;
      const key = `p:${p.id}`;
      out.push({ key, score: score - 5 + (q ? usageBonus(usage[key]) : 0), group: tr("Strony"), label: tr`Przejdź do: ${p.name}`, sub: contentsText(p.buttons), iconNode: icon(pageIconName(p)), run: () => commands.find((c) => c.id === "goto")?.run(i) });
    });
    for (const c of commands) {
      if (c.hidden || c.parse) continue;
      const score = fuzzy(q, `${c.label} ${c.keywords || ""}`);
      if (score <= 0) continue;
      const key = `c:${c.label}`;
      out.push({ key, score: score - 2 + (q ? usageBonus(usage[key]) : 0), group: tr("Polecenia"), label: c.label, sub: c.sub || "", iconNode: icon(c.icon), kbd: c.kbd, run: c.run });
    }
    if (q) {
      out.sort((a, b) => b.score - a.score);
      return out.slice(0, 60);
    }
    const recent = out
      .filter((it) => usage[it.key])
      .sort((a, b) => usage[b.key].at - usage[a.key].at)
      .slice(0, 5)
      .map((it) => ({ ...it, group: tr("Ostatnio") }));
    return [...recent, ...out].slice(0, 60);
  }

  function paint() {
    items = build(input.value);
    active = 0;
    list.replaceChildren();
    if (!items.length) {
      list.append(h("li", { class: "list-empty", role: "presentation", text: tr("Nic nie znaleziono") }));
      return;
    }
    let group = null;
    items.forEach((it, i) => {
      if ((!input.value.trim() || it.quick) && it.group !== group) {
        group = it.group;
        list.append(h("li", { class: "opt-group", role: "presentation", text: group }));
      } else if (input.value.trim() && !it.quick && group === tr("Szybka akcja")) {
        group = "";
        list.append(h("li", { class: "opt-group", role: "presentation", text: tr("Wyniki") }));
      }
      const li = h(
        "li",
        { class: `pal-item${i === 0 ? " is-active" : ""}${it.quick ? " is-quick" : ""}`, role: "option", id: `pal-${i}`, "aria-selected": String(i === 0), style: it.accent ? { "--accent": it.accent } : null, onClick: () => choose(i) },
        h("span", { class: "li-icon" }, it.iconNode),
        h("span", { class: "li-text" }, h("span", { class: "li-title" }, ...highlight(it.label, input.value)), it.sub ? h("span", { class: "li-sub", text: it.sub }) : null),
        it.kbd ? h("kbd", { class: "k", text: it.kbd }) : null
      );
      li.addEventListener("mousemove", () => i !== active && setActive(i, false));
      list.append(li);
    });
    input.setAttribute("aria-activedescendant", "pal-0");
  }

  function setActive(i, scroll = true) {
    const els = list.querySelectorAll(".pal-item");
    els[active]?.classList.remove("is-active");
    els[active]?.setAttribute("aria-selected", "false");
    active = (i + items.length) % items.length;
    const el = els[active];
    el?.classList.add("is-active");
    el?.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", `pal-${active}`);
    if (scroll) el?.scrollIntoView({ block: "nearest" });
  }

  function choose(i) {
    const it = items[i];
    if (!it) return;
    bump(it.key);
    dlg.close();
    setTimeout(() => it.run?.(), keyboard ? 0 : 60);
  }

  input.addEventListener("input", paint);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(active + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(active - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(active);
    } else if (e.key === "Escape") {
      e.preventDefault();
      dlg.close();
    }
  });

  const hint = h(
    "div",
    { class: "pal-hint" },
    h("span", {}, h("kbd", { class: "k", text: "↑↓" }), tr("wybór")),
    h("span", {}, h("kbd", { class: "k", text: "Enter" }), tr("uruchom")),
    h("span", {}, h("kbd", { class: "k", text: "Esc" }), tr("zamknij"))
  );

  const dlg = openDialog({
    ariaLabel: tr("Paleta poleceń"),
    className: "palette",
    size: "lg",
    flush: true,
    instant: keyboard,
    variant: isNarrow() ? "page" : "center",
    body: (ctrl) => [
      h(
        "div",
        { class: "pal-input-wrap" },
        icon("search"),
        input,
        ctrl.page ? h("button", { class: "pal-cancel", type: "button", text: tr("Anuluj"), onClick: () => ctrl.close() }) : null
      ),
      list,
      hint,
    ],
    onClose: () => (open = null),
  });
  open = dlg;
  paint();
  input.focus({ preventScroll: true });
  if (document.activeElement !== input) requestAnimationFrame(() => input.focus({ preventScroll: true }));
  return dlg;
}
