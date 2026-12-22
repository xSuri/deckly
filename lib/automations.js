"use strict";

const { tr } = require("./i18n");
const os = require("os");

const EVENT_MODES = new Set(["boot", "app", "idle", "temp"]);
const TICK_MS = 3000;
const APP_COOLDOWN_MS = 15 * 60000;
const TEMP_COOLDOWN_MS = 10 * 60000;
const TEMP_HYSTERESIS = 5;
const IDLE_REARM_MS = 30000;
const BOOT_GRACE_MS = 20 * 60000;
const BOOT_TRIES = 5;
const APP_RE = /^[a-z0-9][a-z0-9 ._+-]{0,63}$/;

function parseSense(out) {
  const s = String(out || "").trim();
  const at = s.indexOf("#");
  const ms = Number(at >= 0 ? s.slice(0, at) : NaN);
  const app = (at >= 0 ? s.slice(at + 1) : "").split("|")[0].trim().toLowerCase();
  return { app: APP_RE.test(app) ? app : "", idle: Number.isFinite(ms) && ms >= 0 ? ms : null };
}

class Automations {
  constructor({ getConfig, fire, sense, temps, now = Date.now, uptime = () => os.uptime(), bootTime = async () => 0, log = () => {} }) {
    this.getConfig = getConfig;
    this.fireFn = fire;
    this.sense = sense;
    this.temps = temps;
    this.now = now;
    this.uptime = uptime;
    this.bootTime = bootTime;
    this.started = null;
    this.bootTries = 0;
    this.log = log;
    this.timer = null;
    this.busy = false;
    this.lastApp = "";
    this.last = new Map();
    this.idleDone = new Set();
    this.hot = new Set();
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick().catch(() => {}), TICK_MS);
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  list() {
    return (this.getConfig().schedules || []).filter((s) => s && s.enabled && EVENT_MODES.has(s.when?.mode));
  }

  needs(mode) {
    return this.list().some((s) => s.when.mode === mode);
  }

  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const list = this.list();
      if (!list.length) {
        this.lastApp = "";
        return;
      }
      const now = this.now();
      await this.boot(list.filter((s) => s.when.mode === "boot"), now);
      const watch = list.filter((s) => s.when.mode === "app" || s.when.mode === "idle");
      if (watch.length) {
        let sensed = null;
        try {
          sensed = parseSense(await this.sense());
        } catch {
          sensed = null;
        }
        if (sensed) this.watch(watch, sensed, now);
      }
      this.heat(list.filter((s) => s.when.mode === "temp"), now);
    } finally {
      this.busy = false;
    }
  }

  async bootAt(now) {
    if (this.started === null && this.bootTries < BOOT_TRIES) {
      this.bootTries++;
      try {
        this.started = Number(await this.bootTime()) || 0;
      } catch {
      }
    }
    const byUptime = now - this.uptime() * 1000;
    return this.started && this.started <= now ? Math.max(byUptime, this.started) : byUptime;
  }

  async boot(list, now) {
    if (!list.length) return;
    const bootAt = await this.bootAt(now);
    const since = now - bootAt;
    for (const s of list) {
      const delay = (s.when.delay || 0) * 60000;
      if (since < delay || since > delay + BOOT_GRACE_MS) continue;
      if ((s.lastRun || 0) >= bootAt - 60000 || this.last.has(s.id)) continue;
      this.fire(s, {}, now);
    }
  }

  watch(list, { app, idle }, now) {
    if (app && app !== this.lastApp) {
      const first = !this.lastApp;
      this.lastApp = app;
      if (!first) {
        for (const s of list) {
          if (s.when.mode !== "app" || s.when.app !== app) continue;
          if (now - (this.last.get(s.id) || 0) < APP_COOLDOWN_MS) continue;
          this.fire(s, { app }, now);
        }
      }
    }
    if (idle === null) return;
    for (const s of list) {
      if (s.when.mode !== "idle") continue;
      if (idle < IDLE_REARM_MS) this.idleDone.delete(s.id);
      else if (idle >= s.when.minutes * 60000 && !this.idleDone.has(s.id)) {
        this.idleDone.add(s.id);
        this.fire(s, {}, now);
      }
    }
  }

  heat(list, now) {
    if (!list.length) return;
    const t = this.temps() || {};
    for (const s of list) {
      const v = Number(t[s.when.sensor]);
      if (!Number.isFinite(v) || v <= 0) continue;
      if (v < s.when.above - TEMP_HYSTERESIS) this.hot.delete(s.id);
      else if (v >= s.when.above && !this.hot.has(s.id) && now - (this.last.get(s.id) || 0) >= TEMP_COOLDOWN_MS) {
        this.hot.add(s.id);
        this.fire(s, { temp: Math.round(v) }, now);
      }
    }
  }

  fire(s, detail, now) {
    this.last.set(s.id, now);
    Promise.resolve()
      .then(() => this.fireFn(s, detail))
      .catch((err) => this.log(tr`Automatyzacja "${s.name || s.id}": ${err.message}`));
  }
}

module.exports = { Automations, parseSense };
