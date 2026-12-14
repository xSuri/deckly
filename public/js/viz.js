import { h, reduceMotion } from "./utils.js";
import { on, isGuest } from "./state.js";
import { wsSend } from "./api.js";

const BANDS = 48;
const DEFAULT_C = [91, 108, 255];
let available = false;
const listeners = new Set();

on("ws:hello", (msg) => {
  available = msg.viz === true;
  listeners.forEach((l) => l.hello());
});
on("ws:viz", (msg) => listeners.forEach((l) => l.data(msg)));

export function createViz(host) {
  const canvas = h("canvas", { class: "pl-viz", "aria-hidden": "true" });
  const ctx = canvas.getContext("2d");
  const target = new Float32Array(BANDS);
  const cur = new Float32Array(BANDS);
  const cap = new Float32Array(BANDS);
  const capHold = new Float32Array(BANDS);
  let w = 0;
  let hgt = 0;
  let dpr = 1;
  let raf = 0;
  let last = 0;
  let lastData = 0;
  let subscribed = false;
  let alive = true;
  let color = DEFAULT_C.slice();
  let colorTo = DEFAULT_C.slice();
  let colorRead = 0;
  let grad = null;
  let gradKey = "";

  const wanted = () => alive && available && !isGuest() && !reduceMotion() && document.visibilityState === "visible";

  function subscribe() {
    const want = wanted();
    if (want === subscribed) return;
    subscribed = want;
    wsSend({ type: "viz", on: want });
    if (!want) {
      target.fill(0);
      kick();
    }
  }

  const listener = {
    hello() {
      subscribed = false;
      subscribe();
    },
    data(msg) {
      if (!subscribed) return;
      if (msg.z) target.fill(0);
      else if (typeof msg.b === "string" && msg.b.length === BANDS * 2) {
        for (let i = 0; i < BANDS; i++) target[i] = parseInt(msg.b.substr(i * 2, 2), 16) / 255;
        lastData = performance.now();
        canvas.classList.add("is-on");
      }
      kick();
    },
  };
  listeners.add(listener);

  const onVis = () => subscribe();
  document.addEventListener("visibilitychange", onVis);

  const ro = new ResizeObserver(() => {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = Math.round(r.width);
    hgt = Math.round(r.height);
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(hgt * dpr));
    gradKey = "";
    kick();
  });
  ro.observe(canvas);

  function readColor(now) {
    if (now - colorRead < 600) return;
    colorRead = now;
    const m = getComputedStyle(host).getPropertyValue("--pl-c").match(/(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
    colorTo = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : DEFAULT_C;
  }

  function kick() {
    if (!raf && alive) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }

  function frame(now) {
    raf = 0;
    if (!alive) return;
    const dt = last ? Math.min(64, now - last) : 16.7;
    last = now;
    if (now - lastData > 700) target.fill(0);
    readColor(now);
    let moving = false;
    for (let k = 0; k < 3; k++) {
      const d = colorTo[k] - color[k];
      if (Math.abs(d) > 0.5) {
        color[k] += d * (1 - Math.pow(0.9, dt / 16.7));
        moving = true;
        gradKey = "";
      }
    }
    const up = 1 - Math.pow(0.45, dt / 16.7);
    const down = 1 - Math.pow(0.84, dt / 16.7);
    for (let i = 0; i < BANDS; i++) {
      const t = target[i];
      cur[i] += (t - cur[i]) * (t > cur[i] ? up : down);
      if (cur[i] < 0.002) cur[i] = 0;
      if (cur[i] >= cap[i]) {
        cap[i] = cur[i];
        capHold[i] = 0;
      } else {
        capHold[i] += dt;
        if (capHold[i] > 260) cap[i] = Math.max(cur[i], cap[i] - (0.00035 * (capHold[i] - 260) * dt) / 16.7);
      }
      if (cur[i] > 0 || cap[i] > 0.004) moving = true;
      else cap[i] = 0;
    }
    draw();
    if (moving || now - lastData < 700) raf = requestAnimationFrame(frame);
    else canvas.classList.remove("is-on");
  }

  function draw() {
    if (!w || !hgt) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    const [r, g, b] = color.map(Math.round);
    let bass = 0;
    for (let i = 0; i < 6; i++) bass += cur[i];
    bass /= 6;
    if (bass > 0.01) {
      const glow = ctx.createRadialGradient(w / 2, hgt, 0, w / 2, hgt, Math.max(w * 0.42, hgt));
      glow.addColorStop(0, `rgba(${r},${g},${b},${0.32 * bass})`);
      glow.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, hgt);
    }
    const step = w < 720 ? 2 : 1;
    const per = Math.ceil(BANDS / step);
    const pitch = w / 2 / per;
    const bw = Math.max(2, pitch * 0.62);
    const rad = Math.min(bw / 2, 6);
    const maxH = hgt * 0.94;
    const key = `${r},${g},${b},${hgt}`;
    if (key !== gradKey) {
      gradKey = key;
      grad = ctx.createLinearGradient(0, hgt, 0, hgt - maxH);
      grad.addColorStop(0, `rgba(${r},${g},${b},0.95)`);
      grad.addColorStop(0.55, `rgba(${Math.round(r + (255 - r) * 0.35)},${Math.round(g + (255 - g) * 0.35)},${Math.round(b + (255 - b) * 0.35)},0.85)`);
      grad.addColorStop(1, `rgba(255,255,255,0.75)`);
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    const caps = [];
    for (let j = 0; j < per; j++) {
      let v = cur[j * step];
      if (step > 1) v = Math.max(v, cur[j * step + 1] || 0);
      let c = cap[j * step];
      if (step > 1) c = Math.max(c, cap[j * step + 1] || 0);
      const bh = v * maxH;
      const off = j * pitch + (pitch - bw) / 2;
      for (const x of [w / 2 + off, w / 2 - off - bw]) {
        if (bh >= 1) {
          if (ctx.roundRect) ctx.roundRect(x, hgt - bh, bw, bh, [rad, rad, 0, 0]);
          else ctx.rect(x, hgt - bh, bw, bh);
        }
        if (c > 0.02) caps.push(x, hgt - c * maxH - 5);
      }
    }
    ctx.fill();
    if (caps.length) {
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.beginPath();
      for (let k = 0; k < caps.length; k += 2) {
        if (ctx.roundRect) ctx.roundRect(caps[k], caps[k + 1], bw, 2.5, 1.25);
        else ctx.rect(caps[k], caps[k + 1], bw, 2.5);
      }
      ctx.fill();
    }
  }

  subscribe();

  return {
    el: canvas,
    destroy() {
      alive = false;
      if (subscribed) wsSend({ type: "viz", on: false });
      subscribed = false;
      listeners.delete(listener);
      document.removeEventListener("visibilitychange", onVis);
      ro.disconnect();
      cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}
