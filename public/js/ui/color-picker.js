import { h, icon, clamp, haptic } from "../utils.js";
import { openPopover } from "./popover.js";
import { tr } from "../i18n.js";

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;

export function normHex(v) {
  const m = HEX.exec(String(v || "").trim());
  if (!m) return null;
  const s = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${s.toLowerCase()}`;
}

export function luminance(hex) {
  const n = parseInt(normHex(hex)?.slice(1) || "000000", 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function hexToHsv(hex) {
  const n = parseInt(normHex(hex)?.slice(1) || "22d3ee", 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let hue = 0;
  if (d) {
    if (max === r) hue = ((g - b) / d) % 6;
    else if (max === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    hue = (hue * 60 + 360) % 360;
  }
  return { h: hue, s: max ? d / max : 0, v: max };
}

function hsvToHex({ h: hue, s, v }) {
  const f = (n) => {
    const k = (n + hue / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return `#${[f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`;
}

function drag(el, fn, done) {
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.focus({ preventScroll: true });
    const r = el.getBoundingClientRect();
    const at = (ev) => fn(clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1));
    at(e);
    el.classList.add("is-drag");
    const move = (ev) => at(ev);
    const up = () => {
      el.classList.remove("is-drag");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      done();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  });
}

export function openColorPicker(anchor, { value = "#22d3ee", title = tr("Własny kolor"), onInput, onChange, previewEl = null, preview } = {}) {
  let hsv = hexToHsv(value);
  let hex = normHex(value) || hsvToHex(hsv);
  let sent = hex;

  const dot = h("span", { class: "cp-dot" });
  const sv = h(
    "div",
    { class: "cp-sv", tabindex: "0", role: "slider", "aria-label": tr("Nasycenie i jasność"), "aria-valuetext": "" },
    h("span", { class: "cp-sv-move", "aria-hidden": "true" }, dot)
  );
  const hueKnob = h("span", { class: "cp-knob" });
  const hue = h(
    "div",
    { class: "cp-hue", tabindex: "0", role: "slider", "aria-label": tr("Odcień"), "aria-valuemin": "0", "aria-valuemax": "360" },
    h("span", { class: "cp-hue-move", "aria-hidden": "true" }, hueKnob)
  );
  const field = h("input", { class: "input input-mono cp-hex", type: "text", maxlength: "7", autocomplete: "off", spellcheck: "false", autocapitalize: "none", "aria-label": tr("Kolor w zapisie szesnastkowym"), value: hex });

  function paint({ keepField = false, silent = false } = {}) {
    hex = hsvToHex(hsv);
    sv.style.setProperty("--hue", String(Math.round(hsv.h)));
    sv.style.setProperty("--x", hsv.s.toFixed(4));
    sv.style.setProperty("--y", (1 - hsv.v).toFixed(4));
    sv.style.setProperty("--c", hex);
    hue.style.setProperty("--h", (hsv.h / 360).toFixed(4));
    hue.style.setProperty("--hue", String(Math.round(hsv.h)));
    sv.setAttribute("aria-valuetext", tr`nasycenie ${Math.round(hsv.s * 100)}%, jasność ${Math.round(hsv.v * 100)}%`);
    hue.setAttribute("aria-valuenow", String(Math.round(hsv.h)));
    if (!keepField) {
      field.value = hex;
      field.removeAttribute("aria-invalid");
    }
    preview?.(hex);
    if (!silent) onInput?.(hex);
  }
  function commit() {
    if (hex === sent) return;
    sent = hex;
    onChange?.(hex);
  }

  drag(sv, (fx, fy) => { hsv = { ...hsv, s: fx, v: 1 - fy }; paint(); }, commit);
  drag(hue, (fx) => { hsv = { ...hsv, h: Math.min(359.9, fx * 360) }; paint(); }, () => { haptic(4); commit(); });

  const keys = (el, fn) =>
    el.addEventListener("keydown", (e) => {
      const step = e.shiftKey ? 0.1 : 0.02;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      if (!d) return;
      e.preventDefault();
      fn(d[0], d[1]);
      paint();
      commit();
    });
  keys(sv, (dx, dy) => (hsv = { ...hsv, s: clamp(hsv.s + dx, 0, 1), v: clamp(hsv.v + dy, 0, 1) }));
  keys(hue, (dx, dy) => (hsv = { ...hsv, h: (hsv.h + (dx || dy) * 360 + 360) % 360 }));

  const fromField = (final) => {
    const v = normHex(field.value);
    if (!v) {
      if (final) field.setAttribute("aria-invalid", "true");
      return;
    }
    field.removeAttribute("aria-invalid");
    hsv = hexToHsv(v);
    paint({ keepField: !final });
    if (final) commit();
  };
  field.addEventListener("input", () => fromField(false));
  field.addEventListener("change", () => fromField(true));
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      fromField(true);
    }
  });

  const ctrl = openPopover({
    anchor,
    title,
    className: "cp-pop",
    width: 290,
    content: (c) =>
      h(
        "div",
        { class: "cp" },
        sv,
        hue,
        h("div", { class: "cp-row" }, field, h("button", { class: "btn btn-primary cp-done", type: "button", onClick: () => { commit(); c.close(); } }, icon("check"), tr("Gotowe"))),
        previewEl
      ),
    onClose: commit,
  });
  paint({ silent: true });
  return ctrl;
}
