import { h, icon, fuzzy, fold, uid, finePointer, haptic } from "../utils.js";
import { openPopover } from "./popover.js";
import { tr } from "../i18n.js";

export function buildListbox({
  options,
  multi = false,
  isSelected,
  onPick,
  searchable = options.length > 8,
  searchPlaceholder = tr("Szukaj…"),
  emptyText = tr("Brak wyników"),
  tools = null,
  label = "",
}) {
  const listId = uid("lb");
  let query = "";
  let active = -1;
  let rows = [];
  let typeBuf = "";
  let typeTimer = null;

  const list = h("ul", {
    class: "listbox",
    role: "listbox",
    id: listId,
    tabindex: searchable ? "-1" : "0",
    "aria-label": label || null,
    "aria-multiselectable": multi ? "true" : null,
  });
  const input = searchable
    ? h("input", {
        class: "input",
        type: "search",
        placeholder: searchPlaceholder,
        autocomplete: "off",
        spellcheck: "false",
        enterkeyhint: "done",
        role: "combobox",
        "aria-expanded": "true",
        "aria-controls": listId,
        "aria-autocomplete": "list",
        "aria-label": searchPlaceholder,
      })
    : null;
  const keyTarget = input || list;

  function optionNode(o) {
    const lead = o.icon ? h("span", { class: "opt-icon" }, icon(o.icon)) : o.emoji ? h("span", { class: "opt-icon", text: o.emoji }) : null;
    return h(
      "li",
      {
        class: "opt",
        role: "option",
        id: uid("o"),
        "aria-selected": String(Boolean(isSelected(o.value))),
        "aria-disabled": o.disabled ? "true" : null,
      },
      multi ? h("span", { class: "opt-box", "aria-hidden": "true" }, icon("check")) : null,
      lead,
      h("span", { class: "opt-text" }, h("span", { class: "opt-label", text: o.label }), o.desc ? h("span", { class: "opt-desc", text: o.desc }) : null),
      multi ? null : h("span", { class: "opt-check", "aria-hidden": "true" }, icon("check"))
    );
  }

  function render() {
    const q = query.trim();
    let items = options.map((o) => ({ o, score: q ? fuzzy(q, `${o.label} ${o.desc || ""} ${o.keywords || ""}`) : 1 })).filter((x) => x.score > 0);
    if (q) items.sort((a, b) => b.score - a.score);
    list.replaceChildren();
    rows = [];
    let lastGroup = null;
    for (const { o } of items) {
      if (!q && o.group && o.group !== lastGroup) {
        list.append(h("li", { class: "opt-group", role: "presentation", text: o.group }));
        lastGroup = o.group;
      }
      const el = optionNode(o);
      const idx = rows.length;
      rows.push({ o, el });
      el.addEventListener("click", () => pick(idx));
      if (finePointer()) el.addEventListener("mousemove", () => idx !== active && setActive(idx, false));
      list.append(el);
    }
    if (!rows.length) list.append(h("li", { class: "list-empty", role: "presentation", text: emptyText }));
    active = -1;
  }

  function setActive(i, scroll = true) {
    rows[active]?.el.classList.remove("is-active");
    active = i;
    const r = rows[i];
    if (!r) {
      keyTarget.removeAttribute("aria-activedescendant");
      return;
    }
    r.el.classList.add("is-active");
    keyTarget.setAttribute("aria-activedescendant", r.el.id);
    if (scroll) r.el.scrollIntoView({ block: "nearest" });
  }

  function move(delta) {
    if (!rows.length) return;
    let i = active;
    for (let n = 0; n < rows.length; n++) {
      i = (i + delta + rows.length) % rows.length;
      if (!rows[i].o.disabled) break;
    }
    setActive(i);
  }

  function pick(i) {
    const r = rows[i];
    if (!r || r.o.disabled) return;
    haptic(6);
    onPick(r.o.value, r.o);
    if (multi) refresh();
  }

  function refresh() {
    for (const r of rows) r.el.setAttribute("aria-selected", String(Boolean(isSelected(r.o.value))));
  }

  keyTarget.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(-1);
    } else if (e.key === "Home" && !input) {
      e.preventDefault();
      setActive(rows.findIndex((r) => !r.o.disabled));
    } else if (e.key === "End" && !input) {
      e.preventDefault();
      for (let i = rows.length - 1; i >= 0; i--) if (!rows[i].o.disabled) return setActive(i);
    } else if (e.key === "Enter" || (e.key === " " && !input)) {
      if (active > -1) {
        e.preventDefault();
        pick(active);
      } else if (input && rows.length === 1) {
        e.preventDefault();
        pick(0);
      }
    } else if (!input && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      clearTimeout(typeTimer);
      typeBuf += fold(e.key);
      typeTimer = setTimeout(() => (typeBuf = ""), 650);
      const i = rows.findIndex((r) => !r.o.disabled && fold(r.o.label).startsWith(typeBuf));
      if (i > -1) setActive(i);
    }
  });

  input?.addEventListener("input", () => {
    query = input.value;
    render();
    if (query.trim() && rows.length) setActive(0, true);
  });

  render();

  const node = h("div", { class: "lb" }, input ? h("div", { class: "pop-search" }, input) : null, tools ? h("div", { class: "pop-tools" }, tools) : null, list);

  return {
    node,
    list,
    input,
    refresh,
    focus({ keyboard = finePointer() } = {}) {
      const i = rows.findIndex((r) => isSelected(r.o.value));
      requestAnimationFrame(() => {
        if (i > -1) setActive(i, true);
        if (keyboard) keyTarget.focus({ preventScroll: true });
      });
    },
    setOptions(next) {
      options = next;
      render();
    },
  };
}

export function createSelect({ options, value, onChange, placeholder = tr("Wybierz…"), label = "", searchable, showLead, disabled = false, id }) {
  const hasLead = showLead ?? options.some((o) => o.icon || o.emoji);
  const lead = hasLead ? h("span", { class: "select-lead", "aria-hidden": "true" }) : null;
  const lbl = h("span", { class: "select-label" });
  const desc = h("span", { class: "select-desc" });
  const btn = h(
    "button",
    {
      class: "select",
      type: "button",
      id: id || null,
      disabled,
      "aria-haspopup": "listbox",
      "aria-expanded": "false",
      "aria-label": label || null,
    },
    lead,
    h("span", { class: "select-text" }, lbl, desc),
    h("span", { class: "select-chev", "aria-hidden": "true" }, icon("chevron-down"))
  );

  function paint() {
    const o = options.find((x) => x.value === value);
    lbl.textContent = o ? o.label : placeholder;
    lbl.classList.toggle("placeholder", !o);
    desc.textContent = o?.desc || "";
    desc.hidden = !o?.desc;
    if (lead) {
      lead.replaceChildren();
      if (o?.icon) lead.append(icon(o.icon));
      else if (o?.emoji) lead.textContent = o.emoji;
      else lead.append(icon("circle-dot"));
    }
  }

  function set(v, fire = true) {
    const changed = v !== value;
    value = v;
    paint();
    if (fire && changed) onChange?.(v, options.find((x) => x.value === v));
  }

  function open() {
    openPopover({
      anchor: btn,
      title: label || placeholder,
      matchWidth: true,
      className: "select-pop",
      content: (ctrl) => {
        const lb = buildListbox({
          options,
          label,
          searchable,
          isSelected: (v) => v === value,
          onPick: (v) => {
            set(v);
            ctrl.close();
            if (finePointer()) btn.focus();
          },
        });
        lb.focus({ keyboard: finePointer() && !ctrl.isSheet });
        return lb.node;
      },
    });
  }

  btn.addEventListener("click", open);
  btn.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      open();
    }
  });

  paint();
  return {
    el: btn,
    get value() {
      return value;
    },
    set: (v) => set(v, false),
    setOptions(next) {
      options = next;
      paint();
    },
  };
}
