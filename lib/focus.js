"use strict";

const fs = require("fs");
const path = require("path");
const { tr } = require("./i18n");

const MIN = 60e3;
const TICK_MS = 15e3;
const SLEEP_MS = 60e3;
const MAX_MINUTES = 480;
const MAX_HELD = 50;
const LOG_DAYS = 14;
const ALWAYS = new Set(["pin", "timer", "meeting"]);

const error = (text, status = 400) => Object.assign(new Error(text), { status });
const isId = (value) => /^[\w-]{1,64}$/.test(String(value || ""));
const projectName = (value) => String(value || "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
const isTime = (value) => Number.isFinite(value) && value > 0;

function readSession(s) {
  if (!s || typeof s !== "object" || !isTime(s.started) || !isTime(s.ends) || s.ends <= s.started) return null;
  return {
    id: String(s.id || "").slice(0, 40),
    started: s.started,
    ends: s.ends,
    from: isId(s.from) ? s.from : "",
    preset: isId(s.preset) ? s.preset : "",
    project: projectName(s.project),
    mute: s.mute === true,
    muted: s.muted === true,
    waiting: s.waiting !== false,
    slept: Math.max(0, Number(s.slept) || 0),
    seen: isTime(s.seen) ? s.seen : 0,
    held: (Array.isArray(s.held) ? s.held : []).filter((n) => n?.id && n.title && isTime(n.at)).slice(-MAX_HELD),
  };
}

class FocusMode {
  constructor({ dir, onChange = () => {}, onEnd = () => {}, now = () => Date.now(), log = () => {} } = {}) {
    this.file = dir ? path.join(dir, "focus.json") : "";
    this.onChange = onChange;
    this.onEnd = onEnd;
    this.now = now;
    this.say = log;
    this.session = null;
    this.log = [];
  }

  load() {
    let data = null;
    try {
      data = JSON.parse(fs.readFileSync(this.file, "utf8"));
    } catch {
      data = null;
    }
    this.log = (Array.isArray(data?.log) ? data.log : []).filter((x) => isTime(x?.at) && isTime(x?.ms)).map(({ at, ms }) => ({ at, ms }));
    this.session = readSession(data?.session);
    const s = this.session;
    if (!s) return;
    const now = this.now();
    const until = Math.min(now, s.ends);
    if (s.seen && until - s.seen > SLEEP_MS) s.slept += until - s.seen;
    s.seen = 0;
    this.last = now;
    if (now >= s.ends) this.finish({ done: true });
    else this.arm();
  }

  save() {
    if (!this.file) return;
    const from = this.now() - LOG_DAYS * 24 * 3600e3;
    this.log = this.log.filter((x) => x.at >= from);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, session: this.session, log: this.log }), { mode: 0o600 });
      fs.renameSync(tmp, this.file);
    } catch (err) {
      this.say(tr`Skupienie: nie udało się zapisać (${err.message})`);
    }
  }

  start({ minutes, from = "", preset = "", project = "", mute = false, waiting = true } = {}) {
    if (this.session) throw error(tr("Skupienie już trwa"), 409);
    const n = Math.round(Number(minutes));
    if (!Number.isFinite(n) || n < 1 || n > MAX_MINUTES) throw error(tr("Skupienie może trwać od 1 minuty do 8 godzin"));
    const started = this.now();
    this.session = readSession({ id: `f${started.toString(36)}`, started, ends: started + n * MIN, from, preset, project, mute, waiting });
    this.last = started;
    this.arm();
    this.changed();
    return this.session;
  }

  arm() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick(), Math.max(0, Math.min(this.session.ends - this.now(), TICK_MS)));
    this.timer.unref?.();
  }

  tick() {
    const s = this.session;
    if (!s) return;
    this.countSleep(s);
    if (this.now() >= s.ends) this.finish({ done: true });
    else this.arm();
  }

  countSleep(s) {
    const until = Math.min(this.now(), s.ends);
    if (until - this.last > TICK_MS + SLEEP_MS) s.slept += until - this.last;
    this.last = this.now();
  }

  extend(seconds) {
    const s = this.session;
    if (!s) throw error(tr("Skupienie już się skończyło"), 404);
    const ends = s.ends + Math.round(Number(seconds) || 0) * 1000;
    if (ends === s.ends || ends - this.now() < 5000 || ends - s.started > MAX_MINUTES * MIN) throw error(tr("Nieprawidłowy czas"));
    s.ends = ends;
    this.arm();
    this.changed();
    return s;
  }

  finish({ done = false } = {}) {
    const s = this.session;
    if (!s) return null;
    clearTimeout(this.timer);
    if (!done) this.countSleep(s);
    const ms = Math.max(0, Math.min(this.now(), s.ends) - s.started - s.slept);
    this.session = null;
    if (ms >= MIN) this.log.push({ at: s.started, ms });
    this.changed();
    const result = { session: s, ms, done, held: s.held };
    this.onEnd(result);
    return result;
  }

  mark(session, patch) {
    Object.assign(session, patch);
    if (session === this.session) this.save();
  }

  hold(notice) {
    const s = this.session;
    if (!s || notice.urgent || ALWAYS.has(notice.kind)) return false;
    if (s.waiting && /-wait$/.test(notice.kind || "")) return false;
    s.held = [...s.held, notice].slice(-MAX_HELD);
    this.changed();
    return true;
  }

  changed() {
    this.save();
    this.onChange(this.snapshot());
  }

  snapshot() {
    const s = this.session;
    return {
      session: s && { id: s.id, started: s.started, ends: s.ends, from: s.from, preset: s.preset, project: s.project, mute: s.mute, waiting: s.waiting, held: s.held.length },
      log: this.log.map(({ at, ms }) => ({ at, ms })),
    };
  }

  stop() {
    clearTimeout(this.timer);
    if (!this.session) return;
    this.countSleep(this.session);
    this.session.seen = this.now();
    this.save();
  }
}

module.exports = { FocusMode, MAX_MINUTES };
