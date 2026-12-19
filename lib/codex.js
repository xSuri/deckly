"use strict";

const fs = require("fs");
const path = require("path");
const { CodexLog, codexDir } = require("./codex-log");
const { whereWent } = require("./claude-tokens");

const EVERY_MS = 3000;
const ALIVE_MS = 20e3;
const INSTALLED_MS = 30e3;
const FRESH_MS = 60e3;
const SETTLE_MS = 3500;
const NO_COUNTS = { busy: 0, waiting: 0, idle: 0 };

class CodexAgents {
  constructor({ broadcast = () => {}, wanted = () => true, enabled = () => false, onEvent = () => {}, pids = async () => null, root = codexDir, dataDir = "", now = () => Date.now(), log } = {}) {
    Object.assign(this, { broadcast, wanted, enabled, onEvent, pids, now });
    this.root = typeof root === "function" ? root : () => root;
    this.log = log || new CodexLog({ root: this.root, cacheFile: dataDir ? path.join(dataDir, "codex-log.json") : "", now });
    this.sessions = [];
    this.prev = null;
    this.done = new Map();
    this.sent = "";
    this.alive = null;
    this.aliveAt = 0;
    this.found = { at: 0, v: false };
    this.pending = null;
    this.timer = null;
  }

  get installed() {
    const now = this.now();
    if (!this.found.at || now - this.found.at > INSTALLED_MS) {
      const has = (name) => fs.existsSync(path.join(this.root(), name));
      this.found = { at: now, v: has("sessions") || has("auth.json") || has("config.toml") };
    }
    return this.found.v;
  }

  get on() {
    return Boolean(this.enabled()) && this.installed;
  }

  start() {
    this.timer = setInterval(() => this.poll(), EVERY_MS);
    this.timer.unref?.();
    if (!this.enabled()) this.log.wipe();
    this.poll();
  }

  stop() {
    clearInterval(this.timer);
    this.log.save(true);
  }

  toggled() {
    this.found.at = 0;
    if (!this.on) {
      this.log.wipe();
      this.sessions = [];
      this.prev = null;
      this.done.clear();
      this.send();
    }
    return this.poll();
  }

  poll() {
    if (this.pending) return this.pending;
    if (!this.on || (this.prev && !this.wanted())) return Promise.resolve();
    this.pending = this.read()
      .catch(() => {})
      .finally(() => (this.pending = null));
    return this.pending;
  }

  async read() {
    await this.log.refresh();
    const locks = await this.log.locks();
    const now = this.now();
    let list = this.log.sessions({ locks, now });
    if (list.length && now - this.aliveAt >= ALIVE_MS) {
      const found = await this.pids(["codex"]).catch(() => null);
      this.alive = Array.isArray(found) ? found.length > 0 : null;
      this.aliveAt = now;
    }
    if (this.alive === false) list = list.filter((s) => now - s.lastAt < FRESH_MS);
    if (!this.on) return;
    this.update(list, now);
    this.send();
  }

  update(list, now = this.now()) {
    const prev = this.prev;
    const live = new Set(list.map((s) => s.key));
    for (const k of [...this.done.keys()]) if (!live.has(k)) this.done.delete(k);
    for (const s of list) {
      const was = prev?.get(s.key);
      if (s.status !== "idle") this.done.delete(s.key);
      if (s.status === "waiting" && was && was !== "waiting") this.onEvent({ kind: "waiting", session: s });
      else if (s.status === "idle" && was && was !== "idle") this.done.set(s.key, now);
      else if (this.done.has(s.key) && now - this.done.get(s.key) >= SETTLE_MS) {
        this.done.delete(s.key);
        this.onEvent({ kind: "done", session: s });
      }
    }
    this.prev = new Map(list.map((s) => [s.key, s.status]));
    this.sessions = list;
  }

  snapshot() {
    const on = this.on;
    const counts = { ...NO_COUNTS };
    for (const s of this.sessions) counts[s.status] += 1;
    const tokens = on ? this.log.tokens() : null;
    return {
      installed: this.installed,
      on,
      sessions: on ? this.sessions : [],
      counts: on ? counts : { ...NO_COUNTS },
      usage: on ? this.log.usage() : null,
      tokens,
      where: whereWent(null, tokens?.places),
    };
  }

  send() {
    const snap = this.snapshot();
    const j = JSON.stringify({ ...snap, tokens: snap.tokens && { ...snap.tokens, at: 0 } });
    if (j === this.sent) return;
    this.sent = j;
    this.broadcast({ type: "codex", ...snap });
  }
}

module.exports = { CodexAgents };
