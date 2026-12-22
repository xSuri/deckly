"use strict";

const fs = require("fs");
const path = require("path");

const KEEP = { day: 14, manual: 10, before: 5 };
const NAME_RE = /^(\d{13})-(day|manual|before)\.json$/;

const dayOf = (ms) => new Date(ms).toDateString();

function layoutOf(cfg) {
  const { name, textsLang, onboarded, seeded } = cfg.settings || {};
  return { version: 2, settings: { name, textsLang, onboarded, seeded }, pages: cfg.pages, schedules: cfg.schedules || [] };
}

function essence({ settings, pages, schedules }) {
  return JSON.stringify([settings?.name, pages, (schedules || []).map(({ lastRun, lastKey, since, ...s }) => s)]);
}

class Backups {
  constructor({ dir, write, now = Date.now }) {
    this.dir = dir;
    this.write = write;
    this.now = now;
  }

  files() {
    let names = [];
    try {
      names = fs.readdirSync(this.dir);
    } catch {
      return [];
    }
    return names
      .map((name) => NAME_RE.exec(name))
      .filter(Boolean)
      .map(([name, at, kind]) => ({ id: name.slice(0, -5), at: Number(at), kind }))
      .sort((a, b) => b.at - a.at);
  }

  read(id) {
    const known = this.files().find((f) => f.id === id);
    if (!known) return null;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(this.dir, `${known.id}.json`), "utf8"));
      return Array.isArray(data?.pages) && data.pages.length ? { ...known, data } : null;
    } catch {
      return null;
    }
  }

  latest(kind) {
    for (const f of this.files()) {
      const copy = (!kind || f.kind === kind) && this.read(f.id);
      if (copy) return copy;
    }
    return null;
  }

  list() {
    return this.files().flatMap((f) => {
      const copy = this.read(f.id);
      if (!copy) return [];
      const { pages, schedules } = copy.data;
      return [{ ...f, pages: pages.length, buttons: pages.reduce((n, p) => n + (p.buttons?.length || 0), 0), schedules: schedules?.length || 0 }];
    });
  }

  save(cfg, kind) {
    const layout = layoutOf(cfg);
    const last = this.latest(kind);
    if (last && essence(last.data) === essence(layout)) return { id: last.id, created: false };
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const taken = new Set(this.files().map((f) => f.at));
    let at = this.now();
    while (taken.has(at)) at += 1;
    const id = `${at}-${kind}`;
    this.write(path.join(this.dir, `${id}.json`), JSON.stringify(layout, null, 2));
    this.trim(kind);
    return { id, created: true };
  }

  daily(cfg) {
    const today = dayOf(this.now());
    if (this.files().some((f) => f.kind === "day" && dayOf(f.at) === today)) return null;
    const last = this.latest();
    if (last && essence(last.data) === essence(layoutOf(cfg))) return null;
    return this.save(cfg, "day");
  }

  trim(kind) {
    for (const f of this.files().filter((x) => x.kind === kind).slice(KEEP[kind])) {
      try {
        fs.rmSync(path.join(this.dir, `${f.id}.json`), { force: true });
      } catch {
      }
    }
  }
}

module.exports = { Backups, layoutOf, KEEP };
