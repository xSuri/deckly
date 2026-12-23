"use strict";

const path = require("path");
const { processCandidates, closableProcesses } = require("./procs");
const { tr } = require("./i18n");

const MAX_ACTIVE = 6;

function needsFor(steps) {
  const need = { volume: false, mic: false, output: false, apps: false, windows: false, media: false };
  for (const { action: a } of steps || []) {
    if (!a) continue;
    if (a.type === "volume") need.volume = true;
    else if (a.type === "media") need.media = true;
    else if (a.type === "open") need.windows = true;
    else if (a.type === "audio") {
      if (a.op === "mic") need.mic = true;
      else if (a.op === "output" || a.op === "cycle") need.output = true;
      else if (a.op === "appvol" || a.op === "appmute") need.apps = true;
    }
  }
  return need;
}

const anyNeed = (need) => Object.values(need).some(Boolean);

function programName(target, nameFor) {
  const known = nameFor?.(target);
  if (known && known !== target) return known;
  const base = path.win32.basename(String(target || "")).replace(/\.(exe|lnk|bat|cmd)$/i, "");
  const name = base || String(target || "");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function planRestore(steps, before, after, { timers = [], nameFor } = {}) {
  const actions = [];
  const summary = [];
  const list = (steps || []).map((s) => s.action).filter(Boolean);

  const opened = new Set();
  const reopened = new Set();
  for (const a of list) {
    if (a.type !== "open" || !before.windows) continue;
    const names = processCandidates(a.target);
    const wasRunning = names.some((n) => before.windows.has(n));
    const key = names.join("|") || a.target;
    if (a.close) {
      if (wasRunning && !reopened.has(key)) {
        reopened.add(key);
        actions.push({ action: { type: "open", target: a.target } });
        summary.push(tr`Uruchomię ponownie: ${programName(a.target, nameFor)}`);
      }
    } else if (!wasRunning && names.length && closableProcesses(a.target).length && !opened.has(key)) {
      opened.add(key);
      actions.push({ action: { type: "open", target: a.target, close: true } });
      summary.push(tr`Zamknę: ${programName(a.target, nameFor)}`);
    }
  }

  if (list.some((a) => a.type === "media") && typeof before.playing === "boolean" && typeof after.playing === "boolean" && before.playing !== after.playing) {
    actions.push({ action: before.playing ? { type: "media", key: "playpause" } : { type: "media", key: "pause" } });
    summary.push(before.playing ? tr("Muzyka znów zagra") : tr("Muzyka zostanie zatrzymana"));
  }

  const bv = before.volume;
  const av = after.volume;
  if (bv && av && (bv.level !== av.level || bv.muted !== av.muted)) {
    if (bv.level !== av.level || !bv.muted) actions.push({ action: { type: "volume", key: "set", level: bv.level } });
    if (bv.muted && (!av.muted || bv.level !== av.level)) actions.push({ action: { type: "volume", key: "mute" } });
    summary.push(bv.muted ? tr("Dźwięk zostanie znów wyciszony") : tr`Głośność wróci do ${bv.level}%`);
  }

  if ([0, 1].includes(before.mic) && [0, 1].includes(after.mic) && before.mic !== after.mic) {
    actions.push({ action: { type: "audio", op: "mic", mode: before.mic === 1 ? "mute" : "unmute" } });
    summary.push(before.mic === 1 ? tr("Mikrofon zostanie znów wyciszony") : tr("Mikrofon zostanie znów włączony"));
  }

  if (before.output?.id && after.output?.id && before.output.id !== after.output.id) {
    actions.push({ action: { type: "audio", op: "output", device: before.output.id, name: before.output.name || "" } });
    summary.push(tr`Dźwięk wróci na: ${before.output.name || tr("poprzednie urządzenie")}`);
  }

  const touched = new Set(list.filter((a) => a.type === "audio" && (a.op === "appvol" || a.op === "appmute")).map((a) => a.app));
  for (const key of touched) {
    const b = (before.apps || []).find((x) => x.key === key);
    const n = (after.apps || []).find((x) => x.key === key);
    if (!b || !n) continue;
    const name = b.name || key;
    if (b.level !== n.level) {
      actions.push({ action: { type: "audio", op: "appvol", app: key, name, level: b.level } });
      summary.push(tr`${name}: głośność wróci do ${b.level}%`);
    }
    if (Boolean(b.muted) !== Boolean(n.muted)) {
      actions.push({ action: { type: "audio", op: "appmute", app: key, name, mode: b.muted ? "mute" : "unmute" } });
      summary.push(`${name}: ${b.muted ? tr("znów wyciszona") : tr("dźwięk wróci")}`);
    }
  }

  for (const t of timers) {
    actions.push({ timer: t.id });
    summary.push(tr`Wyłączę minutnik ${t.label ? `"${t.label}"` : tr`${t.minutes} min`}`);
  }

  return { actions, summary };
}

class PresetMemory {
  constructor({ readState, onChange = () => {}, nameFor = null }) {
    this.readState = readState;
    this.onChange = onChange;
    this.nameFor = nameFor;
    this.active = new Map();
    this.pending = new Set();
  }

  list() {
    return [...this.active.values()].map(({ buttonId, label, at, summary }) => ({ buttonId, label, at, summary }));
  }

  has(buttonId) {
    return this.active.has(buttonId);
  }

  async before(buttonId, action) {
    if (!buttonId || action?.type !== "macro" || action.restore === false) return null;
    if (this.active.has(buttonId) || this.pending.has(buttonId)) return null;
    const need = needsFor(action.steps);
    const hasTimers = action.steps.some((s) => s.action?.type === "timer");
    if (!anyNeed(need) && !hasTimers) return null;
    this.pending.add(buttonId);
    try {
      const state = anyNeed(need) ? await this.readState(need) : {};
      return { buttonId, steps: action.steps, need, before: state };
    } catch (err) {
      this.pending.delete(buttonId);
      throw err;
    }
  }

  cancel(snap) {
    if (snap) this.pending.delete(snap.buttonId);
  }

  async after(snap, { label = "", timers = [] } = {}) {
    if (!snap) return;
    try {
      const after = anyNeed(snap.need) ? await this.readState(snap.need) : {};
      const plan = planRestore(snap.steps, snap.before, after, { timers, nameFor: this.nameFor });
      if (!plan.actions.length) return;
      this.active.delete(snap.buttonId);
      this.active.set(snap.buttonId, { buttonId: snap.buttonId, label, at: Date.now(), ...plan });
      while (this.active.size > MAX_ACTIVE) this.active.delete(this.active.keys().next().value);
      this.onChange(this.list());
    } finally {
      this.pending.delete(snap.buttonId);
    }
  }

  async restore(buttonId, { execute, cancelTimer, keepPrograms = false }) {
    const entry = this.active.get(buttonId);
    if (!entry) return null;
    this.active.delete(buttonId);
    this.onChange(this.list());
    const failed = [];
    const items = entry.actions.filter((x) => !(keepPrograms && x.action?.type === "open" && x.action.close));
    for (const item of items) {
      try {
        if (item.timer) cancelTimer(item.timer);
        else await execute(item.action);
      } catch (err) {
        failed.push(err.message || tr("błąd"));
      }
    }
    return { label: entry.label, done: items.length - failed.length, failed, summary: entry.summary };
  }

  forget(buttonId) {
    if (!this.active.delete(buttonId)) return false;
    this.onChange(this.list());
    return true;
  }

  prune(isRestorable) {
    let changed = false;
    for (const id of [...this.active.keys()]) {
      if (!isRestorable(id)) {
        this.active.delete(id);
        changed = true;
      }
    }
    if (changed) this.onChange(this.list());
  }
}

module.exports = { PresetMemory, planRestore, needsFor };
