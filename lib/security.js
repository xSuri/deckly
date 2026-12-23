"use strict";

const crypto = require("crypto");
const os = require("os");

function hashPin(pin, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.createHash("sha256").update(`${salt}:${pin}`).digest("hex");
  return { pinSalt: salt, pinHash: hash };
}

function pinRequired(settings) {
  return Boolean(settings && settings.pinHash);
}

function sameHash(pin, salt, hash) {
  const { pinHash } = hashPin(String(pin ?? ""), salt);
  const a = Buffer.from(pinHash, "hex");
  const b = Buffer.from(String(hash || ""), "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyPin(pin, settings) {
  if (!pinRequired(settings)) return true;
  return sameHash(pin, settings.pinSalt, settings.pinHash);
}

function guestEnabled(settings) {
  return pinRequired(settings) && Boolean(settings.guest?.pinHash);
}

function roleFor(pin, settings) {
  if (!pinRequired(settings)) return "admin";
  if (pin === undefined || pin === null) return null;
  const admin = sameHash(pin, settings.pinSalt, settings.pinHash);
  const guest = guestEnabled(settings) && sameHash(pin, settings.guest.pinSalt, settings.guest.pinHash);
  return admin ? "admin" : guest ? "guest" : null;
}

class AuthLimiter {
  constructor({ freeAttempts = 5, baseMs = 30000, maxMs = 15 * 60000 } = {}) {
    this.free = freeAttempts;
    this.base = baseMs;
    this.max = maxMs;
    this.map = new Map();
  }

  retryAfter(ip) {
    const e = this.map.get(ip);
    if (!e || e.until <= Date.now()) return 0;
    return Math.ceil((e.until - Date.now()) / 1000);
  }

  fail(ip) {
    const e = this.map.get(ip) || { fails: 0, until: 0 };
    e.fails += 1;
    if (e.fails >= this.free) {
      const level = e.fails - this.free;
      e.until = Date.now() + Math.min(this.max, this.base * 2 ** level);
    }
    this.map.set(ip, e);
    return this.retryAfter(ip);
  }

  success(ip) {
    this.map.delete(ip);
  }
}

class RateLimiter {
  constructor({ capacity = 40, refillPerSec = 15 } = {}) {
    this.capacity = capacity;
    this.refill = refillPerSec;
    this.map = new Map();
  }

  take(ip) {
    const now = Date.now();
    const b = this.map.get(ip) || { tokens: this.capacity, at: now };
    b.tokens = Math.min(this.capacity, b.tokens + ((now - b.at) / 1000) * this.refill);
    b.at = now;
    const ok = b.tokens >= 1;
    if (ok) b.tokens -= 1;
    this.map.set(ip, b);
    if (this.map.size > 500) this.map.clear();
    return ok;
  }
}

let hostCache = { at: 0, set: null, key: "" };

function machineHosts(extra = []) {
  const key = extra.join(",");
  if (hostCache.set && Date.now() - hostCache.at < 10000 && hostCache.key === key) return hostCache.set;
  const set = new Set(["localhost", "127.0.0.1", "::1"]);
  const name = os.hostname().toLowerCase();
  set.add(name);
  set.add(`${name}.local`);
  set.add(`${name}.lan`);
  set.add(`${name}.home`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list || []) set.add(iface.address.toLowerCase().replace(/%.*$/, ""));
  }
  for (const h of extra) set.add(String(h).toLowerCase());
  hostCache = { at: Date.now(), set, key };
  return set;
}

function hostnameOf(hostHeader) {
  const h = String(hostHeader || "").trim().toLowerCase();
  if (!h) return "";
  if (h.startsWith("[")) return h.slice(1, h.indexOf("]"));
  const i = h.lastIndexOf(":");
  return i > -1 && h.indexOf(":") === i ? h.slice(0, i) : h;
}

function hostAllowed(hostHeader, extra = []) {
  const name = hostnameOf(hostHeader);
  return Boolean(name) && machineHosts(extra).has(name);
}

function originAllowed(originHeader, hostHeader) {
  if (originHeader === undefined) return true;
  try {
    const u = new URL(String(originHeader));
    return u.host.toLowerCase() === String(hostHeader || "").toLowerCase();
  } catch {
    return false;
  }
}

const plainIp = (address) => String(address || "").replace(/^::ffff:/, "");
const clientIp = (req) => plainIp(req.socket?.remoteAddress);

function sameComputer(req) {
  if (req.headers?.["x-forwarded-for"] || req.headers?.forwarded) return false;
  const from = clientIp(req);
  return from === "127.0.0.1" || from === "::1" || (from !== "" && from === plainIp(req.socket?.localAddress));
}

const waitsForPin = (req, settings) => !pinRequired(settings) && !sameComputer(req);

function pinFromProtocols(header) {
  const list = String(header || "").split(",").map((s) => s.trim());
  const p = list.find((s) => s.startsWith("pin."));
  if (!p) return "";
  try {
    return Buffer.from(p.slice(4), "base64url").toString("utf8");
  } catch {
    return "";
  }
}

function guestMessage(msg, mine) {
  switch (msg.type) {
    case "executed": {
      if (!msg.entry?.buttonId || !mine().has(msg.entry.buttonId)) return null;
      const { result, error, ...entry } = msg.entry;
      return { type: "executed", entry };
    }
    case "progress":
      return msg.buttonId && mine().has(msg.buttonId) ? msg : null;
    case "task":
      return mine().has(msg.task?.id) ? msg : null;
    case "running": {
      const own = mine();
      return { type: "running", ids: (msg.ids || []).filter((id) => own.has(id)) };
    }
    case "history-cleared":
    case "config":
    case "clients":
    case "focus":
    case "presets":
    case "services":
    case "notify":
    case "claude":
    case "codex":
    case "github":
    case "sites":
    case "calendar":
    case "worktime":
    case "focus-mode":
    case "focus-done":
    case "bar-agent":
      return null;
    default:
      return msg;
  }
}

module.exports = {
  guestMessage,
  hashPin,
  verifyPin,
  pinRequired,
  roleFor,
  AuthLimiter,
  RateLimiter,
  hostAllowed,
  originAllowed,
  clientIp,
  sameComputer,
  waitsForPin,
  pinFromProtocols,
};
