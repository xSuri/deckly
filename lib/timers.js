"use strict";

const { tr } = require("./i18n");

const MAX_TIMERS = 20;
const MAX_SECONDS = 24 * 3600;
const CHECK_MS = 30e3;
const LATE_MS = 60e3;
const THEN = ["none", "pause", "lock", "displayoff", "sleep", "button"];

class Timers {
  constructor({ onDone = () => {}, onChange = () => {}, now = () => Date.now() } = {}) {
    this.onDone = onDone;
    this.onChange = onChange;
    this.now = now;
    this.items = new Map();
    this.seq = 0;
  }

  start({ minutes, seconds, then = "none", button = "", label = "", source = "", from = "" } = {}) {
    const secs = Math.round(Number(seconds) || Number(minutes) * 60);
    if (!Number.isFinite(secs) || secs < 5 || secs > MAX_SECONDS) {
      throw Object.assign(new Error(tr("Czas minutnika: od 5 sekund do 24 godzin")), { status: 400 });
    }
    if (this.items.size >= MAX_TIMERS) throw Object.assign(new Error(tr`Najwyżej ${MAX_TIMERS} minutników naraz`), { status: 400 });
    const kind = THEN.includes(then) ? then : "none";
    if (kind === "button" && !/^[\w-]{1,64}$/.test(String(button))) throw Object.assign(new Error(tr("Nieprawidłowy przycisk")), { status: 400 });
    const started = this.now();
    const t = {
      id: `t${(++this.seq).toString(36)}${started.toString(36).slice(-4)}`,
      label: String(label || "").slice(0, 40),
      total: secs,
      minutes: Math.max(1, Math.round(secs / 60)),
      started,
      ends: started + secs * 1000,
      then: kind,
      source: String(source || "").slice(0, 20),
    };
    if (kind === "button") t.button = String(button);
    if (/^[\w-]{1,64}$/.test(String(from || ""))) t.from = String(from);
    this.items.set(t.id, t);
    this.arm(t);
    this.onChange(this.list());
    return this.public(t);
  }

  arm(t) {
    clearTimeout(t._timer);
    const left = t.ends - this.now();
    t._timer = setTimeout(() => (this.now() < t.ends ? this.arm(t) : this.fire(t.id)), Math.max(0, Math.min(left, CHECK_MS)));
    t._timer.unref?.();
  }

  fire(id) {
    const t = this.items.get(id);
    if (!t) return;
    this.items.delete(id);
    this.onChange(this.list());
    const late = this.now() - t.ends > LATE_MS;
    try {
      Promise.resolve(this.onDone({ ...this.public(t), ...(late && { late }) })).catch(() => {});
    } catch {
    }
  }

  extend(id, seconds) {
    const t = this.items.get(id);
    if (!t) throw Object.assign(new Error(tr("Ten minutnik już się skończył")), { status: 404 });
    const add = Math.round(Number(seconds) || 0);
    const left = (t.ends - this.now()) / 1000;
    if (!Number.isFinite(add) || add === 0 || left + add < 5 || left + add > MAX_SECONDS) {
      throw Object.assign(new Error(tr("Nieprawidłowy czas")), { status: 400 });
    }
    t.ends += add * 1000;
    t.total += add;
    this.arm(t);
    this.onChange(this.list());
    return this.public(t);
  }

  cancel(id) {
    const t = this.items.get(id);
    if (!t) return false;
    clearTimeout(t._timer);
    this.items.delete(id);
    this.onChange(this.list());
    return true;
  }

  public(t) {
    const { _timer, ...rest } = t;
    return rest;
  }

  list() {
    return [...this.items.values()].map((t) => this.public(t)).sort((a, b) => a.ends - b.ends);
  }

  stopAll() {
    for (const t of this.items.values()) clearTimeout(t._timer);
    this.items.clear();
  }
}

module.exports = { Timers };
