import { h, reduceMotion, richMotion } from "../utils.js";

export function ripple(el, e) {
  if (!richMotion() || !el) return;
  const r = el.getBoundingClientRect();
  const x = (e?.clientX ?? r.left + r.width / 2) - r.left;
  const y = (e?.clientY ?? r.top + r.height / 2) - r.top;
  const size = Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y)) * 2;
  const dot = h("span", { class: "fx-ripple", style: { width: `${size}px`, height: `${size}px`, left: `${x - size / 2}px`, top: `${y - size / 2}px` } });
  el.append(dot);
  dot
    .animate([{ transform: "scale(0.1)", opacity: 0.55 }, { transform: "scale(1)", opacity: 0 }], { duration: 560, easing: "cubic-bezier(0.23, 1, 0.32, 1)" })
    .finished.then(() => dot.remove(), () => dot.remove());
}

export function sparks(el, { count = 10, spread = 46 } = {}) {
  if (!richMotion() || !el) return;
  const r = el.getBoundingClientRect();
  const cx = r.width / 2;
  const cy = r.height / 2;
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count + Math.random() * 0.5;
    const dist = spread * (0.6 + Math.random() * 0.6);
    const s = h("span", { class: "fx-spark", style: { left: `${cx - 3}px`, top: `${cy - 3}px` } });
    el.append(s);
    s.animate(
      [
        { transform: "translate(0, 0) scale(1)", opacity: 1 },
        { transform: `translate(${Math.cos(a) * dist}px, ${Math.sin(a) * dist}px) scale(0.2)`, opacity: 0 },
      ],
      { duration: 520 + Math.random() * 200, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }
    ).finished.then(() => s.remove(), () => s.remove());
  }
}

export function confetti({ count = 90, colors = ["#22d3ee", "#a78bfa", "#f472b6", "#fbbf24", "#34d399", "#60a5fa"] } = {}) {
  if (!richMotion()) return;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const host = document.querySelector("dialog[open]:last-of-type") || document.body;
  for (let i = 0; i < count; i++) {
    const fromLeft = i % 2 === 0;
    const x0 = fromLeft ? vw * 0.15 : vw * 0.85;
    const y0 = vh + 10;
    const angle = (fromLeft ? -60 : -120) + (Math.random() - 0.5) * 50;
    const power = vh * (0.55 + Math.random() * 0.45);
    const rad = (angle * Math.PI) / 180;
    const x1 = x0 + Math.cos(rad) * power;
    const y1 = y0 + Math.sin(rad) * power;
    const y2 = y1 + vh * (0.35 + Math.random() * 0.4);
    const x2 = x1 + (Math.random() - 0.5) * 160;
    const rot = Math.random() * 720 - 360;
    const c = h("span", { class: "fx-confetti", style: { background: colors[i % colors.length], width: `${6 + Math.random() * 6}px`, height: `${8 + Math.random() * 8}px` } });
    host.append(c);
    const dur = 1600 + Math.random() * 900;
    c.animate(
      [
        { transform: `translate(${x0}px, ${y0}px) rotate(0deg)`, opacity: 1 },
        { transform: `translate(${x1}px, ${y1}px) rotate(${rot / 2}deg)`, opacity: 1, offset: 0.4, easing: "cubic-bezier(0.33, 1, 0.68, 1)" },
        { transform: `translate(${x2}px, ${y2}px) rotate(${rot}deg)`, opacity: 0 },
      ],
      { duration: dur, delay: Math.random() * 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "backwards" }
    ).finished.then(() => c.remove(), () => c.remove());
  }
}

export function shake(el) {
  if (!el) return;
  if (reduceMotion()) return;
  el.animate(
    [{ transform: "translateX(0)" }, { transform: "translateX(-7px)" }, { transform: "translateX(6px)" }, { transform: "translateX(-4px)" }, { transform: "translateX(2px)" }, { transform: "translateX(0)" }],
    { duration: 380, easing: "ease-out" }
  );
}
