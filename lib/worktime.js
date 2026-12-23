"use strict";

const path = require("path");
const { tr } = require("./i18n");
const { readPrivate, writePrivate } = require("./private-file");

const MIN = 60e3;
const TICK_MS = 30e3;
const SLEEP_MS = 2 * MIN;
const BREAK_MS = 10 * MIN;
const SAVE_MS = 2 * MIN;
const KEEP_DAYS = 400;
const MAX_PROJECTS = 200;
const MAX_DAY_MS = 24 * 60 * MIN;
const DAY_RE = /^\d{4}-\d\d-\d\d$/;

const refuse = (text, status = 400) => Object.assign(new Error(text), { status });
const dayKey = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const cleanName = (v) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

class WorkTime {
  constructor({ dir = "", enabled = () => false, active = () => [], broadcast = () => {}, now = Date.now, log = () => {} } = {}) {
    Object.assign(this, { enabled, active, broadcast, now, say: log });
    this.file = dir ? path.join(dir, "worktime.json") : "";
    this.days = new Map();
    this.names = new Map();
    this.last = new Map();
    this.ticked = 0;
    this.savedAt = 0;
    this.dirty = false;
    this.sent = "";
    this.load();
  }

  get on() {
    return this.enabled() === true;
  }

  load() {
    const saved = this.file ? readPrivate(this.file) : null;
    for (const [day, list] of Object.entries(saved?.days || {})) {
      if (!DAY_RE.test(day) || !list || typeof list !== "object") continue;
      const out = new Map();
      for (const [name, ms] of Object.entries(list)) if (cleanName(name) === name && name && Number.isFinite(ms) && ms > 0) out.set(name, Math.min(MAX_DAY_MS, ms));
      if (out.size) this.days.set(day, out);
    }
    for (const [from, to] of Object.entries(saved?.names || {})) if (cleanName(from) && cleanName(to)) this.names.set(from, cleanName(to));
  }

  save() {
    if (!this.file) return;
    const oldest = dayKey(this.now() - KEEP_DAYS * 24 * 60 * MIN);
    for (const day of [...this.days.keys()]) if (day < oldest) this.days.delete(day);
    this.savedAt = this.now();
    this.dirty = false;
    try {
      writePrivate(this.file, { v: 1, days: Object.fromEntries([...this.days].map(([day, list]) => [day, Object.fromEntries(list)])), names: Object.fromEntries(this.names) });
    } catch (err) {
      this.dirty = true;
      this.say(tr`Czas pracy: nie udało się zapisać (${err.message})`);
    }
  }

  start() {
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
    if (this.dirty) this.save();
  }

  dayOf(day) {
    if (!this.days.has(day)) this.days.set(day, new Map());
    return this.days.get(day);
  }

  nameOf(raw) {
    let name = cleanName(raw);
    for (let i = 0; i < 5 && this.names.has(name); i++) name = this.names.get(name);
    return name;
  }

  add(project, from, to) {
    for (let at = from; at < to; ) {
      const next = new Date(at);
      next.setHours(24, 0, 0, 0);
      const until = Math.min(to, next.getTime());
      const day = this.dayOf(dayKey(at));
      if (!day.has(project) && day.size >= MAX_PROJECTS) return;
      day.set(project, Math.min(MAX_DAY_MS, (day.get(project) || 0) + until - at));
      at = until;
    }
    this.dirty = true;
  }

  tick() {
    const now = this.now();
    const slept = now - this.ticked > SLEEP_MS;
    this.ticked = now;
    if (!this.on) return void this.last.clear();
    if (slept) this.last.clear();
    const active = new Set(this.active().map((p) => this.nameOf(p)).filter(Boolean));
    for (const p of active) {
      const was = this.last.get(p);
      if (was && now - was <= BREAK_MS) this.add(p, was, now);
      this.last.set(p, now);
    }
    for (const [p, at] of this.last) if (now - at > BREAK_MS) this.last.delete(p);
    if (this.dirty && now - this.savedAt >= SAVE_MS) this.save();
    this.send();
  }

  rename(from, to) {
    const name = cleanName(to);
    if (!name) throw refuse(tr("Wpisz nazwę projektu"));
    if (from === name) return;
    if (![...this.days.values()].some((d) => d.has(from))) throw refuse(tr("Nie ma takiego projektu"), 404);
    for (const day of this.days.values()) {
      if (!day.has(from)) continue;
      day.set(name, Math.min(MAX_DAY_MS, (day.get(name) || 0) + day.get(from)));
      day.delete(from);
    }
    this.names.delete(name);
    for (const [k, v] of this.names) if (v === from) this.names.set(k, name);
    this.names.set(from, name);
    this.last.delete(from);
    this.save();
    this.send();
  }

  set(project, day, minutes) {
    const name = cleanName(project);
    const n = Math.round(Number(minutes));
    if (!name) throw refuse(tr("Wpisz nazwę projektu"));
    if (!DAY_RE.test(day || "") || day > dayKey(this.now()) || day < dayKey(this.now() - KEEP_DAYS * 24 * 60 * MIN)) throw refuse(tr("Nieprawidłowy dzień"));
    if (!Number.isFinite(n) || n < 0 || n > 1440) throw refuse(tr("Dzień ma od 0 do 24 godzin"));
    const list = this.dayOf(day);
    if (n) list.set(name, n * MIN);
    else list.delete(name);
    if (!list.size) this.days.delete(day);
    this.save();
    this.send();
  }

  drop(name) {
    let found = false;
    for (const [day, list] of [...this.days]) {
      if (!list.delete(name)) continue;
      found = true;
      if (!list.size) this.days.delete(day);
    }
    if (!found) throw refuse(tr("Nie ma takiego projektu"), 404);
    this.last.delete(name);
    this.save();
    this.send();
  }

  report(from, to) {
    if (!DAY_RE.test(from || "") || !DAY_RE.test(to || "") || from > to) throw refuse(tr("Nieprawidłowy dzień"));
    const projects = new Map();
    for (const [day, list] of this.days) {
      if (day < from || day > to) continue;
      for (const [name, ms] of list) {
        const p = projects.get(name) || { name, ms: 0, days: {} };
        p.ms += ms;
        p.days[day] = ms;
        projects.set(name, p);
      }
    }
    return [...projects.values()].sort((a, b) => b.ms - a.ms || a.name.localeCompare(b.name));
  }

  snapshot() {
    const on = this.on;
    const today = dayKey(this.now());
    const list = [...(this.days.get(today) || [])].map(([name, ms]) => ({ name, ms: Math.floor(ms / MIN) * MIN, now: this.last.has(name) }));
    return { on, day: today, today: on ? list.sort((a, b) => b.ms - a.ms) : [] };
  }

  send() {
    const snap = this.snapshot();
    const sign = JSON.stringify(snap);
    if (sign === this.sent) return;
    this.sent = sign;
    this.broadcast({ type: "worktime", ...snap });
  }
}

module.exports = { WorkTime, dayKey };
