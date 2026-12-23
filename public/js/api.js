import { state, emit, setPin, DEVICE, DEVICE_ID } from "./state.js";
import { debounce } from "./utils.js";
import { tr } from "./i18n.js";

export class ApiError extends Error {
  constructor(message, { status, pin, setup, retryAfter, data } = {}) {
    super(message);
    this.status = status;
    this.pin = Boolean(pin);
    this.setup = Boolean(setup);
    this.retryAfter = retryAfter || 0;
    this.data = data || {};
  }
}

let pinChange = null;

export function changePin(pin) {
  const saved = api("/pin", { method: "POST", body: { pin }, signal: AbortSignal.timeout(SAVE_TIMEOUT_MS) }).then(() => setPin(pin));
  const settled = saved.catch(() => {}).then(() => (pinChange = null));
  pinChange = settled;
  return saved;
}

export async function api(path, { method = "GET", body, headers = {}, signal } = {}) {
  if (pinChange) await pinChange;
  const h = { ...headers };
  if (body !== undefined) h["Content-Type"] = "application/json";
  if (state.pin) h["X-Pin"] = state.pin;
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new ApiError(tr("Brak połączenia z komputerem"), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    const err = new ApiError(data.error || tr`Błąd ${res.status}`, { status: res.status, pin: data.pin, setup: data.setup, retryAfter: data.retryAfter, data });
    if (err.setup || (err.pin && (res.status === 401 || res.status === 429))) emit("auth-required", err);
    throw err;
  }
  return data;
}

const SAVE_TIMEOUT_MS = 15000;
let pendingRev = 0;
let savedRev = 0;
let missedRev = "";

let chain = Promise.resolve();
const flushSave = debounce(() => {
  chain = chain.then(saveNow);
}, 350);

function putConfig(body) {
  return api("/config", { method: "PUT", body, headers: { "X-Config-Rev": state.configRev }, signal: AbortSignal.timeout(SAVE_TIMEOUT_MS) });
}

function adoptConfig({ config, rev }, source) {
  state.configRev = rev || "";
  if (JSON.stringify(config) === JSON.stringify(state.config)) return;
  state.config = config;
  emit("config", { source });
}

export function receiveConfig(msg) {
  if (!msg.config) return;
  if (hasPendingSave()) missedRev = msg.rev || "";
  else adoptConfig(msg, "remote");
}

async function refreshConfig() {
  const res = await api("/config");
  if (!hasPendingSave()) adoptConfig(res, "remote");
}

function keepTheirs(theirs) {
  savedRev = pendingRev;
  missedRev = "";
  adoptConfig(theirs, "remote");
  emit("save-state", "saved");
  emit("save-conflict");
}

async function saveNow() {
  const rev = pendingRev;
  if (rev === savedRev) return;
  emit("save-state", "saving");
  try {
    const res = await putConfig(state.config);
    savedRev = Math.max(savedRev, rev);
    state.configRev = res.rev;
    if (rev === pendingRev) {
      adoptConfig(res, "save");
      if (missedRev && missedRev !== res.rev) refreshConfig().catch(() => {});
      missedRev = "";
    }
    emit("save-state", rev === pendingRev ? "saved" : "saving");
  } catch (err) {
    if (err.data?.config) return keepTheirs(err.data);
    emit("save-state", "error");
    emit("save-error", err);
  }
}

export async function settledRev() {
  flushPendingSave();
  await chain;
  return state.configRev;
}

export async function restoreBackup(source, rev) {
  const res = await api("/backups/restore", { method: "POST", body: source, headers: { "X-Config-Rev": rev }, signal: AbortSignal.timeout(SAVE_TIMEOUT_MS) }).catch((err) => {
    if (err.data?.config) {
      adoptConfig(err.data, "remote");
      err.changedElsewhere = true;
    }
    throw err;
  });
  savedRev = pendingRev;
  state.configRev = res.rev;
  state.config = res.config;
}

export function saveConfig({ now = false } = {}) {
  pendingRev += 1;
  if (now) flushSave.flush();
  else flushSave();
}

export const hasPendingSave = () => pendingRev !== savedRev;

export function flushPendingSave() {
  if (pendingRev === savedRev) return;
  flushSave.cancel();
  chain = chain.then(saveNow);
}

let ws = null;
let retry = 0;
let retryTimer = null;
let offlineTimer = null;
let manualClose = false;

function b64url(str) {
  return btoa(unescape(encodeURIComponent(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function deviceMode() {
  if (window.chrome?.webview) return "window";
  return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true ? "app" : "browser";
}

const screenSize = () => [screen.width, screen.height].map(Math.round).sort((a, b) => a - b).join("x");

export function connectWS() {
  clearTimeout(retryTimer);
  if (pinChange) return void pinChange.then(connectWS);
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  manualClose = false;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const protocols = ["deck.v2"];
  if (state.pin) protocols.push(`pin.${b64url(state.pin)}`);
  if (DEVICE_ID) protocols.push(`dev.${DEVICE_ID}.${DEVICE}.${deviceMode()}.${screenSize()}`);
  emit("conn", "connecting");
  try {
    ws = new WebSocket(`${proto}://${location.host}/ws`, protocols);
  } catch {
    scheduleRetry();
    return;
  }

  ws.onopen = () => {
    retry = 0;
    clearTimeout(offlineTimer);
    state.online = true;
    emit("conn", "online");
  };
  ws.onclose = (e) => {
    state.online = false;
    if (manualClose) return;
    if (e.code === 4001) {
      emit("auth-required", new ApiError(tr("Nieprawidłowy PIN"), { pin: true }));
      return;
    }
    if (e.code === 4003) {
      emit("auth-required", new ApiError("", { setup: true }));
      return;
    }
    clearTimeout(offlineTimer);
    offlineTimer = setTimeout(() => !state.online && emit("conn", "offline"), e.code === 4002 ? 4000 : 1800);
    emit("conn", "connecting");
    scheduleRetry(e.code === 4002 ? 200 : undefined);
  };
  ws.onmessage = (e) => {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    if (typeof msg.now === "number") state.live.clockOffset = msg.now - Date.now();
    emit(`ws:${msg.type}`, msg);
  };
}

function scheduleRetry(delay) {
  clearTimeout(retryTimer);
  const wait = delay ?? Math.min(10000, 1000 * 1.6 ** retry);
  retry += 1;
  emit("retry-in", wait);
  retryTimer = setTimeout(connectWS, wait);
}

export function reconnectNow() {
  retry = 0;
  if (ws) {
    manualClose = true;
    try {
      ws.close();
    } catch {
    }
    ws = null;
  }
  connectWS();
}

export function wsSend(msg) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(msg));
  return true;
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.config && !state.online) reconnectNow();
});
window.addEventListener("online", () => state.config && !state.online && reconnectNow());
