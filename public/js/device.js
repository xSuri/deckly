import { state, emit, on, setPref, SYNC_KEYS, DEFAULTS, DEVICE_ID, adoptDevice, viewPages, currentPage, keepProfile, isGuest } from "./state.js";
import { api } from "./api.js";

const DIRTY_KEY = "deckly-device-dirty";
const EMPTY_PAGES = { hidden: [], order: null, start: "" };
let applying = false;
let flushTimer = null;
const dirty = new Set(loadDirty());

function loadDirty() {
  try {
    const list = JSON.parse(localStorage.getItem(DIRTY_KEY) || "[]");
    return Array.isArray(list) ? list.filter((k) => SYNC_KEYS.includes(k)) : [];
  } catch {
    return [];
  }
}

function keepDirty() {
  try {
    localStorage.setItem(DIRTY_KEY, JSON.stringify([...dirty]));
  } catch {
  }
}

const viewSig = (d) => JSON.stringify([d?.pages || EMPTY_PAGES, d?.hidden || []]);

function setView(next) {
  const cur = currentPage()?.id;
  const changed = viewSig(state.device) !== viewSig(next);
  state.device = next;
  keepProfile(next);
  if (!changed || !state.config) return;
  const i = viewPages().findIndex((p) => p.id === cur);
  state.pageIndex = i > -1 ? i : 0;
  emit("config", { source: "device" });
}

function profileOf(d) {
  return {
    id: d.id,
    name: d.name,
    kind: d.kind,
    prefs: { ...(d.prefs || {}) },
    pages: { ...EMPTY_PAGES, ...(d.pages || {}) },
    hidden: Array.isArray(d.hidden) ? d.hidden : [],
  };
}

export function applyDevice(d) {
  if (!d || d.id !== DEVICE_ID) return;
  const next = profileOf(d);
  applying = true;
  try {
    for (const k of SYNC_KEYS) {
      if (!Object.hasOwn(next.prefs, k) || dirty.has(k)) continue;
      if (state.prefs[k] !== next.prefs[k]) setPref(k, next.prefs[k]);
    }
  } finally {
    applying = false;
  }
  setView(next);
  emit("device", next);
  if (isGuest()) return;
  for (const k of SYNC_KEYS) if (!Object.hasOwn(next.prefs, k)) dirty.add(k);
  if (dirty.size) queueFlush(300);
}

function queueFlush(ms = 500) {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, ms);
}

async function flush() {
  if (!dirty.size || isGuest() || !DEVICE_ID || !state.online) return;
  const keys = [...dirty];
  const prefs = Object.fromEntries(keys.map((k) => [k, state.prefs[k]]));
  try {
    await api(`/devices/${DEVICE_ID}`, { method: "PATCH", body: { prefs } });
    for (const k of keys) if (state.prefs[k] === prefs[k]) dirty.delete(k);
    keepDirty();
  } catch (err) {
    if (err.status === 429) queueFlush(3000);
  }
}

export function startPageIndex() {
  const list = viewPages();
  const start = state.device?.pages?.start;
  const want = start && list.some((p) => p.id === start) ? start : state.prefs.lastPage;
  const i = list.findIndex((p) => p.id === want);
  return i > -1 ? i : 0;
}

export const canTailor = () => Boolean(DEVICE_ID && state.device && !isGuest());

function patchHere(body, local) {
  setView({ ...state.device, ...local });
  emit("device", state.device);
  return api(`/devices/${DEVICE_ID}`, { method: "PATCH", body });
}

export function setHiddenHere(buttonId, hide) {
  const set = new Set(state.device?.hidden || []);
  if (hide) set.add(buttonId);
  else set.delete(buttonId);
  const hidden = [...set];
  return patchHere({ hidden }, { hidden });
}

export function setPageHiddenHere(pageId, hide) {
  const cur = state.device?.pages || EMPTY_PAGES;
  const set = new Set(cur.hidden);
  if (hide) set.add(pageId);
  else set.delete(pageId);
  const pages = { ...cur, hidden: [...set] };
  return patchHere({ pages: { hidden: pages.hidden } }, { pages });
}

export function setOrderHere(order) {
  const pages = { ...(state.device?.pages || EMPTY_PAGES), order };
  return patchHere({ pages: { order } }, { pages });
}

export const hasOwnOrder = () => Boolean(state.device?.pages?.order?.length);

export function defaultsFor(kind) {
  const out = {};
  for (const k of SYNC_KEYS) out[k] = DEFAULTS[k];
  out.playerIdle = kind === "desktop" ? 0 : 120;
  return out;
}

export const listDevices = () => api("/devices").then((r) => r.list || []);
export const patchDevice = (id, body) => api(`/devices/${encodeURIComponent(id)}`, { method: "PATCH", body }).then((r) => r.device);
export const removeDevice = (id) => api(`/devices/${encodeURIComponent(id)}`, { method: "DELETE" });

on("ws:hello", ({ device }) => {
  if (!device) return;
  adoptDevice(device.id);
  applyDevice(device);
});
on("ws:device", ({ device }) => applyDevice(device));
on("prefs", ({ key }) => {
  if (applying || !SYNC_KEYS.includes(key)) return;
  dirty.add(key);
  keepDirty();
  queueFlush();
});
on("conn", (s) => s === "online" && dirty.size && queueFlush(800));
