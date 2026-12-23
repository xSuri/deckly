import { bindFeedbackPrefs } from "./utils.js";

const PREFS_KEY = "deckly-prefs";
const DEFAULT_PREFS = {
  theme: "dark",
  accent: "aurora",
  density: "normal",
  labels: true,
  haptics: true,
  sounds: false,
  motion: "full",
  wakeLock: false,
  lastPage: "",
  cols: 0,
  fit: true,
  autoPage: true,
  iconStyle: "neon",
  iconsV: 2,
  playerIdle: matchMedia("(pointer: coarse)").matches ? 120 : 0,
  artColor: true,
  bgImage: true,
  holdConfirm: false,
  restIdle: 0,
  restWork: true,
  padSpeed: 1.6,
  strip: true,
  miniFloat: true,
  glow: "normal",
  sideMini: false,
};

export const SYNC_KEYS = ["theme", "accent", "density", "labels", "cols", "fit", "iconStyle", "bgImage", "artColor", "motion", "haptics", "sounds", "holdConfirm", "wakeLock", "autoPage", "playerIdle", "restIdle", "restWork", "strip", "miniFloat", "glow", "sideMini"];
export const DEFAULTS = DEFAULT_PREFS;
const PROFILE_KEY = "deckly-device-profile";
const DEVICE_RE = /^d[a-z0-9]{10,24}$/;

function deviceId() {
  try {
    let id = localStorage.getItem("deckly-device");
    if (!DEVICE_RE.test(id || "")) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      id = `d${[...bytes].map((b) => (b & 31).toString(32)).join("")}`;
      localStorage.setItem("deckly-device", id);
    }
    return id;
  } catch {
    return "";
  }
}
export let DEVICE_ID = deviceId();

export function adoptDevice(id) {
  if (!DEVICE_ID || !DEVICE_RE.test(id || "") || id === DEVICE_ID) return;
  DEVICE_ID = id;
  try {
    localStorage.setItem("deckly-device", id);
  } catch {
  }
}

function cachedProfile() {
  try {
    const d = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
    return d && d.id === DEVICE_ID ? d : null;
  } catch {
    return null;
  }
}

export function keepProfile(d) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(d));
  } catch {
  }
}

function tabId() {
  try {
    let id = sessionStorage.getItem("deckly-client");
    if (!id) {
      id = `c${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem("deckly-client", id);
    }
    return id;
  } catch {
    return `c${Math.random().toString(36).slice(2, 10)}`;
  }
}
export const CLIENT_ID = tabId();
export const DEVICE = matchMedia("(pointer: coarse)").matches ? (Math.min(screen.width, screen.height) < 600 ? "phone" : "tablet") : "desktop";

function loadPrefs() {
  try {
    const stored = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    const p = { ...DEFAULT_PREFS, ...stored };
    if (!(stored.iconsV >= 2)) {
      if (p.iconStyle !== "glyph") p.iconStyle = "neon";
      p.iconsV = 2;
    }
    return p;
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export const state = {
  info: null,
  config: null,
  configRev: "",
  pageIndex: 0,
  editing: false,
  pin: localStorage.getItem("deckly-pin") || "",
  online: false,
  prefs: loadPrefs(),
  device: cachedProfile(),
  live: {
    stats: null, series: { cpu: [], ram: [], gpu: [] }, seriesT: { cpu: [], ram: [], gpu: [] }, volume: null, media: null, art: null, sys: null, clockOffset: 0,
    mic: null,
    liveApps: new Set(),
    timers: [],
    presets: [],
    tasks: [],
    focus: null,
    recentApps: [],
    services: {},
    claude: null,
    codex: null,
    github: null,
    sites: null,
    calendar: null,
    worktime: null,
    focusMode: null,
    notices: [],
  },
  role: "admin",
  installPrompt: null,
  history: [],
  running: new Map(),
};

export const isGuest = () => state.role === "guest";

bindFeedbackPrefs(state.prefs);

const listeners = new Map();
export function on(evt, fn) {
  if (!listeners.has(evt)) listeners.set(evt, new Set());
  listeners.get(evt).add(fn);
  return () => listeners.get(evt)?.delete(fn);
}
export function emit(evt, data) {
  for (const fn of listeners.get(evt) || []) {
    try {
      fn(data);
    } catch (err) {
      console.error("[deck]", evt, err);
    }
  }
}

export function setPref(key, value) {
  state.prefs[key] = value;
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(state.prefs));
  } catch {
  }
  applyPrefs();
  emit("prefs", { key, value });
}

const mqDark = matchMedia("(prefers-color-scheme: dark)");
mqDark.addEventListener("change", () => state.prefs.theme === "auto" && applyPrefs());

export function resolvedTheme() {
  const t = state.prefs.theme;
  return t === "auto" ? (mqDark.matches ? "dark" : "light") : t;
}

export function applyPrefs() {
  const root = document.documentElement;
  const p = state.prefs;
  root.dataset.theme = resolvedTheme();
  root.dataset.accent = p.accent;
  root.dataset.density = p.density;
  root.dataset.labels = p.labels ? "on" : "off";
  root.dataset.motion = p.motion;
  root.dataset.glow = p.glow;
  root.dataset.side = p.sideMini ? "mini" : "full";
  root.dataset.icons = p.iconStyle === "glyph" || p.iconStyle === "plate" ? p.iconStyle : "neon";
  root.dataset.bgimg = p.bgImage === false ? "off" : "on";
  root.dataset.strip = p.strip === false ? "off" : "on";
  root.dataset.minifloat = p.miniFloat === false ? "off" : "on";
  const color = (t) => (t === "light" ? "#eef2fb" : "#08090d");
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    const media = meta.getAttribute("media") || "";
    meta.content = p.theme === "auto" ? color(media.includes("light") ? "light" : "dark") : color(resolvedTheme());
  }
}

export const pages = () => state.config?.pages || [];

export function viewPages() {
  const all = pages();
  const v = state.device?.pages;
  if (!v || (!v.hidden?.length && !v.order?.length)) return all;
  let list = all;
  if (v.order?.length) {
    const pos = new Map(v.order.map((id, i) => [id, i]));
    list = all.map((p, i) => [p, pos.has(p.id) ? pos.get(p.id) : v.order.length + i]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  }
  if (v.hidden?.length) {
    const hidden = new Set(v.hidden);
    const shown = list.filter((p) => !hidden.has(p.id));
    if (shown.length) list = shown;
  }
  return list;
}

export const hiddenHere = (buttonId) => Boolean(buttonId && state.device?.hidden?.includes(buttonId));
export const currentPage = () => viewPages()[state.pageIndex] || viewPages()[0];

export function findButton(id) {
  for (const page of pages()) {
    const index = page.buttons.findIndex((b) => b.id === id);
    if (index > -1) return { button: page.buttons[index], page, index };
  }
  return null;
}

export function allButtons() {
  return pages().flatMap((page) => page.buttons.map((button) => ({ button, page })));
}

export function setPin(pin) {
  state.pin = pin || "";
  if (pin) localStorage.setItem("deckly-pin", pin);
  else localStorage.removeItem("deckly-pin");
}
