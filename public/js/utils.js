import { ICONS } from "./icons.js";
import { tr, lang, locale, plural } from "./i18n.js";

export const $ = (sel, root = document) => root.querySelector(sel);

export function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, val] of Object.entries(props || {})) {
    if (val === undefined || val === null || val === false) continue;
    if (key === "class" || key === "className") el.className = val;
    else if (key === "text") el.textContent = val;
    else if (key === "style" && typeof val === "object") {
      for (const [k, v] of Object.entries(val)) {
        if (k.startsWith("--")) el.style.setProperty(k, v);
        else el.style[k] = v;
      }
    } else if (key === "dataset") Object.assign(el.dataset, val);
    else if (key.startsWith("on") && typeof val === "function") el.addEventListener(key.slice(2).toLowerCase(), val);
    else if (key === "hidden" || key === "disabled" || key === "checked" || key === "autofocus") el[key] = Boolean(val);
    else if (key === "value") el.value = val;
    else if (val === true) el.setAttribute(key, "");
    else el.setAttribute(key, String(val));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    if (!(child instanceof Node) && child && typeof child === "object" && child.el instanceof Node) {
      el.append(child.el);
      continue;
    }
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

const iconTpl = document.createElement("template");

export const KEEP_PARTS = new Set(["camera", "clock", "globe", "laptop", "lock", "lock-open", "mic", "monitor", "monitor-cog", "pause", "power", "power-off", "skip-back", "skip-forward", "speaker", "square-terminal", "sun", "terminal", "timer", "trash", "trash-2", "tv", "volume", "volume-1", "volume-2", "wifi"]);
const SHAPE_ATTRS = new Set(["d", "cx", "cy", "r", "rx", "ry", "x", "y", "width", "height", "points", "x1", "y1", "x2", "y2"]);
const mergedIcons = new Map();

function shapePath(tag, a) {
  const n = (k) => Number(a[k] || 0);
  if (tag === "path") return /^\s*m/.test(a.d) ? `M0 0${a.d}` : a.d;
  if (tag === "line") return `M${n("x1")} ${n("y1")}L${n("x2")} ${n("y2")}`;
  if (tag === "polyline" || tag === "polygon") return `M${a.points}${tag === "polygon" ? "z" : ""}`;
  if (tag === "circle" || tag === "ellipse") {
    const rx = tag === "circle" ? n("r") : n("rx");
    const ry = tag === "circle" ? rx : n("ry");
    return `M${n("cx") - rx} ${n("cy")}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`;
  }
  if (tag === "rect") {
    const [x, y, w, h] = [n("x"), n("y"), n("width"), n("height")];
    let rx = a.rx != null ? n("rx") : n("ry");
    let ry = a.ry != null ? n("ry") : rx;
    rx = Math.min(rx, w / 2);
    ry = Math.min(ry, h / 2);
    if (!rx || !ry) return `M${x} ${y}h${w}v${h}h${-w}z`;
    return `M${x + rx} ${y}h${w - 2 * rx}a${rx} ${ry} 0 0 1 ${rx} ${ry}v${h - 2 * ry}a${rx} ${ry} 0 0 1 ${-rx} ${ry}h${-(w - 2 * rx)}a${rx} ${ry} 0 0 1 ${-rx} ${-ry}v${-(h - 2 * ry)}a${rx} ${ry} 0 0 1 ${rx} ${-ry}z`;
  }
  return null;
}

function iconBody(name) {
  const body = ICONS[name];
  if (!body) return ICONS["circle-help"];
  if (KEEP_PARTS.has(name)) return body;
  let out = mergedIcons.get(name);
  if (out) return out;
  const parts = [];
  for (const [, tag, attrs] of body.matchAll(/<([a-z]+)\b([^>]*)\/?>/g)) {
    const a = Object.fromEntries([...attrs.matchAll(/([a-z0-9-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    const d = Object.keys(a).every((k) => SHAPE_ATTRS.has(k)) ? shapePath(tag, a) : null;
    if (!d) {
      parts.length = 0;
      break;
    }
    parts.push(d);
  }
  out = parts.length > 1 ? `<path d="${parts.join("")}"/>` : body;
  mergedIcons.set(name, out);
  return out;
}

export function icon(name, cls = "") {
  const body = iconBody(name);
  iconTpl.innerHTML = `<svg class="i ${esc(cls)}" data-i="${esc(name)}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
  return iconTpl.content.firstElementChild;
}
export function swapIcon(el, name) {
  if (!el || el.dataset.icon === name) return;
  const first = !el.dataset.icon;
  el.dataset.icon = name;
  const svg = icon(name);
  el.replaceChildren(svg);
  if (first || reduceMotion() || !el.isConnected) return;
  svg.animate([{ transform: "scale(0.3) rotate(-90deg)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 340, easing: EASE.spring });
}
export const hasIcon = (name) => Boolean(ICONS[name]);
export const ICON_NAMES = Object.keys(ICONS);

export const EASE = {
  out: "cubic-bezier(0.23, 1, 0.32, 1)",
  inOut: "cubic-bezier(0.77, 0, 0.175, 1)",
  drawer: "cubic-bezier(0.32, 0.72, 0, 1)",
  spring: CSS.supports("transition-timing-function", "linear(0, 1)")
    ? "linear(0, 0.006, 0.025 2.8%, 0.101 6.1%, 0.539 18.9%, 0.721 25.3%, 0.849 31.5%, 0.937 38.1%, 0.968 41.8%, 0.991 45.7%, 1.006 50.1%, 1.015 55%, 1.017 63.9%, 1.001 85.4%, 1)"
    : "cubic-bezier(0.34, 1.56, 0.64, 1)",
};

const mqReduce = matchMedia("(prefers-reduced-motion: reduce)");
export const reduceMotion = () => mqReduce.matches || document.documentElement.dataset.motion === "reduced";

export const richMotion = () => !reduceMotion() && document.documentElement.dataset.motion !== "standard";

export function animate(el, keyframes, opts = {}) {
  if (!el || !el.animate) return { finished: Promise.resolve(), cancel() {} };
  if (reduceMotion()) {
    const fades = keyframes.map((k) => ("opacity" in k ? { opacity: k.opacity } : {}));
    const hasFade = fades.some((k) => "opacity" in k);
    if (!hasFade) return { finished: Promise.resolve(), cancel() {} };
    return el.animate(fades, { ...opts, duration: Math.min(opts.duration || 150, 150), easing: "linear", delay: 0 });
  }
  return el.animate(keyframes, { easing: EASE.out, ...opts });
}

export function stretchMove(ind, { vertical = false, travel = 0, size = 40, max = 0.24, duration = 460 } = {}) {
  if (!ind?.animate || travel <= 4 || reduceMotion()) return;
  const k = Math.min(max, travel / (size * 5));
  const s = vertical ? `${1 - k * 0.3} ${1 + k}` : `${1 + k} ${1 - k * 0.3}`;
  ind.animate(
    [
      { scale: "1 1", easing: "cubic-bezier(0.25, 0.7, 0.4, 1)" },
      { scale: s, offset: 0.13, easing: "cubic-bezier(0.4, 0, 0.2, 1)" },
      { scale: "1 1", offset: 0.5 },
      { scale: "1 1" },
    ],
    { duration, easing: "linear" }
  );
}

export function setText(el, text) {
  const t = String(text);
  if (el.textContent !== t) el.textContent = t;
}

export function syncChildren(parent, nodes) {
  let cur = parent.firstChild;
  for (const n of nodes) {
    if (n === cur) {
      cur = cur.nextSibling;
      continue;
    }
    parent.insertBefore(n, cur);
  }
  while (cur) {
    const next = cur.nextSibling;
    cur.remove();
    cur = next;
  }
}

export function flip(elements, mutate, { duration = 320, easing = EASE.out } = {}) {
  const first = new Map();
  for (const el of elements) if (el.isConnected) first.set(el, el.getBoundingClientRect());
  mutate();
  if (reduceMotion()) return;
  for (const [el, r] of first) {
    if (!el.isConnected) continue;
    const last = el.getBoundingClientRect();
    const dx = r.left - last.left;
    const dy = r.top - last.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }], { duration, easing });
  }
}

let prefsRef = { haptics: true, sounds: false };
export function bindFeedbackPrefs(prefs) {
  prefsRef = prefs;
}

export function haptic(pattern = 12) {
  if (prefsRef.haptics && navigator.vibrate) {
    try {
      navigator.vibrate(pattern);
    } catch {
    }
  }
}

let audioCtx = null;
function tone(freq, dur, { type = "sine", gain = 0.05, delay = 0, slide } = {}) {
  if (!prefsRef.sounds) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const t = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  } catch {
  }
}
export const sound = {
  tap: () => tone(880, 0.05, { type: "triangle", gain: 0.035, slide: 620 }),
  ok: () => {
    tone(660, 0.09, { gain: 0.045 });
    tone(990, 0.14, { gain: 0.04, delay: 0.07 });
  },
  err: () => tone(190, 0.22, { type: "sawtooth", gain: 0.03, slide: 120 }),
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function debounce(fn, ms) {
  let t;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  wrapped.flush = (...args) => {
    clearTimeout(t);
    fn(...args);
  };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

export function throttle(fn, ms) {
  let last = 0;
  let timer = null;
  let lastArgs;
  return (...args) => {
    lastArgs = args;
    const now = Date.now();
    const wait = ms - (now - last);
    if (wait <= 0) {
      last = now;
      fn(...args);
    } else if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        last = Date.now();
        fn(...lastArgs);
      }, wait);
    }
  };
}

export const uid = (p = "x") => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const pad2 = (n) => String(n).padStart(2, "0");

export function fold(str) {
  return String(str ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ł/g, "l");
}

export function fuzzy(query, text) {
  const q = fold(query).trim();
  const t = fold(text);
  if (!q) return 1;
  const idx = t.indexOf(q);
  if (idx > -1) return 100 - idx + (idx === 0 ? 50 : 0);
  let ti = 0;
  let score = 0;
  for (const ch of q) {
    if (ch === " ") continue;
    const found = t.indexOf(ch, ti);
    if (found < 0) return 0;
    score += found === ti ? 3 : 1;
    ti = found + 1;
  }
  return score;
}

export { plural };

const rtf = new Intl.RelativeTimeFormat(lang(), { numeric: "auto" });
export function timeAgo(ms) {
  const diff = Date.now() - ms;
  if (diff < 45000) return tr("przed chwilą");
  if (diff < 3600000) return rtf.format(-Math.round(diff / 60000), "minute");
  if (diff < 86400000) return rtf.format(-Math.round(diff / 3600000), "hour");
  return new Date(ms).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function timeUntil(ms) {
  const diff = ms - Date.now();
  if (diff <= 0) return tr("teraz");
  const min = Math.round(diff / 60000);
  if (min < 1) return tr("za chwilę");
  if (min < 60) return tr`za ${min} min`;
  const hrs = Math.floor(min / 60);
  const rest = min % 60;
  if (hrs < 24) return rest ? tr`za ${hrs} h ${rest} min` : tr`za ${hrs} h`;
  const days = Math.round(hrs / 24);
  return days === 1 ? tr("za 1 dzień") : tr`za ${days} dni`;
}

const names = (options, count, at) => {
  const fmt = new Intl.DateTimeFormat(locale(), options);
  return Array.from({ length: count }, (_, i) => fmt.format(at(i)));
};
export const MONTHS = names({ month: "long" }, 12, (i) => new Date(2024, i, 1));
export const WEEKDAYS_SHORT = [tr("Pn"), tr("Wt"), tr("Śr"), tr("Cz"), tr("Pt"), tr("So"), tr("Nd")];
export const WEEKDAYS = names({ weekday: "long" }, 7, (i) => new Date(2024, 0, i + 1));

export const toYMD = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export function parseYMD(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
export function safely(make, fallback) {
  try {
    return make();
  } catch (err) {
    console.error(err);
    return fallback;
  }
}

export const isoDay = (d) => (d.getDay() === 0 ? 7 : d.getDay());

export const dayText = (d, { weekday = false, year = false } = {}) =>
  d.toLocaleDateString(locale(), { day: "numeric", month: "long", ...(weekday && { weekday: "long" }), ...(year && { year: "numeric" }) });
export const formatDateLong = (d) => dayText(d, { weekday: true });

export function formatDuration(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  const hrs = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return hrs ? `${hrs}:${pad2(m)}:${pad2(s % 60)}` : `${m}:${pad2(s % 60)}`;
}

export const capFirst = (s) => (s ? s[0].toLocaleUpperCase(lang()) + s.slice(1) : s);

export function formatUptime(sec) {
  const d = Math.floor(sec / 86400);
  const hrs = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} d ${hrs} h`;
  if (hrs) return tr`${hrs} h ${m} min`;
  return tr`${m} min`;
}

export const isNarrow = () => matchMedia("(max-width: 639px)").matches;
export const finePointer = () => matchMedia("(hover: hover) and (pointer: fine)").matches;

export function isTyping(e) {
  const t = e.target;
  return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

export function keepScreenOn() {
  let lock = null;
  let asking = false;
  let done = false;
  const take = async () => {
    if (done || lock || asking || !("wakeLock" in navigator) || document.visibilityState !== "visible") return;
    asking = true;
    try {
      const l = await navigator.wakeLock.request("screen");
      if (done) {
        l.release().catch(() => {});
        return;
      }
      lock = l;
      l.addEventListener("release", () => {
        if (lock === l) lock = null;
      });
    } catch {
    } finally {
      asking = false;
    }
  };
  document.addEventListener("visibilitychange", take);
  take();
  return () => {
    done = true;
    document.removeEventListener("visibilitychange", take);
    lock?.release().catch(() => {});
    lock = null;
  };
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h("textarea", { style: { position: "fixed", opacity: "0", fontSize: "16px" }, inputmode: "none" });
    ta.value = text;
    const prev = document.activeElement;
    ([...document.querySelectorAll("dialog[open]")].at(-1) || document.body).append(ta);
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    prev?.focus?.({ preventScroll: true });
    return ok;
  }
}
