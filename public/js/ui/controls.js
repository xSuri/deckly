import { h, icon, clamp, haptic, stretchMove } from "../utils.js";
import { showScrubTip, hideScrubTip, hoverScrub } from "./scrub-tip.js";
import { openColorPicker, luminance } from "./color-picker.js";
import { tr } from "../i18n.js";

export function createSwitch({ checked = false, onChange, label = "" } = {}) {
  const el = h("button", { class: "switch", type: "button", role: "switch", "aria-checked": String(checked), "aria-label": label || null });
  const set = (v, fire = true) => {
    checked = Boolean(v);
    el.setAttribute("aria-checked", String(checked));
    if (fire) onChange?.(checked);
  };
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    haptic(8);
    set(!checked);
  });
  return { el, get checked() { return checked; }, set };
}

export function toggleRow({ title, desc = "", iconName, checked, onChange }) {
  let on = Boolean(checked);
  const knob = h("span", { class: "switch", "aria-hidden": "true" });
  const row = h(
    "button",
    { class: "toggle-row", type: "button", role: "switch", onClick: () => { haptic(8); set(!on); } },
    h("span", { class: "tr-text" }, h("span", { class: "tr-title" }, iconName ? icon(iconName) : null, title), desc ? h("span", { class: "tr-desc", text: desc }) : null),
    knob
  );
  function set(v, fire = true) {
    on = Boolean(v);
    row.setAttribute("aria-checked", String(on));
    knob.setAttribute("aria-checked", String(on));
    if (fire) onChange?.(on);
  }
  set(on, false);
  return { el: row, get checked() { return on; }, set };
}

export function createSegmented({ options, value, onChange, full = false, label = "" }) {
  const ind = h("span", { class: "seg-ind", "aria-hidden": "true" });
  const el = h("div", { class: `seg${full ? " full" : ""}`, role: "radiogroup", "aria-label": label || null }, ind);
  const btns = options.map((o) =>
    h(
      "button",
      {
        class: "seg-btn",
        type: "button",
        role: "radio",
        "aria-checked": String(o.value === value),
        onClick: () => set(o.value),
      },
      o.icon ? icon(o.icon) : null,
      o.label ? h("span", { text: o.label }) : null
    )
  );
  el.append(...btns);

  function place(animate = true) {
    const i = options.findIndex((o) => o.value === value);
    const b = btns[i];
    if (!b || !b.offsetWidth) return;
    if (!animate) ind.style.transition = "none";
    const travel = Math.abs(b.offsetLeft - (ind._pos ?? b.offsetLeft));
    ind._pos = b.offsetLeft;
    if (animate) stretchMove(ind, { travel, size: b.offsetWidth, max: 0.24, duration: 440 });
    ind.style.width = `${b.offsetWidth}px`;
    ind.style.transform = `translateX(${b.offsetLeft}px)`;
    if (!animate) requestAnimationFrame(() => (ind.style.transition = ""));
  }

  function set(v, fire = true) {
    if (v === value && fire) return;
    value = v;
    btns.forEach((b, i) => b.setAttribute("aria-checked", String(options[i].value === v)));
    place(true);
    reveal();
    if (fire) {
      haptic(6);
      onChange?.(v);
    }
  }

  function reveal() {
    const b = btns[options.findIndex((o) => o.value === value)];
    if (!b || el.scrollWidth <= el.clientWidth) return;
    const pad = 24;
    if (b.offsetLeft - pad < el.scrollLeft) el.scrollTo({ left: Math.max(0, b.offsetLeft - pad), behavior: "smooth" });
    else if (b.offsetLeft + b.offsetWidth + pad > el.scrollLeft + el.clientWidth) el.scrollTo({ left: b.offsetLeft + b.offsetWidth + pad - el.clientWidth, behavior: "smooth" });
  }

  el.addEventListener("keydown", (e) => {
    const i = options.findIndex((o) => o.value === value);
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const n = clamp(i + (e.key === "ArrowRight" ? 1 : -1), 0, options.length - 1);
      set(options[n].value);
      btns[n].focus();
    }
  });

  const ro = new ResizeObserver(() => place(false));
  ro.observe(el);
  return { el, get value() { return value; }, set };
}

export function createSlider({ min = 0, max = 100, step = 1, value = 0, onInput, onChange, label = "", format = (v) => String(v), className = "", tip = true }) {
  const fill = h("div", { class: "slider-fill" });
  const ghost = h("div", { class: "slider-ghost" });
  const thumb = h("div", { class: "slider-thumb" });
  const el = h(
    "div",
    {
      class: `slider ${className}`,
      role: "slider",
      tabindex: "0",
      "aria-label": label || null,
      "aria-valuemin": String(min),
      "aria-valuemax": String(max),
    },
    h("div", { class: "slider-track" }, ghost, fill),
    thumb
  );

  const snap = (v) => clamp(Math.round((v - min) / step) * step + min, min, max);
  function render() {
    el.style.setProperty("--v", String((value - min) / (max - min || 1)));
    el.setAttribute("aria-valuenow", String(value));
    el.setAttribute("aria-valuetext", format(value));
  }
  function set(v, { fire = true, commit = false } = {}) {
    const nv = snap(v);
    const changed = nv !== value;
    value = nv;
    render();
    if (fire && changed) onInput?.(value);
    if (commit) onChange?.(value);
  }

  let dragging = false;
  const vertical = () => el.classList.contains("is-vertical");
  const fromEvent = (e) => {
    const r = el.getBoundingClientRect();
    if (vertical()) return min + ((r.bottom - e.clientY) / r.height) * (max - min);
    return min + ((e.clientX - r.left) / r.width) * (max - min);
  };
  const ratioOf = (v) => (v - min) / (max - min || 1);
  const tipAtThumb = () => {
    if (!tip) return;
    const r = el.getBoundingClientRect();
    const p = ratioOf(value);
    showScrubTip(el, { x: r.left + p * r.width, y: r.bottom - p * r.height, text: format(value), vertical: vertical() });
  };
  if (tip) {
    hoverScrub(
      el,
      (e) => {
        const v = snap(fromEvent(e));
        el.style.setProperty("--hv", ratioOf(v).toFixed(4));
        return { text: format(v) };
      },
      { vertical, busy: () => dragging }
    );
  }
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    el.classList.add("is-drag");
    el.setPointerCapture(e.pointerId);
    set(fromEvent(e));
    tipAtThumb();
    e.preventDefault();
  });
  el.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    set(fromEvent(e));
    el.style.setProperty("--hv", ratioOf(value).toFixed(4));
    tipAtThumb();
  });
  const end = (e) => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove("is-drag");
    if (!(e?.pointerType === "mouse" && e.type === "pointerup" && el.matches(":hover"))) {
      el.classList.remove("is-hover");
      hideScrubTip(el, e?.pointerType === "mouse" ? 0 : 450);
    }
    onChange?.(value);
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("keydown", (e) => {
    const big = (max - min) / 10;
    const map = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: big, PageDown: -big };
    if (e.key in map) {
      e.preventDefault();
      set(value + map[e.key], { commit: true });
    } else if (e.key === "Home") set(min, { commit: true });
    else if (e.key === "End") set(max, { commit: true });
  });

  render();
  return {
    el,
    get value() { return value; },
    get dragging() { return dragging; },
    set: (v) => !dragging && set(v, { fire: false }),
  };
}

export function createChips({ options, values = [], onChange, className = "", label = "" }) {
  const sel = new Set(values);
  const el = h("div", { class: `chips ${className}`, role: "group", "aria-label": label || null });
  for (const o of options) {
    const b = h(
      "button",
      {
        class: `chip ${o.className || ""}`,
        type: "button",
        "aria-pressed": String(sel.has(o.value)),
        "data-tip": o.title || null,
        onClick: () => {
          if (sel.has(o.value)) sel.delete(o.value);
          else sel.add(o.value);
          b.setAttribute("aria-pressed", String(sel.has(o.value)));
          haptic(6);
          onChange?.([...sel]);
        },
      },
      o.icon ? icon(o.icon) : null,
      o.label
    );
    el.append(b);
  }
  return { el, get values() { return [...sel]; } };
}

export function createSwatches({ colors, value, onChange, gradient = false, label = tr("Kolor"), custom = null }) {
  const el = h("div", { class: "swatches", role: "radiogroup", "aria-label": label });
  const tick = () => h("span", { class: "swatch-tick", "aria-hidden": "true" }, icon("check"));
  const isCustom = (v) => typeof v === "string" && v.startsWith("#") && !colors.some((c) => c.value === v);
  const mark = () => {
    items.forEach((x, i) => x.setAttribute("aria-checked", String(colors[i].value === value)));
    if (own) {
      own.setAttribute("aria-checked", String(isCustom(value)));
      own.classList.toggle("has-color", isCustom(value));
      if (isCustom(value)) {
        own.style.setProperty("--c", value);
        own.classList.toggle("is-light", luminance(value) > 0.2);
      }
    }
  };
  const items = colors.map((c) =>
    h(
      "button",
      {
        class: `swatch${gradient ? " grad" : ""}${c.className ? ` ${c.className}` : ""}`,
        type: "button",
        role: "radio",
        "aria-checked": "false",
        "aria-label": c.label,
        "data-tip": c.label,
        style: gradient ? { "--c1": c.c1, "--c2": c.c2 } : { "--c": c.hex },
        onClick: () => {
          value = c.value;
          mark();
          haptic(6);
          onChange?.(value);
        },
      },
      tick()
    )
  );
  let own = null;
  if (custom) {
    let last = isCustom(value) ? value : "";
    own = h(
      "button",
      { class: "swatch swatch--custom", type: "button", role: "radio", "aria-checked": "false", "aria-label": custom.label || tr("Własny kolor"), "data-tip": custom.label || tr("Własny kolor"), "aria-haspopup": "dialog" },
      h("span", { class: "swatch-plus", "aria-hidden": "true" }, icon("plus")),
      tick()
    );
    own.addEventListener("click", () => {
      haptic(6);
      openColorPicker(own, {
        value: last || "#22d3ee",
        title: custom.title || custom.label || tr("Własny kolor"),
        previewEl: custom.previewEl || null,
        preview: custom.preview,
        onInput: (hex) => {
          last = hex;
          value = hex;
          mark();
        },
        onChange: (hex) => {
          last = hex;
          value = hex;
          mark();
          onChange?.(hex);
        },
      });
    });
  }
  el.append(...items, ...(own ? [own] : []));
  mark();
  return {
    el,
    get value() {
      return value;
    },
    set(v) {
      value = v;
      mark();
    },
  };
}
