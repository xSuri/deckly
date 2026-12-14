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
  padSpeed: 1.6,
};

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
  pageIndex: 0,
  editing: false,
  pin: localStorage.getItem("deckly-pin") || "",
  online: false,
  prefs: loadPrefs(),
  live: {
    stats: null, series: { cpu: [], ram: [], gpu: [] }, seriesT: { cpu: [], ram: [], gpu: [] }, volume: null, media: null, art: null, sys: null, clockOffset: 0,
    mic: null,
    liveApps: new Set(),
    timers: [],
    presets: [],
    focus: null,
    recentApps: [],
    services: {},
    claude: null,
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
      console.error(`[deck] ${evt}:`, err);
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
  root.dataset.icons = p.iconStyle === "glyph" || p.iconStyle === "plate" ? p.iconStyle : "neon";
  root.dataset.bgimg = p.bgImage === false ? "off" : "on";
  const color = (t) => (t === "light" ? "#eef2fb" : "#08090d");
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    const media = meta.getAttribute("media") || "";
    meta.content = p.theme === "auto" ? color(media.includes("light") ? "light" : "dark") : color(resolvedTheme());
  }
}

export const pages = () => state.config?.pages || [];
export const currentPage = () => pages()[state.pageIndex] || pages()[0];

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
