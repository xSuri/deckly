import { EASE, animate, haptic, reduceMotion } from "../utils.js";

const SLOP_MOUSE = 6;
const SLOP_TOUCH = 9;

export function settle(el, dropRect) {
  if (!el || !dropRect || reduceMotion()) return;
  const r = el.getBoundingClientRect();
  const dx = dropRect.left - r.left;
  const dy = dropRect.top - r.top;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  animate(el, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 260, easing: EASE.out });
}

function swallowNextClick() {
  const ac = new AbortController();
  addEventListener("click", (e) => (e.stopPropagation(), e.preventDefault(), ac.abort()), { capture: true, signal: ac.signal });
  setTimeout(() => ac.abort(), 400);
}

export function sortable(host, { item, axis = "y", handle = "", holdMs = 380, onMove, onHold, onTap, enabled = () => true }) {
  let press = null;
  let drag = null;
  const pos = (e) => (axis === "y" ? e.clientY : e.clientX);

  const items = () => [...host.querySelectorAll(item)].filter((el) => el.offsetParent !== null);

  function down(e) {
    if (press || drag || (e.pointerType === "mouse" && e.button !== 0) || !enabled()) return;
    const hit = e.target.closest(handle || item);
    if (!hit || !host.contains(hit)) return;
    const el = handle ? hit.closest(item) : hit;
    if (!el) return;
    const touch = e.pointerType !== "mouse";
    press = { el, id: e.pointerId, x: e.clientX, y: e.clientY, start: pos(e), touch, timer: 0, held: false };
    if (handle) {
      e.preventDefault();
      begin();
    } else if (touch) {
      press.timer = setTimeout(() => {
        if (!press) return;
        press.held = true;
        begin();
      }, holdMs);
    }
    addEventListener("pointermove", move, { capture: true, passive: false });
    addEventListener("pointerup", up, true);
    addEventListener("pointercancel", cancel, true);
  }

  function begin() {
    const list = items();
    const from = list.indexOf(press.el);
    if (from < 0) return stop();
    const rects = list.map((el) => el.getBoundingClientRect());
    const r = rects[from];
    const size = axis === "y" ? r.height : r.width;
    const nb = rects[from + 1] || rects[from - 1];
    const gap = nb ? Math.max(0, axis === "y" ? (from + 1 < rects.length ? nb.top - r.bottom : r.top - nb.bottom) : from + 1 < rects.length ? nb.left - r.right : r.left - nb.right) : 0;
    const mid = (b) => (axis === "y" ? b.top + b.height / 2 : b.left + b.width / 2);
    const lo = (axis === "y" ? rects[0].top : rects[0].left) - (axis === "y" ? r.top : r.left);
    const last = rects[rects.length - 1];
    const hi = (axis === "y" ? last.bottom : last.right) - (axis === "y" ? r.bottom : r.right);
    drag = { el: press.el, list, from, to: from, rects, shift: size + gap, mids: rects.map(mid), center: mid(r), lo, hi, moved: false, delta: 0 };
    press.el.classList.add("is-dragging");
    host.classList.add("is-sorting");
    for (const el of list) if (el !== press.el) el.style.transition = reduceMotion() ? "none" : `transform 220ms ${EASE.out}`;
    try {
      press.el.setPointerCapture(press.id);
    } catch {
    }
    if (press.touch) haptic(8);
  }

  function move(e) {
    if (!press || e.pointerId !== press.id) return;
    if (!drag) {
      const d = Math.hypot(e.clientX - press.x, e.clientY - press.y);
      if (press.touch) {
        if (d > SLOP_TOUCH) stop();
        return;
      }
      if (d < SLOP_MOUSE) return;
      begin();
      if (!drag) return;
    }
    e.preventDefault();
    const delta = Math.max(drag.lo, Math.min(drag.hi, pos(e) - press.start));
    if (Math.abs(delta) > 3) drag.moved = true;
    drag.delta = delta;
    drag.el.style.transform = axis === "y" ? `translateY(${delta}px)` : `translateX(${delta}px)`;
    const c = drag.center + delta;
    let to = 0;
    drag.mids.forEach((m, i) => i !== drag.from && m < c && to++);
    if (to !== drag.to) {
      drag.to = to;
      if (press.touch) haptic(4);
      drag.list.forEach((el, i) => {
        if (el === drag.el) return;
        const off = i < drag.from && i >= to ? drag.shift : i > drag.from && i <= to ? -drag.shift : 0;
        el.style.transform = off ? (axis === "y" ? `translateY(${off}px)` : `translateX(${off}px)`) : "";
      });
    }
  }

  function up(e) {
    if (!press || e.pointerId !== press.id) return;
    const d = drag;
    const p = press;
    if (!d) return stop();
    const dropRect = d.el.getBoundingClientRect();
    stop();
    if (d.moved || p.touch || onTap) swallowNextClick();
    if (!d.moved) {
      if (p.held && onHold) onHold(p.el);
      else if (handle) onTap?.(p.el);
      return;
    }
    if (d.to !== d.from) onMove?.(d.from, d.to, dropRect);
    else settle(d.el, dropRect);
  }

  function cancel(e) {
    if (press && e.pointerId === press.id) stop();
  }

  function stop() {
    clearTimeout(press?.timer);
    if (drag) {
      for (const el of drag.list) {
        el.style.transition = "";
        el.style.transform = "";
      }
      drag.el.classList.remove("is-dragging");
      host.classList.remove("is-sorting");
    }
    press = null;
    drag = null;
    removeEventListener("pointermove", move, true);
    removeEventListener("pointerup", up, true);
    removeEventListener("pointercancel", cancel, true);
  }

  const touchMove = (e) => drag && e.cancelable && e.preventDefault();
  host.addEventListener("pointerdown", down);
  host.addEventListener("touchmove", touchMove, { passive: false });
  return {
    get active() {
      return Boolean(press);
    },
    destroy() {
      stop();
      host.removeEventListener("pointerdown", down);
      host.removeEventListener("touchmove", touchMove);
    },
  };
}
