"use strict";

const crypto = require("crypto");
const fs = require("fs");
const { tr, N, lang } = require("./i18n");

const REGIONS = {
  eu: { label: N("Europa Środkowa"), host: "openapi.tuyaeu.com" },
  "eu-w": { label: N("Europa Zachodnia"), host: "openapi-weaz.tuyaeu.com" },
  us: { label: N("Ameryka (zachód)"), host: "openapi.tuyaus.com" },
  "us-e": { label: N("Ameryka (wschód)"), host: "openapi-ueaz.tuyaus.com" },
  in: { label: N("Indie"), host: "openapi.tuyain.com" },
  cn: { label: N("Chiny"), host: "openapi.tuyacn.com" },
};

const SMART_OPS = ["toggle", "on", "off", "sleep", "brightness", "brighter", "dimmer", "color", "cycle", "white", "scene"];
const TIMEOUT_MS = 8000;
const DEVICES_TTL_MS = 30000;

const SWITCH_CODES = ["switch_led", "switch_1", "switch", "switch_2"];
const COUNTDOWN_CODES = ["countdown", "countdown_1"];
const CYCLE_HUES = [0, 30, 55, 120, 180, 220, 275, 320];
const HUE_NAMES = [N("czerwony"), N("pomarańczowy"), N("żółty"), N("zielony"), N("turkusowy"), N("niebieski"), N("fioletowy"), N("różowy")];

class TuyaError extends Error {
  constructor(message, { status = 502, code } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const sha256 = (s) => crypto.createHash("sha256").update(s, "utf8").digest("hex");
const hmacUpper = (s, key) => crypto.createHmac("sha256", key).update(s, "utf8").digest("hex").toUpperCase();

function signRequest({ clientId, secret, t, accessToken = "", nonce = "", method, body = "", signHeaders = "", url }) {
  const stringToSign = [method, sha256(body), signHeaders, url].join("\n");
  return hmacUpper(clientId + accessToken + String(t) + nonce + stringToSign, secret);
}

function signUrl(path, query = {}, encode = false) {
  const keys = Object.keys(query)
    .filter((k) => query[k] !== undefined && query[k] !== null && query[k] !== "")
    .sort();
  const val = (v) => (encode ? encodeURIComponent(String(v)) : String(v));
  return keys.length ? `${path}?${keys.map((k) => `${k}=${val(query[k])}`).join("&")}` : path;
}

function deviceCaps(status = [], fns = null) {
  const codes = new Map((Array.isArray(status) ? status : []).map((s) => [s?.code, s?.value]));
  const pick = (list) => list.find((c) => codes.has(c)) || null;
  const sw = SWITCH_CODES.find((c) => typeof codes.get(c) === "boolean") || null;
  const mode = codes.has("work_mode");
  let modes = mode ? ["white", "colour"] : [];
  const range = enumOf(fns?.get?.("work_mode"));
  if (range) modes = range.filter((m) => ["white", "colour", "scene", "music"].includes(m));
  return {
    switch: sw,
    bright: pick(["bright_value_v2", "bright_value"]),
    colour: pick(["colour_data_v2", "colour_data"]),
    temp: pick(["temp_value_v2", "temp_value"]),
    mode,
    modes,
    countdown: sw ? COUNTDOWN_CODES.find((c) => typeof codes.get(c) === "number" || fns?.has?.(c)) || null : null,
    on: sw ? Boolean(codes.get(sw)) : null,
  };
}

function enumOf(fn) {
  try {
    const v = typeof fn?.values === "string" ? JSON.parse(fn.values) : fn?.values;
    return Array.isArray(v?.range) ? v.range.map(String) : null;
  } catch {
    return null;
  }
}

const colourMax = (code, fns) => colourRanges(fns?.get?.(code), code);
const brightRange = (code, fns) => rangeOf(fns?.get?.(code), code === "bright_value_v2" ? { min: 10, max: 1000 } : { min: 25, max: 255 });

function levelOf(status, fns) {
  const caps = deviceCaps(status, fns);
  const val = (code) => (Array.isArray(status) ? status.find((s) => s?.code === code)?.value : undefined);
  const mode = caps.mode ? String(val("work_mode") || "") : "";
  if (caps.colour && (mode === "colour" || !caps.mode)) {
    const v = Number(parseColour(val(caps.colour))?.v);
    return Number.isFinite(v) ? Math.max(1, Math.min(100, Math.round((v / colourMax(caps.colour, fns).v) * 100))) : null;
  }
  if (caps.bright) {
    const rg = brightRange(caps.bright, fns);
    const b = Number(val(caps.bright));
    if (Number.isFinite(b)) return Math.max(1, Math.min(100, Math.round(((b - rg.min) / (rg.max - rg.min)) * 100)));
  }
  return null;
}

function minutesLabel(m) {
  if (m < 60) return tr`${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? tr`${h} godz. ${m % 60} min` : tr`${h} godz.`;
}

function hsvToHex(h, s, v) {
  const f = (n) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return "#" + [f(5), f(3), f(1)].map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, "0")).join("");
}

const mix = (a, b, t) => {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (p, sh) => (p >> sh) & 255;
  return "#" + [16, 8, 0].map((sh) => Math.round(ch(pa, sh) + (ch(pb, sh) - ch(pa, sh)) * t).toString(16).padStart(2, "0")).join("");
};

function deviceState(status = [], fns = null) {
  const caps = deviceCaps(status, fns);
  const val = (code) => (Array.isArray(status) ? status.find((s) => s?.code === code)?.value : undefined);
  const mode = caps.mode ? String(val("work_mode") || "") : "";
  const out = { on: caps.on, level: null, color: null, mode: mode || null };
  if (caps.colour && mode === "colour") {
    const c = parseColour(val(caps.colour));
    const rg = colourMax(caps.colour, fns);
    if (c && Number.isFinite(Number(c.h))) {
      const s = Math.min(1, (Number(c.s) || 0) / rg.s);
      const v = Math.min(1, (Number(c.v) || 0) / rg.v);
      out.level = Math.max(1, Math.round(v * 100));
      out.color = hsvToHex(Number(c.h) % 360, s, 1);
    }
  } else if (caps.bright) {
    const { min, max } = brightRange(caps.bright, fns);
    const b = Number(val(caps.bright));
    if (Number.isFinite(b)) out.level = Math.max(1, Math.min(100, Math.round(((b - min) / (max - min)) * 100)));
    const t = Number(val(caps.temp));
    const tMax = caps.temp === "temp_value_v2" ? 1000 : 255;
    out.color = mix("#ffb766", "#e8f1ff", Number.isFinite(t) ? Math.min(1, Math.max(0, t / tMax)) : 0.45);
  } else if (caps.colour && mode === "white") {
    out.color = mix("#ffb766", "#e8f1ff", 0.45);
  }
  return out;
}

function hexToHsv(hex) {
  const n = parseInt(String(hex).replace("#", ""), 16) || 0;
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  return { h: Math.round(h) % 360, s: max ? d / max : 0, v: max };
}

function rangeOf(fn, def) {
  try {
    const v = typeof fn?.values === "string" ? JSON.parse(fn.values) : fn?.values;
    if (Number.isFinite(v?.min) && Number.isFinite(v?.max) && v.max > v.min) return { min: v.min, max: v.max };
  } catch {
  }
  return def;
}

function colourRanges(fn, code) {
  const def = code === "colour_data_v2" ? 1000 : 255;
  try {
    const v = typeof fn?.values === "string" ? JSON.parse(fn.values) : fn?.values;
    return { s: Number(v?.s?.max) || def, v: Number(v?.v?.max) || def };
  } catch {
    return { s: def, v: def };
  }
}

const parseColour = (value) => {
  if (value && typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

function tuyaMessage(code, msg = "") {
  const m = String(msg).toLowerCase();
  if (code === 1004 || m.includes("sign invalid")) return tr("Tuya nie przyjęła kluczy. Sprawdź Access Secret i region");
  if (m.includes("clientid") || m.includes("client id")) return tr("Nieprawidłowy Access ID albo inny region (data center) niż w projekcie Tuya");
  if (m.includes("offline")) return tr("Urządzenie jest offline (sprawdź zasilanie i Wi-Fi)");
  if (m.includes("expire") && !m.includes("token")) return tr("Skończył się darmowy okres usługi IoT Core w projekcie Tuya. Przedłuż go (Cloud > Cloud Services > IoT Core > Extend Trial Period)");
  if (code === 1106 || m.includes("permission")) return tr("Brak uprawnień. Połącz konto Smart Life z projektem (Devices > Link App Account) i sprawdź region");
  if (m.includes("time")) return tr("Tuya nie przyjęła żądania, bo zegar się nie zgadza. Sprawdź zegar komputera");
  const what = String(msg || tr("nieznany błąd")).slice(0, 120);
  return code ? tr`Tuya: ${what} (kod ${code})` : `Tuya: ${what}`;
}

class TuyaCloud {
  constructor({ file, fetchImpl, baseUrl } = {}) {
    this.file = file;
    this.fetch = fetchImpl || ((...a) => fetch(...a));
    this.baseUrlOverride = baseUrl || null;
    this.creds = null;
    this.token = null;
    this.tokenP = null;
    this.offset = 0;
    this.cache = null;
    this.fnCache = new Map();
    this.load();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (raw?.accessId && raw?.accessSecret && REGIONS[raw.region]) this.creds = { accessId: raw.accessId, accessSecret: raw.accessSecret, region: raw.region };
    } catch {
      this.creds = null;
    }
  }

  get configured() {
    return Boolean(this.creds);
  }

  status() {
    const c = this.creds;
    return {
      configured: Boolean(c),
      region: c?.region || "eu",
      accessId: c ? `${c.accessId.slice(0, 4)}…${c.accessId.slice(-3)}` : "",
      regions: Object.entries(REGIONS).map(([value, r]) => ({ value, label: tr(r.label) })),
    };
  }

  baseUrl(creds = this.creds) {
    return this.baseUrlOverride || `https://${REGIONS[creds.region].host}`;
  }

  async raw(creds, method, path, { query, body, token = "" } = {}) {
    const t = Date.now() + this.offset;
    const url = signUrl(path, query);
    const payload = body === undefined ? "" : JSON.stringify(body);
    const sign = signRequest({ clientId: creds.accessId, secret: creds.accessSecret, t, accessToken: token, method, body: payload, url });
    const headers = { client_id: creds.accessId, sign, t: String(t), sign_method: "HMAC-SHA256" };
    if (token) headers.access_token = token;
    if (payload) headers["Content-Type"] = "application/json";
    let res;
    try {
      res = await this.fetch(this.baseUrl(creds) + signUrl(path, query, true), { method, headers, body: payload || undefined, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      throw new TuyaError(err?.name === "TimeoutError" ? tr("Chmura Tuya nie odpowiada (limit czasu)") : tr("Brak połączenia z chmurą Tuya (internet?)"), { status: 504 });
    }
    const data = await res.json().catch(() => null);
    if (!data) throw new TuyaError(tr`Chmura Tuya zwróciła błąd HTTP ${res.status}`);
    if (Number.isFinite(data.t)) this.offset = data.t - Date.now();
    return data;
  }

  async getToken(creds = this.creds, { force = false } = {}) {
    if (creds === this.creds && !force && this.token && this.token.expires > Date.now()) return this.token.access;
    if (creds === this.creds && this.tokenP) return this.tokenP;
    const p = (async () => {
      const data = await this.raw(creds, "GET", "/v1.0/token", { query: { grant_type: 1 } });
      if (!data.success || !data.result?.access_token) throw new TuyaError(tuyaMessage(data.code, data.msg), { status: 502, code: data.code });
      const ttl = Math.max(60, Number(data.result.expire_time) || 3600) * 1000;
      const tok = { access: data.result.access_token, expires: Date.now() + ttl - 60000 };
      if (creds === this.creds) this.token = tok;
      return tok.access;
    })();
    if (creds === this.creds) this.tokenP = p.finally(() => (this.tokenP = null));
    return p;
  }

  async request(method, path, opts = {}, creds = this.creds) {
    if (!creds) throw new TuyaError(tr("Smarthome nie jest połączony. Dodaj klucze Tuya w Ustawieniach"), { status: 409 });
    let token = await this.getToken(creds);
    let data = await this.raw(creds, method, path, { ...opts, token });
    if (!data.success && [1010, 1011, 1012].includes(data.code)) {
      token = await this.getToken(creds, { force: true });
      data = await this.raw(creds, method, path, { ...opts, token });
    }
    if (!data.success) throw new TuyaError(tuyaMessage(data.code, data.msg), { status: 502, code: data.code });
    return data.result;
  }

  async listDevices(creds = this.creds) {
    const out = [];
    let lastRowKey = "";
    for (let page = 0; page < 10; page++) {
      const r = await this.request("GET", "/v1.0/iot-01/associated-users/devices", { query: { size: 50, last_row_key: lastRowKey } }, creds);
      const list = (r?.devices || []).filter((d) => d?.id);
      const fnsOf = new Map();
      for (let i = 0; i < list.length; i += 4) {
        const part = list.slice(i, i + 4);
        const got = await Promise.all(part.map((d) => this.functions(String(d.id), creds)));
        part.forEach((d, j) => fnsOf.set(d.id, got[j]));
      }
      for (const d of list) {
        const fns = fnsOf.get(d.id);
        out.push({
          id: String(d.id),
          name: String(d.name || d.product_name || tr("Urządzenie")).slice(0, 80),
          category: String(d.category || "").slice(0, 16),
          product: String(d.product_name || "").slice(0, 80),
          online: Boolean(d.online),
          caps: deviceCaps(d.status, fns),
          state: deviceState(d.status, fns),
        });
      }
      if (!r?.has_more || !r.last_row_key) break;
      lastRowKey = r.last_row_key;
    }
    out.sort((a, b) => a.name.localeCompare(b.name, lang()));
    return out;
  }

  async devices({ refresh = false } = {}) {
    if (!refresh && this.cache && Date.now() - this.cache.at < DEVICES_TTL_MS) return this.cache.devices;
    const devices = await this.listDevices();
    this.cache = { at: Date.now(), devices };
    return devices;
  }

  async connect({ accessId, accessSecret, region }) {
    const id = String(accessId || "").trim();
    const secret = String(accessSecret || "").trim();
    const reg = String(region || "eu");
    if (!/^[A-Za-z0-9]{10,64}$/.test(id)) throw new TuyaError(tr("Access ID wygląda na niepoprawny (litery i cyfry, z platform.tuya.com)"), { status: 400 });
    if (!/^[A-Za-z0-9]{16,64}$/.test(secret)) throw new TuyaError(tr("Access Secret wygląda na niepoprawny (litery i cyfry, z platform.tuya.com)"), { status: 400 });
    if (!REGIONS[reg]) throw new TuyaError(tr("Nieznany region"), { status: 400 });
    const creds = { accessId: id, accessSecret: secret, region: reg };
    const devices = await this.listDevices(creds);
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ provider: "tuya", ...creds }, null, 2), { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, this.file);
    this.creds = creds;
    this.token = null;
    this.fnCache.clear();
    this.cache = { at: Date.now(), devices };
    return devices;
  }

  disconnect() {
    try {
      fs.unlinkSync(this.file);
    } catch {
    }
    this.creds = null;
    this.token = null;
    this.cache = null;
    this.fnCache.clear();
  }

  async deviceStatus(id) {
    return this.request("GET", `/v1.0/iot-03/devices/${encodeURIComponent(id)}/status`);
  }

  async functions(id, creds = this.creds) {
    const own = creds === this.creds;
    const hit = own ? this.fnCache.get(id) : null;
    if (hit && (hit.ok || Date.now() - hit.at < 600000)) return hit.map;
    let map = new Map();
    let ok = false;
    try {
      const r = await this.request("GET", `/v1.0/iot-03/devices/${encodeURIComponent(id)}/functions`, {}, creds);
      map = new Map((r?.functions || []).map((f) => [f.code, f]));
      ok = true;
    } catch {
    }
    if (own) this.fnCache.set(id, { map, ok, at: Date.now() });
    return map;
  }

  async send(id, commands) {
    await this.request("POST", `/v1.0/iot-03/devices/${encodeURIComponent(id)}/commands`, { body: { commands } });
    if (this.cache) this.cache.at = 0;
  }

  async run(action) {
    const { device, op } = action;
    const status = await this.deviceStatus(device);
    const fns = await this.functions(device);
    const caps = deviceCaps(status, fns);
    const value = (code) => (Array.isArray(status) ? status.find((s) => s.code === code)?.value : undefined);
    const name = action.name ? `${action.name}: ` : "";
    const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
    const mode = caps.mode ? String(value("work_mode") || "") : "";
    const inColour = Boolean(caps.colour) && (mode === "colour" || !caps.mode);

    if (op === "toggle" || op === "on" || op === "off") {
      if (!caps.switch) throw new TuyaError(tr("To urządzenie nie ma włącznika"), { status: 400 });
      const next = op === "toggle" ? !caps.on : op === "on";
      await this.send(device, [{ code: caps.switch, value: next }]);
      return `${name}${next ? tr("włączone") : tr("wyłączone")}`;
    }

    if (op === "sleep") {
      if (!caps.countdown) throw new TuyaError(tr("To urządzenie nie ma wyłącznika czasowego"), { status: 400 });
      if (!caps.on) return tr`${name}już wyłączone`;
      const minutes = clamp(Math.round(Number(action.minutes) || 30), 1, 1440);
      const rg = rangeOf(fns.get(caps.countdown), { min: 0, max: 86400 });
      await this.send(device, [{ code: caps.countdown, value: Math.min(rg.max, minutes * 60) }]);
      return tr`${name}wyłączy się za ${minutesLabel(minutes)}`;
    }

    const cmds = caps.switch ? [{ code: caps.switch, value: true }] : [];

    if (op === "brightness" || op === "brighter" || op === "dimmer") {
      let level;
      if (op === "brightness") level = clamp(Number(action.level) || 100, 1, 100);
      else {
        if (op === "dimmer" && caps.switch && !caps.on) return tr`${name}jest wyłączone`;
        const step = clamp(Math.round(Number(action.step) || 20), 5, 50);
        const cur = levelOf(status, fns) ?? 50;
        level = op === "dimmer" ? Math.max(1, cur - step) : caps.switch && !caps.on ? cur : Math.min(100, cur + step);
      }
      if (inColour || (caps.colour && !caps.bright)) {
        const rg = colourMax(caps.colour, fns);
        const cur = inColour ? parseColour(value(caps.colour)) || { h: 0, s: 0 } : { h: 0, s: 0 };
        if (!inColour && caps.mode) cmds.push({ code: "work_mode", value: "colour" });
        cmds.push({ code: caps.colour, value: { h: Number(cur.h) || 0, s: Number(cur.s) || 0, v: Math.max(1, Math.round((rg.v * level) / 100)) } });
      } else if (caps.bright) {
        const rg = brightRange(caps.bright, fns);
        cmds.push({ code: caps.bright, value: Math.round(rg.min + ((rg.max - rg.min) * level) / 100) });
      } else {
        throw new TuyaError(tr("To urządzenie nie ma regulacji jasności"), { status: 400 });
      }
      await this.send(device, cmds);
      return tr`${name}jasność ${level}%`;
    }

    if (op === "color" || op === "cycle") {
      if (!caps.colour) throw new TuyaError(tr("To urządzenie nie świeci w kolorze"), { status: 400 });
      const rg = colourMax(caps.colour, fns);
      let col;
      let text;
      if (op === "color") {
        const hsv = hexToHsv(action.color);
        const level = Number(action.level);
        const v = level >= 1 ? Math.max(1, Math.round((rg.v * Math.min(100, level)) / 100)) : Math.max(Math.round(rg.v * 0.02), Math.round(hsv.v * rg.v));
        col = { h: hsv.h, s: Math.round(hsv.s * rg.s), v };
        text = level >= 1 ? tr`kolor ustawiony, jasność ${Math.round(Math.min(100, level))}%` : tr("kolor ustawiony");
      } else {
        const cur = inColour && caps.on !== false ? parseColour(value(caps.colour)) : null;
        const h = Number(cur?.h);
        let i = 0;
        if (Number.isFinite(h)) {
          const dist = (x) => Math.min(Math.abs(x - h), 360 - Math.abs(x - h));
          const near = CYCLE_HUES.reduce((best, x, j) => (dist(x) < dist(CYCLE_HUES[best]) ? j : best), 0);
          i = (near + 1) % CYCLE_HUES.length;
        }
        const v = Number(cur?.v) > 0 ? Math.min(rg.v, Number(cur.v)) : rg.v;
        col = { h: CYCLE_HUES[i], s: rg.s, v };
        text = tr`kolor ${tr(HUE_NAMES[i])}`;
      }
      if (caps.mode) cmds.push({ code: "work_mode", value: "colour" });
      cmds.push({ code: caps.colour, value: col });
      await this.send(device, cmds);
      return `${name}${text}`;
    }

    if (op === "white" || op === "scene") {
      const want = op === "white" ? "white" : "scene";
      if (!caps.modes.includes(want)) throw new TuyaError(op === "white" ? tr("To urządzenie nie ma trybu białego światła") : tr("To urządzenie nie ma scen"), { status: 400 });
      cmds.push({ code: "work_mode", value: want });
      await this.send(device, cmds);
      return `${name}${op === "white" ? tr("światło białe") : tr("scena z aplikacji")}`;
    }

    throw new TuyaError(tr("Nieznane działanie"), { status: 400 });
  }
}

module.exports = { TuyaCloud, TuyaError, SMART_OPS, signRequest, signUrl, deviceCaps, deviceState, hexToHsv, hsvToHex };
