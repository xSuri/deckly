import { h, icon, haptic, clamp, animate, EASE, reduceMotion } from "./utils.js";
import { state, setPref } from "./state.js";
import { wsSend } from "./api.js";
import { toast } from "./ui/toast.js";
import { openDialog } from "./ui/dialog.js";
import { createSlider } from "./ui/controls.js";
import { byOs, onMac } from "./platform.js";
import { tr } from "./i18n.js";

const TAP_MS = 220;
const TAP_MOVE = 9;
const DRAG_HOLD = 480;

const send = (msg) => wsSend({ type: "input", ...msg });

const QUICK_KEYS = [
  ["Esc", ["ESC"]],
  ["Tab", ["TAB"]],
  ["⌫", ["BACKSPACE"], "Backspace"],
  ["Enter", ["ENTER"]],
  ["←", ["LEFT"], tr("Strzałka w lewo")],
  ["↑", ["UP"], tr("Strzałka w górę")],
  ["↓", ["DOWN"], tr("Strzałka w dół")],
  ["→", ["RIGHT"], tr("Strzałka w prawo")],
  ...byOs({
    macos: [
      ["Spotlight", ["WIN", "SPACE"]],
      ["Cmd+Tab", ["WIN", "TAB"]],
    ],
    windows: [
      ["Win", ["WIN"], tr("Menu Start")],
      ["Alt+Tab", ["ALT", "TAB"]],
    ],
    other: [
      ["Super", ["WIN"], tr("Przegląd okien")],
      ["Alt+Tab", ["ALT", "TAB"]],
    ],
  }),
  ...[["C", tr("Kopiuj")], ["V", tr("Wklej")], ["Z", tr("Cofnij")]].map(([k, name]) => [`${onMac ? "Cmd" : "Ctrl"}+${k}`, [onMac ? "WIN" : "CTRL", k], name]),
  [tr("Spacja"), ["SPACE"]],
];

export function openTouchpad({ instant = false } = {}) {
  if (!send({ k: "warm" })) {
    toast(tr("Brak połączenia z komputerem"), { type: "err", detail: tr("Touchpad potrzebuje połączenia z komputerem. Poczekaj chwilę, aż panel się połączy.") });
    return null;
  }

  const hint = h("div", { class: "tp-hint" }, h("span", {}, icon("hand"), tr("Przesuń palcem, aby ruszać kursorem")), h("small", { text: tr("Dotknij = klik · 2 palce = przewijanie · dotknij 2 palcami = prawy · przytrzymaj = przeciągnij") }));
  const dot = h("span", { class: "tp-dot", "aria-hidden": "true" });
  const pad = h("div", { class: "tp-pad", role: "application", "aria-label": tr("Touchpad, steruj kursorem komputera") }, hint, dot);

  const mouseBtn = (b, label) => {
    const el = h("button", { class: "tp-mbtn", type: "button", "aria-label": tr`${label} przycisk myszy` }, label);
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add("is-down");
      haptic(8);
      send({ k: "down", b });
    });
    const up = () => {
      if (!el.classList.contains("is-down")) return;
      el.classList.remove("is-down");
      send({ k: "up", b });
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("click", (e) => e.preventDefault());
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        send({ k: "click", b, n: 1 });
      }
    });
    return el;
  };
  const buttons = h("div", { class: "tp-mbtns" }, mouseBtn(0, tr("Lewy")), mouseBtn(2, tr("Środek")), mouseBtn(1, tr("Prawy")));

  const text = h("input", { class: "input tp-text", type: "text", placeholder: tr("Wpisz tekst i wyślij…"), autocomplete: "off", autocapitalize: "sentences", enterkeyhint: "send", maxlength: "500" });
  const sendText = () => {
    const v = text.value;
    if (!v) {
      send({ k: "key", combo: ["ENTER"] });
      haptic(6);
      return;
    }
    if (send({ k: "text", text: v })) {
      haptic([6, 20, 6]);
      text.value = "";
    }
  };
  text.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      sendText();
    }
  });
  const sendBtn = h("button", { class: "btn btn-primary tp-send", type: "button", "aria-label": tr("Wyślij tekst (pusty = Enter)"), onClick: sendText }, icon("send"));
  const keys = h(
    "div",
    { class: "tp-keys" },
    QUICK_KEYS.map(([label, combo, aria]) =>
      h("button", { class: "key tp-key", type: "button", "aria-label": aria || label, onClick: () => { haptic(6); send({ k: "key", combo }); } }, label)
    )
  );

  const speedVal = h("span", { class: "slider-val", text: `${state.prefs.padSpeed.toFixed(1)}×` });
  const speed = createSlider({
    min: 6,
    max: 40,
    value: Math.round(state.prefs.padSpeed * 10),
    label: tr("Czułość touchpada"),
    format: (v) => `${(v / 10).toFixed(1)}×`,
    onInput: (v) => (speedVal.textContent = `${(v / 10).toFixed(1)}×`),
    onChange: (v) => setPref("padSpeed", v / 10),
  });
  const speedRow = h("div", { class: "slider-row tp-speed" }, icon("mouse-pointer-2"), speed.el, speedVal);

  const pts = new Map();
  let mode = "idle";
  let acc = { x: 0, y: 0, sx: 0, sy: 0 };
  let raf = 0;
  let downT = 0;
  let maxPts = 0;
  let moved = false;
  let dragT = 0;
  let lastMoveT = 0;
  const vel = { x: 0, y: 0, t: 0 };
  let flingRaf = 0;
  let caught = false;
  const stopFling = () => {
    if (!flingRaf) return false;
    cancelAnimationFrame(flingRaf);
    flingRaf = 0;
    return true;
  };
  const fling = () => {
    if (reduceMotion() || performance.now() - vel.t > 80) return;
    let vy = vel.y * 16.7;
    let vx = vel.x * 16.7;
    if (Math.abs(vy) + Math.abs(vx) < 4) return;
    let last = performance.now();
    const step = (now) => {
      const f = Math.min(3, (now - last) / 16.7);
      last = now;
      acc.sy += vy * f;
      acc.sx += vx * f;
      const decay = Math.pow(0.93, f);
      vy *= decay;
      vx *= decay;
      flush();
      flingRaf = Math.abs(vy) + Math.abs(vx) > 0.8 ? requestAnimationFrame(step) : 0;
    };
    flingRaf = requestAnimationFrame(step);
  };

  const flush = () => {
    raf = 0;
    const mx = Math.trunc(acc.x);
    const my = Math.trunc(acc.y);
    if (mx || my) {
      send({ k: "move", dx: mx, dy: my });
      acc.x -= mx;
      acc.y -= my;
    }
    const wy = Math.trunc(acc.sy);
    const wx = Math.trunc(acc.sx);
    if (wy || wx) {
      send({ k: "scroll", dy: wy, dx: wx });
      acc.sy -= wy;
      acc.sx -= wx;
    }
  };
  const queue = () => raf || (raf = requestAnimationFrame(flush));

  const showDot = (x, y, on = true) => {
    const r = pad.getBoundingClientRect();
    dot.style.transform = `translate(${x - r.left}px, ${y - r.top}px)`;
    dot.classList.toggle("is-on", on);
  };

  pad.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    pad.setPointerCapture(e.pointerId);
    if (pts.size === 0) caught = stopFling();
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    maxPts = Math.max(maxPts, pts.size);
    pad.classList.add("is-touch");
    hint.classList.add("is-hidden");
    if (pts.size === 1) {
      downT = performance.now();
      moved = false;
      maxPts = 1;
      mode = "move";
      showDot(e.clientX, e.clientY);
      clearTimeout(dragT);
      dragT = setTimeout(() => {
        if (moved || pts.size !== 1) return;
        mode = "drag";
        pad.classList.add("is-drag");
        haptic(20);
        send({ k: "down", b: 0 });
      }, DRAG_HOLD);
    } else if (pts.size === 2) {
      clearTimeout(dragT);
      if (mode !== "drag") mode = "scroll";
    }
  });

  pad.addEventListener("pointermove", (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (!moved && Math.hypot(p.x - p.sx, p.y - p.sy) > TAP_MOVE) {
      moved = true;
      clearTimeout(dragT);
    }
    if (mode === "scroll") {
      const sy = (dy / pts.size) * 3.2;
      const sx = -(dx / pts.size) * 3.2;
      acc.sy += sy;
      acc.sx += sx;
      const now = performance.now();
      const dt = Math.max(1, now - (vel.t || now - 16));
      vel.y = vel.y * 0.5 + (sy / dt) * 0.5;
      vel.x = vel.x * 0.5 + (sx / dt) * 0.5;
      vel.t = now;
      queue();
      return;
    }
    if (mode !== "move" && mode !== "drag") return;
    if (pts.size > 1) return;
    showDot(e.clientX, e.clientY);
    const now = performance.now();
    const dt = Math.max(1, now - (lastMoveT || now - 16));
    lastMoveT = now;
    const v = Math.hypot(dx, dy) / dt;
    const k = state.prefs.padSpeed * (1 + clamp((v - 0.25) * 1.6, 0, 2.4));
    acc.x += dx * k;
    acc.y += dy * k;
    queue();
  });

  const end = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size) return;
    clearTimeout(dragT);
    const quick = performance.now() - downT < TAP_MS + (maxPts > 1 ? 80 : 0);
    if (mode === "drag") {
      send({ k: "up", b: 0 });
      pad.classList.remove("is-drag");
    } else if (quick && !moved && !caught && e.type !== "pointercancel") {
      const b = maxPts >= 2 ? 1 : 0;
      send({ k: "click", b, n: 1 });
      haptic(b ? [6, 30, 6] : 6);
      animate(dot, [{ transform: `${dot.style.transform} scale(1)` }, { transform: `${dot.style.transform} scale(1.8)`, opacity: 0 }], { duration: 300, easing: EASE.out });
    }
    flush();
    if (mode === "scroll" && e.type !== "pointercancel") fling();
    vel.x = vel.y = vel.t = 0;
    caught = false;
    mode = "idle";
    lastMoveT = 0;
    maxPts = 0;
    pad.classList.remove("is-touch");
    dot.classList.remove("is-on");
  };
  pad.addEventListener("pointerup", end);
  pad.addEventListener("pointercancel", end);
  pad.addEventListener("contextmenu", (e) => e.preventDefault());
  pad.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      acc.sy -= e.deltaY;
      acc.sx += e.deltaX;
      queue();
    },
    { passive: false }
  );

  const body = h(
    "div",
    { class: "tp" },
    pad,
    buttons,
    h("div", { class: "tp-kb" }, h("div", { class: "tp-row" }, text, sendBtn), keys),
    speedRow
  );
  return openDialog({
    instant,
    title: "Touchpad",
    subtitle: tr("Kursor i klawiatura komputera"),
    icon: "mouse-pointer-2",
    size: "lg",
    className: "dlg-touchpad",
    body,
    onClose: () => {
      cancelAnimationFrame(raf);
      stopFling();
      clearTimeout(dragT);
      if (mode === "drag") send({ k: "up", b: 0 });
    },
  });
}
