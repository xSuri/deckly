"use strict";

const fs = require("fs");
const net = require("net");
const path = require("path");
const { tr, N, relabeler } = require("./i18n");

const DEVICE_RE = /^d[a-z0-9]{10,24}$/;
const SCREEN_RE = /^\d{3,4}x\d{3,4}$/;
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
  restWork: "bool",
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

function baseFor(kind, ua) {
  const s = String(ua || "");
  if (/iPhone|iPod/i.test(s)) return "iPhone";
  if (/iPad/i.test(s) || (kind === "tablet" && /Macintosh/i.test(s))) return "iPad";
  if (/Android/i.test(s)) return kind === "phone" ? "Telefon z Androidem" : "Tablet z Androidem";
  if (kind === "phone") return "Telefon";
  if (kind === "tablet") return "Tablet";
  return /Macintosh|Mac OS X/i.test(s) ? "Mac" : "Komputer";
}

function defaultName(kind, mode, ua, local) {
  if (local && kind === "desktop") return mode === "window" ? tr("Okno Deckly") : tr("Przeglądarka na komputerze");
  const base = baseFor(kind, ua);
  return tr((mode === "app" && APP_NAMES[base]) || base);
}

function mobileBase(name) {
  const plain = shownName(name).replace(/ \d{1,2}$/, "");
  return Object.keys(APP_NAMES).find((base) => plain === tr(base) || plain === tr(APP_NAMES[base])) || "";
}

const untouched = (d) => !d.custom && !d.hidden.length && !d.pages.hidden.length && !d.pages.order && !d.pages.start;
const sameLook = (a, b) => Object.entries(a.prefs).every(([key, value]) => !Object.hasOwn(b.prefs, key) || b.prefs[key] === value);

function parseHello(header) {
  const list = String(header || "").split(",").map((s) => s.trim());
  const p = list.find((s) => s.startsWith("dev."));
  if (!p) return null;
  const [, id, kind, mode, screen] = p.split(".");
  if (!DEVICE_RE.test(id || "")) return null;
  return { id, kind: KINDS.includes(kind) ? kind : "desktop", mode: MODES.includes(mode) ? mode : "browser", ...(SCREEN_RE.test(screen || "") && { screen }) };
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
      base: Object.hasOwn(APP_NAMES, e.base) ? e.base : mobileBase(cleanName(e.name)),
      screen: SCREEN_RE.test(e.screen || "") ? e.screen : "",
      ip: net.isIP(String(e.ip || "")) ? e.ip : "",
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

  uniqueName(base, self = null) {
    const taken = new Set(this.list.filter((d) => d !== self).map((d) => d.name));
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

  twin({ kind, screen }, base, ip, guest) {
    if (kind === "desktop" || !screen || !ip) return null;
    const same = this.list.filter((d) => d.kind === kind && d.base === base && d.screen === screen && d.ip === ip && d.guest === guest);
    return same.sort((a, b) => Number(b.custom) - Number(a.custom) || b.seen - a.seen)[0] || null;
  }

  shortName(d) {
    if (!d.custom && d.base && mobileBase(d.name)) d.name = this.uniqueName(tr(d.base), d);
  }

  tidy(id, online = new Set()) {
    const d = this.get(id);
    if (!d || d.guest || !d.base || !d.screen || !d.ip || !Object.keys(d.prefs).length) return false;
    const spare = (x) => x !== d && !x.guest && x.kind === d.kind && x.base === d.base && !online.has(x.id) && (!x.ip || (x.ip === d.ip && x.screen === d.screen)) && untouched(x) && sameLook(x, d);
    const left = this.list.filter((x) => !spare(x));
    if (left.length === this.list.length) return false;
    this.list = left;
    this.shortName(d);
    this.trySave();
    return true;
  }

  touch(hello, { ua = "", local = false, guest = false, online = new Set(), ip = "" } = {}) {
    if (!hello) return null;
    const now = this.now();
    const base = hello.kind === "desktop" ? "" : baseFor(hello.kind, ua);
    const place = hello.screen && base && net.isIP(ip) ? { base, screen: hello.screen, ip } : { base };
    let d = this.get(hello.id);
    const twin = d ? null : this.twin(hello, base, ip, guest);
    if (twin) {
      this.shortName(twin);
      d = twin;
    }
    if (d) {
      d.seen = now;
      let changed = false;
      if (!guest || d.guest) {
        if (d.kind !== hello.kind) (d.kind = hello.kind), (changed = true);
        if (d.mode !== hello.mode) (d.mode = hello.mode), (changed = true);
        for (const [key, value] of Object.entries(place)) if (d[key] !== value) (d[key] = value), (changed = true);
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
      screen: "",
      ip: "",
      ...place,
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
