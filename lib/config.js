"use strict";

const ADMIN_WIDGETS = new Set(["devservers", "projects", "claude", "codex", "github", "focus", "sites", "calendar", "worktime"]);

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { hashPin } = require("./security");
const { tr } = require("./i18n");
const { Backups } = require("./backups");

const ROOT = path.join(__dirname, "..");
const INSTALLED = process.env.APP_HOST_MODE === "installed" && path.isAbsolute(process.env.APP_HOST_DATA || "");
const CONFIG_PATH = process.env.DECK_CONFIG
  ? path.resolve(process.env.DECK_CONFIG)
  : path.join(INSTALLED ? process.env.APP_HOST_DATA : ROOT, "config.json");
const DEFAULT_PATH = path.join(ROOT, "config.default.json");
const BACKUP_PATH = CONFIG_PATH.replace(/\.json$/i, "") + ".bak.json";
const BUSY = new Set(["EBUSY", "EPERM", "EACCES", "EMFILE", "ENFILE"]);
const READ_TRIES = 12;
const WRITE_TRIES = 5;
const SMARTHOME_PATH = CONFIG_PATH.replace(/\.json$/i, "") + ".smarthome.json";

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

let recovered = null;
const recovery = () => recovered;

function patiently(work, tries, waitMs) {
  for (let left = tries; ; left--) {
    try {
      return work();
    } catch (err) {
      if (!BUSY.has(err.code) || left <= 1) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs);
    }
  }
}

function readable(file) {
  const text = patiently(() => fs.readFileSync(file, "utf8"), READ_TRIES, 250);
  try {
    const cfg = JSON.parse(text.replace(/^\uFEFF/, ""));
    return isObject(cfg) && (Array.isArray(cfg.pages) || isObject(cfg.settings)) ? cfg : null;
  } catch {
    return null;
  }
}

const isText = (value) => typeof value === "string";

function dropStrangers(cfg, key, isButton) {
  const before = JSON.stringify(cfg[key]);
  cfg[key] = (Array.isArray(cfg[key]) ? cfg[key] : []).filter(isObject);
  for (const item of cfg[key]) item.buttons = (Array.isArray(item.buttons) ? item.buttons : []).filter(isButton);
  return JSON.stringify(cfg[key]) !== before;
}

function migrate(cfg) {
  let changed = false;
  cfg.settings = isObject(cfg.settings) ? cfg.settings : {};
  if (typeof cfg.settings.pin === "string") {
    if (cfg.settings.pin) Object.assign(cfg.settings, hashPin(cfg.settings.pin));
    delete cfg.settings.pin;
    changed = true;
  }
  if (dropStrangers(cfg, "pages", isObject)) changed = true;
  if (dropStrangers(cfg, "schedules", isText)) changed = true;
  if (cfg.pages.length === 0) {
    cfg.pages = [{ id: "p-start", name: "Start", buttons: [] }];
    changed = true;
  }
  if (cfg.version !== 2) {
    cfg.version = 2;
    changed = true;
  }
  return changed;
}

function writeWhole(file, text) {
  const tmp = `${file}.tmp`;
  const fd = fs.openSync(tmp, "w", 0o600);
  try {
    fs.writeFileSync(fd, text, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  patiently(() => fs.renameSync(tmp, file), WRITE_TRIES, 60);
}

const backups = new Backups({ dir: CONFIG_PATH.replace(/\.json$/i, "") + "-backups", write: writeWhole });

const pins = (cfg) => [cfg.settings?.pinHash || "", cfg.settings?.guest?.pinHash || ""].join();

function copyToBackup() {
  try {
    const saved = readable(CONFIG_PATH);
    if (saved) fs.copyFileSync(CONFIG_PATH, BACKUP_PATH);
    return saved;
  } catch {
    return null;
  }
}

function write(cfg, { backup = true } = {}) {
  const before = backup ? copyToBackup() : null;
  writeWhole(CONFIG_PATH, JSON.stringify(cfg, null, 2));
  if (before && pins(before) !== pins(cfg)) copyToBackup();
}

function keepDamaged(file) {
  const copy = file.replace(/\.json$/i, "") + `.uszkodzony-${Date.now()}.json`;
  try {
    fs.copyFileSync(file, copy);
    return path.basename(copy);
  } catch {
    return "";
  }
}

function fromBackup() {
  try {
    const cfg = readable(BACKUP_PATH);
    return cfg && { cfg, at: fs.statSync(BACKUP_PATH).mtimeMs };
  } catch {
    return null;
  }
}

function starterConfig(starter) {
  const cfg = JSON.parse(fs.readFileSync(DEFAULT_PATH, "utf8"));
  cfg.pages = starter(cfg.pages);
  return cfg;
}

function load({ starter = (pages) => pages } = {}) {
  recovered = null;
  let cfg = null;
  let missing = false;
  try {
    cfg = readable(CONFIG_PATH);
  } catch (err) {
    if (err.code !== "ENOENT") throw new Error(tr`Nie mogę odczytać ustawień z ${CONFIG_PATH}: ${err.message}`);
    missing = true;
  }
  if (cfg) {
    if (migrate(cfg)) write(cfg);
    return cfg;
  }
  if (!missing) {
    const damaged = keepDamaged(CONFIG_PATH);
    const backup = fromBackup();
    const older = backup ? null : backups.latest();
    if (backup) cfg = backup.cfg;
    else keepDamaged(BACKUP_PATH);
    if (older) cfg = older.data;
    recovered = backup ? { from: "backup", at: backup.at, damaged } : older ? { from: "dated", at: older.at, damaged } : { from: "defaults", damaged };
  }
  cfg ||= starterConfig(starter);
  migrate(cfg);
  write(cfg, { backup: false });
  return cfg;
}

function publicConfig(cfg) {
  const { pinHash, pinSalt, guest, ...settings } = cfg.settings || {};
  const out = { ...settings, pinSet: Boolean(pinHash) };
  if (guest?.pinHash) out.guest = { enabled: true, pages: guestPages(cfg) };
  return {
    version: cfg.version,
    settings: out,
    pages: cfg.pages,
    schedules: cfg.schedules || [],
  };
}

function guestPages(cfg) {
  const ids = new Set(cfg.pages.map((p) => p.id));
  const list = (cfg.settings?.guest?.pages || []).filter((id) => ids.has(id));
  return list.length ? list : cfg.pages[0] ? [cfg.pages[0].id] : [];
}

function redactAction(a) {
  if (!a || typeof a !== "object") return a;
  if (a.type === "ps") return { type: "ps", command: "" };
  if (a.type === "task") return { type: "task", command: "" };
  if (a.type === "terminal") return { type: "terminal", shell: a.shell, window: a.window };
  if (a.type === "text") return { type: "text", text: "" };
  if (a.type === "open") return { type: "open", target: a.target };
  if (a.type === "macro") return { type: "macro", steps: (a.steps || []).map((s) => ({ delay: s.delay, action: redactAction(s.action) })) };
  return a;
}

function guestConfig(cfg) {
  const allowed = new Set(guestPages(cfg));
  return {
    version: cfg.version,
    settings: { name: cfg.settings?.name || "Deckly", pinSet: true, onboarded: true },
    pages: cfg.pages
      .filter((p) => allowed.has(p.id))
      .map(({ apps, ...p }) => ({
        ...p,
        buttons: p.buttons
          .filter((b) => !(b.action?.type === "page" && !allowed.has(b.action.page)) && b.action?.type !== "tool" && !(b.action?.type === "widget" && ADMIN_WIDGETS.has(b.action.widget)))
          .filter((b) => !b.action?.ask || b.action.type === "timer")
          .map(({ hold, ...b }) => ({ ...b, action: redactAction(b.action) })),
      })),
    schedules: [],
  };
}

function revision(cfg, role = "admin") {
  const { name, onboarded, claude } = cfg.settings || {};
  const schedules = (cfg.schedules || []).map(({ lastRun, lastKey, since, ...s }) => s);
  const view = role === "guest" ? guestConfig(cfg) : { name, onboarded, claude, pages: cfg.pages, schedules };
  return crypto.createHash("sha256").update(JSON.stringify(view)).digest("hex").slice(0, 16);
}

function guestButtons(cfg) {
  const allowed = new Set(guestPages(cfg));
  const map = new Map();
  for (const p of cfg.pages) if (allowed.has(p.id)) for (const b of p.buttons) map.set(b.id, b);
  return map;
}

module.exports = { load, write, recovery, revision, publicConfig, guestConfig, guestButtons, migrate, backups, CONFIG_PATH, SMARTHOME_PATH };
