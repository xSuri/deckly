"use strict";

const ADMIN_WIDGETS = new Set(["devservers", "projects", "claude", "codex"]);

const fs = require("fs");
const path = require("path");
const { hashPin } = require("./security");
const { tr } = require("./i18n");

const ROOT = path.join(__dirname, "..");
const INSTALLED = process.env.APP_HOST_MODE === "installed" && path.isAbsolute(process.env.APP_HOST_DATA || "");
const CONFIG_PATH = process.env.DECK_CONFIG
  ? path.resolve(process.env.DECK_CONFIG)
  : path.join(INSTALLED ? process.env.APP_HOST_DATA : ROOT, "config.json");
const DEFAULT_PATH = path.join(ROOT, "config.default.json");
const BACKUP_PATH = CONFIG_PATH.replace(/\.json$/i, "") + ".bak.json";
const SMARTHOME_PATH = CONFIG_PATH.replace(/\.json$/i, "") + ".smarthome.json";

function migrate(cfg) {
  let changed = false;
  cfg.settings = cfg.settings && typeof cfg.settings === "object" ? cfg.settings : {};
  if (typeof cfg.settings.pin === "string") {
    if (cfg.settings.pin) Object.assign(cfg.settings, hashPin(cfg.settings.pin));
    delete cfg.settings.pin;
    changed = true;
  }
  if (!Array.isArray(cfg.pages) || cfg.pages.length === 0) {
    cfg.pages = [{ id: "p-start", name: "Start", buttons: [] }];
    changed = true;
  }
  if (!Array.isArray(cfg.schedules)) {
    cfg.schedules = [];
    changed = true;
  }
  if (cfg.version !== 2) {
    cfg.version = 2;
    changed = true;
  }
  return changed;
}

function write(cfg, { backup = true } = {}) {
  if (backup && fs.existsSync(CONFIG_PATH)) {
    try {
      fs.copyFileSync(CONFIG_PATH, BACKUP_PATH);
    } catch {
    }
  }
  const tmp = `${CONFIG_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, CONFIG_PATH);
}

function load({ starter = (pages) => pages } = {}) {
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") {
      const broken = CONFIG_PATH.replace(/\.json$/i, "") + `.uszkodzony-${Date.now()}.json`;
      try {
        fs.copyFileSync(CONFIG_PATH, broken);
        console.warn(`   ${tr`Uwaga: config.json był uszkodzony. Kopia: ${path.basename(broken)}, startuję z domyślnym.`}`);
      } catch {
      }
    }
    cfg = JSON.parse(fs.readFileSync(DEFAULT_PATH, "utf8"));
    cfg.pages = starter(cfg.pages);
    migrate(cfg);
    write(cfg, { backup: false });
    return cfg;
  }
  if (migrate(cfg)) write(cfg);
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
          .map((b) => ({ ...b, action: redactAction(b.action) })),
      })),
    schedules: [],
  };
}

function guestButtons(cfg) {
  const allowed = new Set(guestPages(cfg));
  const map = new Map();
  for (const p of cfg.pages) if (allowed.has(p.id)) for (const b of p.buttons) map.set(b.id, b);
  return map;
}

module.exports = { load, write, publicConfig, guestConfig, guestButtons, migrate, CONFIG_PATH, SMARTHOME_PATH };
