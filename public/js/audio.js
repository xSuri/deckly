import { state, emit, on } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { tr } from "./i18n.js";

const POLL_MS = 2000;
let data = null;
let at = 0;
let inflight = null;
let pollT = 0;
const subs = new Set();
const pending = new Map();

export const audioData = () => data;

function merge(next) {
  const now = Date.now();
  for (const a of next.apps || []) {
    const p = pending.get(a.key);
    if (!p) continue;
    if (p.until < now) {
      pending.delete(a.key);
      continue;
    }
    if (p.level !== undefined) a.level = p.level;
    if (p.muted !== undefined) a.muted = p.muted;
  }
  return next;
}

function notify() {
  for (const fn of subs) {
    try {
      fn(data);
    } catch (err) {
      console.error("[deck] audio:", err);
    }
  }
}

export async function loadAudio({ force = false } = {}) {
  if (!force && data && Date.now() - at < 1500) return data;
  if (inflight) return inflight;
  inflight = api("/audio")
    .then((res) => {
      data = merge({ devices: res.devices || [], apps: res.apps || [], mic: res.mic ?? -1 });
      at = Date.now();
      if (Number.isFinite(data.mic) && data.mic !== state.live.mic) {
        state.live.mic = data.mic;
        emit("live:mic");
      }
      notify();
      return data;
    })
    .catch((err) => {
      for (const fn of subs) {
        try {
          fn(data, err);
        } catch {
        }
      }
      throw err;
    })
    .finally(() => (inflight = null));
  return inflight;
}

function schedule() {
  clearTimeout(pollT);
  if (!subs.size) return;
  pollT = setTimeout(async () => {
    if (document.visibilityState === "visible" && state.online !== false) {
      try {
        await loadAudio({ force: true });
      } catch {
      }
    }
    schedule();
  }, POLL_MS);
}

export function subscribeAudio(fn) {
  subs.add(fn);
  if (data) fn(data);
  loadAudio().catch(() => {});
  if (subs.size === 1) schedule();
  return () => {
    subs.delete(fn);
    if (!subs.size) clearTimeout(pollT);
  };
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && subs.size) loadAudio({ force: true }).catch(() => {});
});

const appSend = new Map();

async function post(body, { silent = false } = {}) {
  try {
    return await api("/audio", { method: "POST", body });
  } catch (err) {
    if (!silent && !err.pin) toast(tr("Dźwięk: nie udało się"), { type: "err", detail: err.message });
    throw err;
  }
}

function patchApp(key, patch) {
  const a = data?.apps?.find((x) => x.key === key);
  if (a) Object.assign(a, patch);
  pending.set(key, { ...(pending.get(key) || {}), ...patch, until: Date.now() + 2500 });
  notify();
}

export function setAppLevel(key, level, { name = "", final = false } = {}) {
  const v = Math.max(0, Math.min(100, Math.round(level)));
  patchApp(key, { level: v, ...(v > 0 ? { muted: false } : {}) });
  const s = appSend.get(key) || { t: 0, last: 0, level: null };
  appSend.set(key, s);
  s.level = v;
  const send = () => {
    s.t = 0;
    s.last = Date.now();
    post({ op: "appvol", app: key, level: s.level, name }, { silent: !final }).catch(() => {});
  };
  clearTimeout(s.t);
  if (final) return send();
  const wait = 120 - (Date.now() - s.last);
  if (wait <= 0) send();
  else s.t = setTimeout(send, wait);
}

export async function setAppMute(key, mode = "toggle", { name = "" } = {}) {
  const a = data?.apps?.find((x) => x.key === key);
  const next = mode === "toggle" ? !a?.muted : mode === "mute";
  patchApp(key, { muted: next });
  try {
    await post({ op: "appmute", app: key, mode: next ? "mute" : "unmute", name });
  } catch {
    patchApp(key, { muted: !next });
  }
}

export async function setOutput(device, name = "") {
  const before = data?.devices?.map((d) => ({ ...d }));
  if (data?.devices) {
    for (const d of data.devices) d.default = d.id === device;
    notify();
  }
  try {
    await post({ op: "output", device, name });
    setTimeout(() => loadAudio({ force: true }).catch(() => {}), 400);
    return true;
  } catch {
    if (before) {
      data.devices = before;
      notify();
    }
    return false;
  }
}

export async function setMic(mode = "toggle") {
  const cur = state.live.mic ?? data?.mic ?? -1;
  if (cur === -1) {
    toast(tr("Nie znaleziono mikrofonu"), { type: "err", icon: "mic-off" });
    return false;
  }
  const next = mode === "toggle" ? (cur === 1 ? 0 : 1) : mode === "mute" ? 1 : 0;
  state.live.mic = next;
  if (data) data.mic = next;
  emit("live:mic");
  notify();
  try {
    await post({ op: "mic", mode: next ? "mute" : "unmute" });
    return true;
  } catch {
    state.live.mic = cur;
    if (data) data.mic = cur;
    emit("live:mic");
    notify();
    return false;
  }
}

on("live:mic", () => {
  if (data && Number.isFinite(state.live.mic) && data.mic !== state.live.mic) {
    data.mic = state.live.mic;
    notify();
  }
});

export const appName = (a) => (a.key === "_system" ? tr("Dźwięki systemu") : a.name || a.proc || a.key);
