import { h, clamp, haptic, pad2 } from "../utils.js";
import { rollText } from "./roll.js";
import { tr } from "../i18n.js";

const NS = "http://www.w3.org/2000/svg";
const R = 84;
const svgEl = (tag, attrs) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

export function timeDial({ value = 10, min = 1, max = 180, label = tr("Czas minutnika"), onChange } = {}) {
  let v = clamp(Math.round(value), min, max);
  const svg = svgEl("svg", { viewBox: "0 0 200 200", class: "dial-svg", "aria-hidden": "true" });
  const ticks = svgEl("g", { class: "dial-ticks" });
  for (let i = 0; i < 60; i++) {
    const major = i % 5 === 0;
    const a = (i / 60) * Math.PI * 2;
    const r1 = major ? 66 : 69;
    const r2 = 72;
    ticks.append(svgEl("line", { x1: 100 + Math.sin(a) * r1, y1: 100 - Math.cos(a) * r1, x2: 100 + Math.sin(a) * r2, y2: 100 - Math.cos(a) * r2, class: major ? "is-major" : "" }));
  }
  const track = svgEl("circle", { cx: 100, cy: 100, r: R, class: "dial-track" });
  const lap = svgEl("circle", { cx: 100, cy: 100, r: R, class: "dial-lap" });
  const arc = svgEl("circle", { cx: 100, cy: 100, r: R, class: "dial-arc", pathLength: 60, transform: "rotate(-90 100 100)" });
  const knob = svgEl("g", { class: "dial-knob" });
  knob.append(svgEl("circle", { cx: 100, cy: 100 - R, r: 13, class: "dial-knob-halo" }), svgEl("circle", { cx: 100, cy: 100 - R, r: 9, class: "dial-knob-dot" }));
  svg.append(ticks, track, lap, arc, knob);

  const big = h("b", { class: "dial-num" });
  const unit = h("span", { class: "dial-unit" });
  const ends = h("span", { class: "dial-end" });
  const el = h(
    "div",
    { class: "dial", role: "slider", tabindex: "0", "aria-label": label, "aria-valuemin": String(min), "aria-valuemax": String(max) },
    svg,
    h("div", { class: "dial-center" }, big, unit, ends)
  );

  function paint() {
    const inLap = v % 60;
    const full = v >= 60;
    arc.style.strokeDasharray = "60";
    arc.style.strokeDashoffset = String(60 - (inLap === 0 && full ? 60 : inLap));
    el.classList.toggle("has-lap", full);
    knob.style.transform = `rotate(${(v / 60) * 360}deg)`;
    if (v < 60) {
      rollText(big, String(v));
      unit.textContent = tr("min");
    } else {
      rollText(big, `${Math.floor(v / 60)}:${pad2(v % 60)}`);
      unit.textContent = tr("godz.");
    }
    el.classList.toggle("is-long", v >= 60);
    const end = new Date(Date.now() + v * 60000);
    ends.textContent = tr`koniec ${pad2(end.getHours())}:${pad2(end.getMinutes())}`;
    el.setAttribute("aria-valuenow", String(v));
    el.setAttribute("aria-valuetext", v < 60 ? tr`${v} min` : tr`${Math.floor(v / 60)} godz. ${v % 60} min`);
  }

  function set(n, { silent = false } = {}) {
    const next = clamp(Math.round(Number(n) || min), min, max);
    if (next === v) return false;
    v = next;
    paint();
    if (!silent) onChange?.(v);
    return true;
  }

  let drag = null;
  const angleMin = (e) => {
    const r = svg.getBoundingClientRect();
    const x = e.clientX - (r.left + r.width / 2);
    const y = e.clientY - (r.top + r.height / 2);
    let a = Math.atan2(x, -y);
    if (a < 0) a += Math.PI * 2;
    return Math.round((a / (Math.PI * 2)) * 60) % 60;
  };
  el.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    const r = svg.getBoundingClientRect();
    const dist = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
    if (dist < r.width * 0.28) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.classList.add("is-drag");
    drag = { lap: Math.floor(v / 60), last: v % 60 };
    move(e);
  });
  function move(e) {
    if (!drag) return;
    const m = angleMin(e);
    if (drag.last > 45 && m < 15) drag.lap++;
    else if (drag.last < 15 && m > 45) drag.lap = Math.max(0, drag.lap - 1);
    drag.last = m;
    const total = drag.lap * 60 + m;
    if (total > max) {
      drag.lap = Math.floor(max / 60);
      drag.last = max % 60;
    }
    if (set(clamp(total, min, max))) haptic(3);
  }
  el.addEventListener("pointermove", move);
  const end = () => {
    if (!drag) return;
    drag = null;
    el.classList.remove("is-drag");
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("keydown", (e) => {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
    if (!d) return;
    e.preventDefault();
    set(v + d);
  });
  el.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      set(v + (e.deltaY < 0 ? 1 : -1));
    },
    { passive: false }
  );
  paint();
  const clock = setInterval(() => el.isConnected ? paint() : clearInterval(clock), 15000);
  return {
    el,
    get value() {
      return v;
    },
    set: (n, opts) => set(n, { silent: true, ...opts }),
  };
}
