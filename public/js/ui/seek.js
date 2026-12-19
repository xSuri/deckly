import { h, clamp, formatDuration, haptic } from "../utils.js";
import { showScrubTip, hideScrubTip, hoverScrub } from "./scrub-tip.js";
import { tr } from "../i18n.js";

const MINUS = "−";

function delta(to, from) {
  const d = Math.round(to - from);
  if (Math.abs(d) < 1) return "";
  return `${d > 0 ? "+" : MINUS}${formatDuration(Math.abs(d))}`;
}

export function seekBar({ className = "", label = tr("Pozycja utworu"), onSeek, current = () => 0 }) {
  const fill = h("i", { class: "seek-fill" });
  const ghost = h("i", { class: "seek-ghost" });
  const thumb = h("i", { class: "seek-thumb" });
  const el = h("div", { class: `seek ${className}`, role: "slider", tabindex: "0", "aria-label": label }, h("div", { class: "seek-track" }, ghost, fill), h("span", { class: "seek-rail", "aria-hidden": "true" }, thumb));
  let duration = 0;
  let dragging = false;
  let dragPos = 0;
  let enabled = true;
  let onDrag = null;

  const render = (pos) => {
    const p = duration ? clamp(pos / duration, 0, 1) : 0;
    el.style.setProperty("--p", p.toFixed(4));
    el.setAttribute("aria-valuemin", "0");
    el.setAttribute("aria-valuemax", String(Math.round(duration)));
    el.setAttribute("aria-valuenow", String(Math.round(pos)));
    el.setAttribute("aria-valuetext", tr`${formatDuration(pos)} z ${formatDuration(duration)}`);
  };
  const ratio = (e) => {
    const r = el.getBoundingClientRect();
    return clamp((e.clientX - r.left) / (r.width || 1), 0, 1);
  };
  const tipFor = (pos, e) => ({ text: formatDuration(pos), sub: delta(pos, current()), x: e.clientX, y: e.clientY });

  hoverScrub(
    el,
    (e) => {
      if (!enabled || !duration) return null;
      const r = ratio(e);
      el.style.setProperty("--hp", r.toFixed(4));
      return tipFor(r * duration, e);
    },
    { busy: () => dragging }
  );

  el.addEventListener("pointerdown", (e) => {
    if (!enabled || !duration || e.button !== 0) return;
    e.stopPropagation();
    dragging = true;
    el.classList.add("is-drag");
    el.setPointerCapture(e.pointerId);
    dragPos = ratio(e) * duration;
    render(dragPos);
    onDrag?.(dragPos);
    showScrubTip(el, tipFor(dragPos, e));
    e.preventDefault();
  });
  el.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    dragPos = ratio(e) * duration;
    el.style.setProperty("--hp", (dragPos / duration).toFixed(4));
    render(dragPos);
    onDrag?.(dragPos);
    showScrubTip(el, tipFor(dragPos, e));
  });
  const end = (e) => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove("is-drag");
    const inside = e?.type === "pointerup" && e.pointerType === "mouse" && el.matches(":hover");
    if (!inside) {
      el.classList.remove("is-hover");
      hideScrubTip(el, e?.pointerType === "mouse" ? 0 : 450);
    }
    haptic(8);
    onSeek(Math.round(dragPos));
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("click", (e) => e.stopPropagation());
  el.addEventListener("keydown", (e) => {
    if (!enabled || !duration) return;
    const d = { ArrowRight: 5, ArrowLeft: -5, PageUp: 30, PageDown: -30 }[e.key];
    let to = null;
    if (d !== undefined) to = current() + d;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = duration - 1;
    if (to === null) return;
    e.preventDefault();
    e.stopPropagation();
    onSeek(Math.round(clamp(to, 0, duration)));
  });

  return {
    el,
    get dragging() {
      return dragging;
    },
    set onDrag(fn) {
      onDrag = fn;
    },
    update(pos, dur, canSeek) {
      duration = dur || 0;
      const can = Boolean(canSeek);
      if (can !== enabled) {
        enabled = can;
        el.classList.toggle("is-locked", !enabled);
        el.tabIndex = enabled ? 0 : -1;
        el.setAttribute("aria-disabled", String(!enabled));
        if (!enabled) hideScrubTip(el);
      }
      if (!dragging) render(pos);
    },
  };
}
