import { h, icon, animate, EASE, toYMD, parseYMD, MONTHS, WEEKDAYS_SHORT, MONTHS_GEN, WEEKDAYS, isoDay, haptic, finePointer } from "../utils.js";
import { openPopover } from "./popover.js";

const sameDay = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function relativeDay(d) {
  const diff = Math.round((startOfDay(d) - startOfDay(new Date())) / 86400000);
  if (diff === 0) return "dziś";
  if (diff === 1) return "jutro";
  if (diff === 2) return "pojutrze";
  if (diff === -1) return "wczoraj";
  if (diff > 0) return `za ${diff} dni`;
  return `${-diff} dni temu`;
}

export function createCalendar({ value = null, min = null, onPick, quick = true } = {}) {
  let selected = value ? startOfDay(value) : null;
  const minDay = min ? startOfDay(min) : null;
  let focusDate = selected || startOfDay(new Date());
  if (minDay && focusDate < minDay) focusDate = minDay;
  let view = new Date(focusDate.getFullYear(), focusDate.getMonth(), 1);

  const titleBox = h("div", { class: "cal-title", "aria-live": "polite" });
  const prev = h("button", { class: "cal-nav", type: "button", "aria-label": "Poprzedni miesiąc", onClick: () => shift(-1) }, icon("chevron-left"));
  const next = h("button", { class: "cal-nav", type: "button", "aria-label": "Następny miesiąc", onClick: () => shift(1) }, icon("chevron-right"));
  const body = h("div", { class: "cal-body" });
  const el = h(
    "div",
    { class: "cal" },
    h("div", { class: "cal-head" }, prev, titleBox, next),
    h("div", { class: "cal-week", "aria-hidden": "true" }, WEEKDAYS_SHORT.map((d) => h("span", { text: d }))),
    body
  );

  let grid = null;

  function buildGrid() {
    const first = new Date(view.getFullYear(), view.getMonth(), 1);
    const start = addDays(first, -(isoDay(first) - 1));
    const today = startOfDay(new Date());
    const g = h("div", { class: "cal-grid", role: "grid", "aria-label": `${cap(MONTHS[view.getMonth()])} ${view.getFullYear()}` });
    for (let i = 0; i < 42; i++) {
      const d = addDays(start, i);
      const out = d.getMonth() !== view.getMonth();
      const disabled = minDay && d < minDay;
      const isFocus = sameDay(d, focusDate);
      const b = h(
        "button",
        {
          class: `cal-day${out ? " is-out" : ""}${sameDay(d, today) ? " is-today" : ""}`,
          type: "button",
          role: "gridcell",
          tabindex: isFocus ? "0" : "-1",
          disabled: Boolean(disabled),
          "aria-selected": String(Boolean(sameDay(d, selected))),
          "aria-label": `${WEEKDAYS[isoDay(d) - 1]}, ${d.getDate()} ${MONTHS_GEN[d.getMonth()]} ${d.getFullYear()}`,
          dataset: { ymd: toYMD(d) },
          onClick: () => pick(d),
        },
        String(d.getDate())
      );
      g.append(b);
    }
    return g;
  }

  function paintTitle(dir = 0) {
    const span = h("span", { text: `${cap(MONTHS[view.getMonth()])} ${view.getFullYear()}` });
    const old = titleBox.firstElementChild;
    titleBox.append(span);
    if (old) {
      if (dir) {
        animate(old, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateY(${dir * -10}px)` }], { duration: 160 }).finished?.then?.(() => old.remove(), () => old.remove());
        animate(span, [{ opacity: 0, transform: `translateY(${dir * 10}px)` }, { opacity: 1, transform: "none" }], { duration: 220, easing: EASE.out });
      } else old.remove();
    }
    prev.disabled = Boolean(minDay && new Date(view.getFullYear(), view.getMonth(), 0) < minDay);
  }

  function paint(dir = 0, focus = false) {
    const old = grid;
    grid = buildGrid();
    if (old && dir) {
      old.style.position = "absolute";
      old.style.inset = "0";
      old.style.pointerEvents = "none";
      body.append(grid);
      const a = animate(old, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${dir * -28}%)` }], { duration: 220, easing: EASE.out });
      Promise.resolve(a.finished).catch(() => {}).then(() => old.remove());
      animate(grid, [{ opacity: 0, transform: `translateX(${dir * 28}%)` }, { opacity: 1, transform: "none" }], { duration: 260, easing: EASE.out });
    } else {
      old?.remove();
      body.append(grid);
    }
    paintTitle(dir);
    if (focus) grid.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  }

  function shift(delta, focus = false) {
    view = new Date(view.getFullYear(), view.getMonth() + delta, 1);
    const last = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
    focusDate = new Date(view.getFullYear(), view.getMonth(), Math.min(focusDate.getDate(), last));
    if (minDay && focusDate < minDay) focusDate = minDay;
    haptic(4);
    paint(delta, focus);
  }

  function moveFocus(d) {
    if (minDay && d < minDay) d = minDay;
    focusDate = d;
    if (d.getMonth() !== view.getMonth() || d.getFullYear() !== view.getFullYear()) {
      const dir = d > view ? 1 : -1;
      view = new Date(d.getFullYear(), d.getMonth(), 1);
      paint(dir, true);
    } else {
      for (const b of grid.children) b.tabIndex = b.dataset.ymd === toYMD(d) ? 0 : -1;
      grid.querySelector(`[data-ymd="${toYMD(d)}"]`)?.focus({ preventScroll: true });
    }
  }

  function pick(d) {
    if (minDay && d < minDay) return;
    selected = startOfDay(d);
    focusDate = selected;
    haptic(8);
    if (d.getMonth() !== view.getMonth()) {
      const dir = d > view ? 1 : -1;
      view = new Date(d.getFullYear(), d.getMonth(), 1);
      paint(dir);
    } else {
      for (const b of grid.children) {
        b.setAttribute("aria-selected", String(b.dataset.ymd === toYMD(selected)));
        b.tabIndex = b.dataset.ymd === toYMD(selected) ? 0 : -1;
      }
    }
    onPick?.(selected);
  }

  body.addEventListener("keydown", (e) => {
    const map = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in map) {
      e.preventDefault();
      moveFocus(addDays(focusDate, map[e.key]));
    } else if (e.key === "Home") {
      e.preventDefault();
      moveFocus(addDays(focusDate, -(isoDay(focusDate) - 1)));
    } else if (e.key === "End") {
      e.preventDefault();
      moveFocus(addDays(focusDate, 7 - isoDay(focusDate)));
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      shift(e.key === "PageUp" ? -1 : 1, true);
    }
  });

  let sx = 0;
  let sy = 0;
  let st = 0;
  let tracking = false;
  body.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    tracking = true;
    sx = e.clientX;
    sy = e.clientY;
    st = performance.now();
  });
  body.addEventListener("pointerup", (e) => {
    if (!tracking) return;
    tracking = false;
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    const v = Math.abs(dx) / Math.max(1, performance.now() - st);
    if (Math.abs(dx) > Math.abs(dy) * 1.4 && (Math.abs(dx) > 50 || (v > 0.35 && Math.abs(dx) > 20))) shift(dx < 0 ? 1 : -1);
  });
  body.addEventListener("pointercancel", () => (tracking = false));

  if (quick) {
    const today = startOfDay(new Date());
    const q = [
      ["Dziś", today],
      ["Jutro", addDays(today, 1)],
      ["Za tydzień", addDays(today, 7)],
    ].filter(([, d]) => !minDay || d >= minDay);
    el.append(h("div", { class: "cal-quick" }, q.map(([label, d]) => h("button", { class: "chip", type: "button", onClick: () => pick(d) }, label))));
  }

  paint();
  return {
    el,
    get value() {
      return selected;
    },
    focus() {
      grid.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
    },
  };
}

export function describeDate(d) {
  if (!d) return { label: "", desc: "" };
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return { label: cap(`${WEEKDAYS[isoDay(d) - 1]}, ${d.getDate()} ${MONTHS_GEN[d.getMonth()]}${thisYear ? "" : ` ${d.getFullYear()}`}`), desc: cap(relativeDay(d)) };
}

export function createDateField({ value = "", onChange, min = null, label = "Data", placeholder = "Wybierz datę" } = {}) {
  let current = parseYMD(value);
  const lbl = h("span", { class: "select-label" });
  const desc = h("span", { class: "select-desc" });
  const btn = h(
    "button",
    { class: "select", type: "button", "aria-haspopup": "dialog", "aria-expanded": "false", "aria-label": label },
    h("span", { class: "select-lead", "aria-hidden": "true" }, icon("calendar-days")),
    h("span", { class: "select-text" }, lbl, desc),
    h("span", { class: "select-chev", "aria-hidden": "true" }, icon("chevron-down"))
  );

  function paint() {
    const { label: l, desc: d } = describeDate(current);
    lbl.textContent = current ? l : placeholder;
    lbl.classList.toggle("placeholder", !current);
    desc.textContent = d;
    desc.hidden = !d;
  }

  btn.addEventListener("click", () => {
    openPopover({
      anchor: btn,
      title: label,
      width: 324,
      className: "date-pop",
      content: (ctrl) => {
        const cal = createCalendar({
          value: current,
          min,
          onPick: (d) => {
            current = d;
            paint();
            onChange?.(toYMD(d));
            setTimeout(() => ctrl.close(), 140);
          },
        });
        if (finePointer() && !ctrl.isSheet) requestAnimationFrame(() => cal.focus());
        return cal.el;
      },
    });
  });

  paint();
  return {
    el: btn,
    get value() {
      return current ? toYMD(current) : "";
    },
    set(ymd) {
      current = parseYMD(ymd);
      paint();
    },
  };
}
