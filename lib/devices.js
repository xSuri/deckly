"use strict";

const fs = require("fs");
const path = require("path");
const { tr, N, relabeler } = require("./i18n");

const DEVICE_RE = /^d[a-z0-9]{10,24}$/;
const REF_RE = /^[\w-]{1,64}$/;
const KINDS = ["phone", "tablet", "desktop"];
const MODES = ["app", "browser", "window"];
const MAX_DEVICES = 40;
const MAX_GUEST_DEVICES = 8;
const NEW_PER_IP = 6;
const NEW_WINDOW_MS = 10 * 60e3;
const MAX_REFS = 600;
const MAX_PAGES = 30;
const SEEN_SAVE_MS = 5 * 60e3;

const PREFS = {
  theme: ["dark", "light", "auto"],
  accent: ["aurora", "sunset", "mint", "orchid", "ocean", "mono"],
  density: ["compact", "normal", "large"],
  labels: "bool",
  cols: [0, 4, 6, 8, 10, 12],
  fit: "bool",
  iconStyle: ["neon", "plate", "glyph"],
  bgImage: "bool",
  artColor: "bool",
  motion: ["full", "standard", "reduced"],
  haptics: "bool",
  sounds: "bool",
  holdConfirm: "bool",
  wakeLock: "bool",
  autoPage: "bool",
  playerIdle: [0, 60, 120, 300],
  restIdle: [0, 60, 120, 300, 600],
  strip: "bool",
  miniFloat: "bool",
  glow: ["soft", "normal", "strong"],
  sideMini: "bool",
};

const cleanName = (v) =>
  String(v ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);

function cleanPrefs(input, base = {}) {
  const out = { ...base };
  if (!input || typeof input !== "object") return out;
  for (const [key, rule] of Object.entries(PREFS)) {
    if (!Object.hasOwn(input, key)) continue;
    const v = input[key];
    if (v === null) delete out[key];
    else if (rule === "bool") {
      if (typeof v === "boolean") out[key] = v;
    } else if (rule.includes(v)) out[key] = v;
  }
  return out;
}

function cleanRefs(list, max = MAX_REFS) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const v of list) {
    if (typeof v !== "string" || !REF_RE.test(v) || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
    if (out.length >= max) break;
  }
  return out;
}

function cleanPages(input, base = { hidden: [], order: null, start: "" }) {
  const out = { hidden: [...(base.hidden || [])], order: base.order ? [...base.order] : null, start: base.start || "" };
  if (!input || typeof input !== "object") return out;
  if (Object.hasOwn(input, "hidden")) out.hidden = cleanRefs(input.hidden, MAX_PAGES);
  if (Object.hasOwn(input, "order")) out.order = input.order === null ? null : cleanRefs(input.order, MAX_PAGES);
  if (out.order && !out.order.length) out.order = null;
  if (Object.hasOwn(input, "start")) out.start = typeof input.start === "string" && REF_RE.test(input.start) ? input.start : "";
  return out;
}

const APP_NAMES = {
  iPhone: N("iPhone (aplikacja)"),
  iPad: N("iPad (aplikacja)"),
  "Telefon z Androidem": N("Telefon z Androidem (aplikacja)"),
  "Tablet z Androidem": N("Tablet z Androidem (aplikacja)"),
  Telefon: N("Telefon (aplikacja)"),
  Tablet: N("Tablet (aplikacja)"),
};
const relabel = relabeler([N("Okno Deckly"), N("Przeglądarka na komputerze"), N("Telefon z Androidem"), N("Tablet z Androidem"), N("Telefon"), N("Tablet"), N("Komputer"), N("Urządzenie"), ...Object.values(APP_NAMES)]);

function shownName(name) {
  const [, base, no] = /^(.*?)( \d{1,2})?$/.exec(name);
  return `${relabel(base)}${no || ""}`;
}

function defaultName(kind, mode, ua, local) {
  if (local && kind === "desktop") return mode === "window" ? tr("Okno Deckly") : tr("Przeglądarka na komputerze");
  const s = String(ua || "");
  let base;
  if (/iPhone|iPod/i.test(s)) base = "iPhone";
  else if (/iPad/i.test(s) || (kind === "tablet" && /Macintosh/i.test(s))) base = "iPad";
  else if (/Android/i.test(s)) base = kind === "phone" ? "Telefon z Androidem" : "Tablet z Androidem";
  else if (kind === "phone") base = "Telefon";
  else if (kind === "tablet") base = "Tablet";
  else if (/Macintosh|Mac OS X/i.test(s)) base = "Mac";
  else base = "Komputer";
  return tr((mode === "app" && APP_NAMES[base]) || base);
}

function parseHello(header) {
  const list = String(header || "").split(",").map((s) => s.trim());
  const p = list.find((s) => s.startsWith("dev."));
  if (!p) return null;
  const [, id, kind, mode] = p.split(".");
  if (!DEVICE_RE.test(id || "")) return null;
  return { id, kind: KINDS.includes(kind) ? kind : "desktop", mode: MODES.includes(mode) ? mode : "browser" };
}

class DeviceStore {
  constructor({ dir = "", now = () => Date.now() } = {}) {
    this.file = dir ? path.join(dir, "devices.json") : "";
    this.now = now;
    this.list = this.load();
    this.seenTimer = null;
    this.fresh = new Map();
  }

  load() {
    if (!this.file) return [];
    try {
      const d = JSON.parse(fs.readFileSync(this.file, "utf8"));
      const out = [];
      for (const e of Array.isArray(d?.devices) ? d.devices : []) {
        const item = this.clean(e);
        if (item && !out.some((x) => x.id === item.id)) out.push(item);
      }
      return out.slice(0, MAX_DEVICES);
    } catch {
      return [];
    }
  }

  clean(e) {
    if (!e || typeof e !== "object" || !DEVICE_RE.test(e.id || "")) return null;
    const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : 0);
    return {
      id: e.id,
      name: cleanName(e.name) || tr("Urządzenie"),
      kind: KINDS.includes(e.kind) ? e.kind : "desktop",
      mode: MODES.includes(e.mode) ? e.mode : "browser",
      created: num(e.created),
      seen: num(e.seen),
      prefs: cleanPrefs(e.prefs),
      pages: cleanPages(e.pages),
      hidden: cleanRefs(e.hidden),
      guest: e.guest === true,
      custom: e.custom === true,
    };
  }

  save() {
    if (!this.file) return;
    clearTimeout(this.seenTimer);
    this.seenTimer = null;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, devices: this.list }), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  saveSoon() {
    if (this.seenTimer || !this.file) return;
    this.seenTimer = setTimeout(() => {
      this.seenTimer = null;
      try {
        this.save();
      } catch {
      }
    }, SEEN_SAVE_MS);
    this.seenTimer.unref?.();
  }

  flush() {
    if (!this.seenTimer) return;
    try {
      this.save();
    } catch {
    }
  }

  get(id) {
    return this.list.find((d) => d.id === id) || null;
  }

  uniqueName(base) {
    const taken = new Set(this.list.map((d) => d.name));
    if (!taken.has(base)) return base;
    for (let i = 2; i < 100; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`;
    return base;
  }

  victim(online, filter) {
    const free = this.list.filter((d) => !online.has(d.id) && filter(d)).sort((a, b) => Number(a.custom) - Number(b.custom) || a.seen - b.seen);
    return free[0] || null;
  }

  allowNew(ip, now) {
    const key = ip || "-";
    const recent = (this.fresh.get(key) || []).filter((t) => now - t < NEW_WINDOW_MS);
    if (recent.length >= NEW_PER_IP) {
      this.fresh.set(key, recent);
      return false;
    }
    recent.push(now);
    this.fresh.set(key, recent);
    if (this.fresh.size > 200) for (const [k, list] of this.fresh) if (!list.some((t) => now - t < NEW_WINDOW_MS)) this.fresh.delete(k);
    return true;
  }

  touch(hello, { ua = "", local = false, guest = false, online = new Set(), ip = "" } = {}) {
    if (!hello) return null;
    const now = this.now();
    let d = this.get(hello.id);
    if (d) {
      d.seen = now;
      let changed = false;
      if (!guest || d.guest) {
        if (d.kind !== hello.kind) (d.kind = hello.kind), (changed = true);
        if (d.mode !== hello.mode) (d.mode = hello.mode), (changed = true);
      }
      if (changed) this.trySave();
      else this.saveSoon();
      return { device: d, created: false };
    }
    if (!this.allowNew(ip, now)) return null;
    const drop = (x) => (this.list = this.list.filter((y) => y !== x));
    if (guest && this.list.filter((x) => x.guest).length >= MAX_GUEST_DEVICES) {
      const v = this.victim(online, (x) => x.guest && !x.custom);
      if (!v) return null;
      drop(v);
    }
    if (this.list.length >= MAX_DEVICES) {
      const v = guest ? this.victim(online, (x) => x.guest && !x.custom) : this.victim(online, (x) => x.guest) || this.victim(online, () => true);
      if (!v) return null;
      drop(v);
    }
    d = {
      id: hello.id,
      name: this.uniqueName(defaultName(hello.kind, hello.mode, ua, local)),
      kind: hello.kind,
      mode: hello.mode,
      created: now,
      seen: now,
      prefs: {},
      pages: { hidden: [], order: null, start: "" },
      hidden: [],
      guest,
      custom: false,
    };
    this.list.push(d);
    this.trySave();
    return { device: d, created: true };
  }

  trySave() {
    try {
      this.save();
    } catch {
    }
  }

  update(id, body = {}, { pageIds = null, buttonIds = null } = {}) {
    const d = this.get(id);
    if (!d) return null;
    if (body.reset === true) {
      d.prefs = {};
      d.pages = { hidden: [], order: null, start: "" };
      d.hidden = [];
      d.custom = false;
    }
    if (["name", "pages", "hidden"].some((k) => Object.hasOwn(body, k)) || (d.guest && Object.hasOwn(body, "prefs"))) d.custom = true;
    if (Object.hasOwn(body, "name")) {
      const name = cleanName(body.name);
      if (name) d.name = name;
    }
    if (Object.hasOwn(body, "prefs")) d.prefs = cleanPrefs(body.prefs, d.prefs);
    if (Object.hasOwn(body, "pages")) d.pages = cleanPages(body.pages, d.pages);
    if (Object.hasOwn(body, "hidden")) d.hidden = cleanRefs(body.hidden);
    if (pageIds) {
      const has = (x) => pageIds.has(x);
      d.pages.hidden = d.pages.hidden.filter(has);
      if (d.pages.order) d.pages.order = d.pages.order.filter(has);
      if (d.pages.order && !d.pages.order.length) d.pages.order = null;
      if (d.pages.start && !has(d.pages.start)) d.pages.start = "";
      if (pageIds.size && d.pages.hidden.length >= pageIds.size) d.pages.hidden = d.pages.hidden.slice(0, pageIds.size - 1);
    }
    if (buttonIds) d.hidden = d.hidden.filter((x) => buttonIds.has(x));
    this.save();
    return d;
  }

  remove(id) {
    const before = this.list.length;
    this.list = this.list.filter((d) => d.id !== id);
    if (this.list.length === before) return false;
    this.save();
    return true;
  }

  view(d, online = false) {
    if (!d) return null;
    return { id: d.id, name: shownName(d.name), kind: d.kind, mode: d.mode, created: d.created, seen: d.seen, online, guest: d.guest, prefs: { ...d.prefs }, pages: { ...d.pages, hidden: [...d.pages.hidden], order: d.pages.order ? [...d.pages.order] : null }, hidden: [...d.hidden] };
  }
}

module.exports = { DeviceStore, parseHello, cleanPrefs, shownName, PREFS, DEVICE_RE };
