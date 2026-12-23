"use strict";

const { tr, lang } = require("./i18n");
const { readPrivate, writePrivate } = require("./private-file");
const { readText } = require("./outside");
const fs = require("fs");

const TIMEOUT_MS = 8000;
const TTL_MS = 10000;
const MAX_DEVICES = 300;
const MAX_BYTES = 20 * 1024 * 1024;
const HUES = [0, 30, 55, 120, 180, 220, 275, 320];
const HUE_NAMES = () => [tr("czerwony"), tr("pomarańczowy"), tr("żółty"), tr("zielony"), tr("turkusowy"), tr("niebieski"), tr("fioletowy"), tr("różowy")];
const COLOR_MODES = ["hs", "xy", "rgb", "rgbw", "rgbww"];
const KINDS = { light: "dj", switch: "cz", input_boolean: "kg", fan: "fs", cover: "cover", scene: "scene", script: "script" };
const KIND_NAMES = () => ({ light: tr("Światło"), switch: tr("Gniazdko albo włącznik"), input_boolean: tr("Przełącznik"), fan: tr("Wentylator"), cover: tr("Roleta albo brama"), scene: tr("Scena"), script: tr("Skrypt") });
const ID_RE = /^ha-(light|switch|input_boolean|fan|cover|scene|script)-([a-z0-9_]{1,200})$/;

class HomeError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

const isHomeId = (id) => ID_RE.test(String(id || ""));
const toId = (entity) => `ha-${entity.replace(".", "-")}`;
function toEntity(id) {
  const m = ID_RE.exec(String(id || ""));
  if (!m) throw new HomeError(tr("Nieprawidłowe urządzenie"), 400);
  return { domain: m[1], entity: `${m[1]}.${m[2]}` };
}

function homeUrl(value) {
  const raw = String(value ?? "").trim();
  let url;
  try {
    if (/^(?!https?:)[a-z]+:\/\//i.test(raw)) throw new Error("scheme");
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`);
  } catch {
    throw new HomeError(tr("Wpisz adres Home Assistant, np. http://homeassistant.local:8123"), 400);
  }
  if (!["http:", "https:"].includes(url.protocol) || !url.hostname || url.username || url.password) throw new HomeError(tr("Wpisz adres Home Assistant, np. http://homeassistant.local:8123"), 400);
  if (!/^https?:\/\//i.test(raw) && !url.port) url.port = "8123";
  return url.origin;
}

const hex = (rgb) => `#${rgb.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("")}`;

function warmth(kelvin) {
  const t = Math.min(1, Math.max(0, ((Number(kelvin) || 3500) - 2200) / 4300));
  const warm = [255, 183, 102];
  const cold = [232, 241, 255];
  return hex(warm.map((x, i) => x + (cold[i] - x) * t));
}

function capsOf(domain, attributes = {}, state = "") {
  const modes = Array.isArray(attributes.supported_color_modes) ? attributes.supported_color_modes : [];
  const light = domain === "light";
  const colour = light && modes.some((m) => COLOR_MODES.includes(m));
  const white = colour && (modes.includes("color_temp") || modes.includes("white"));
  const action = domain === "scene" || domain === "script";
  const cover = domain === "cover";
  return {
    switch: !action && !cover,
    bright: light && modes.some((m) => m !== "onoff" && m !== "unknown"),
    colour,
    modes: [...(white ? ["white"] : []), ...(colour ? ["colour"] : [])],
    countdown: false,
    cover,
    run: action,
    on: action ? null : cover ? state !== "closed" : state === "on",
  };
}

function readDevice(s, kinds = KIND_NAMES()) {
  const [domain] = String(s?.entity_id || "").split(".");
  if (!KINDS[domain] || !isHomeId(toId(s.entity_id))) return null;
  const a = s.attributes || {};
  const caps = capsOf(domain, a, s.state);
  const inColour = caps.colour && COLOR_MODES.includes(a.color_mode);
  const level = Number.isFinite(a.brightness) ? Math.max(1, Math.round((a.brightness / 255) * 100)) : null;
  const color = inColour && Array.isArray(a.rgb_color) ? hex(a.rgb_color) : domain === "light" ? warmth(a.color_temp_kelvin) : null;
  return {
    id: toId(s.entity_id),
    name: String(a.friendly_name || s.entity_id).slice(0, 80),
    category: KINDS[domain],
    product: kinds[domain],
    source: "ha",
    online: s.state !== "unavailable",
    caps,
    state: { on: caps.on, level, color, mode: inColour ? "colour" : caps.colour ? "white" : null },
  };
}

class HomeAssistant {
  constructor({ file = "", fetchImpl } = {}) {
    this.file = file;
    this.fetch = fetchImpl || ((...a) => fetch(...a));
    this.creds = null;
    this.cache = null;
    this.reading = null;
    const saved = file ? readPrivate(file) : null;
    if (saved?.url && saved.token) this.creds = { url: String(saved.url), token: String(saved.token) };
  }

  get configured() {
    return Boolean(this.creds);
  }

  status() {
    return { configured: this.configured, url: this.creds?.url || "" };
  }

  async ask(path, { method = "GET", body, creds = this.creds } = {}) {
    if (!creds) throw new HomeError(tr("Home Assistant nie jest połączony. Dodaj go w Ustawieniach"), 409);
    let res;
    try {
      res = await this.fetch(creds.url + path, { method, redirect: "manual", headers: { authorization: `Bearer ${creds.token}`, "content-type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      throw new HomeError(err?.name === "TimeoutError" ? tr("Home Assistant nie odpowiada (limit czasu)") : tr("Nie ma połączenia z Home Assistant. Sprawdź adres i czy jest włączony"), 504);
    }
    if (res.status === 401 || res.status === 403) throw new HomeError(tr("Home Assistant nie przyjął tokenu. Utwórz nowy i połącz się ponownie"));
    if (res.status === 404) throw new HomeError(tr("Pod tym adresem nie ma API Home Assistant"));
    if (res.status === 400) throw new HomeError(tr("Home Assistant nie zna tego urządzenia albo działania"));
    if (!res.ok) throw new HomeError(tr`Home Assistant zwrócił błąd HTTP ${res.status}`);
    try {
      return JSON.parse(await readText(res, MAX_BYTES));
    } catch (err) {
      if (err.code === "ETOOBIG") throw new HomeError(tr("Home Assistant przysłał za dużo danych"));
      if (err.name === "TimeoutError") throw new HomeError(tr("Home Assistant nie odpowiada (limit czasu)"), 504);
      throw new HomeError(tr("Pod tym adresem nie ma API Home Assistant"));
    }
  }

  async list(creds) {
    const states = await this.ask("/api/states", { creds });
    if (!Array.isArray(states)) throw new HomeError(tr("Pod tym adresem nie ma API Home Assistant"));
    const kinds = KIND_NAMES();
    const order = Object.values(KINDS);
    return states.map((s) => readDevice(s, kinds)).filter(Boolean).sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.name.localeCompare(b.name, lang())).slice(0, MAX_DEVICES);
  }

  async devices({ refresh = false } = {}) {
    if (!refresh && this.cache && Date.now() - this.cache.at < TTL_MS) return this.cache.devices;
    this.reading ||= this.list().finally(() => (this.reading = null));
    const devices = await this.reading;
    this.cache = { at: Date.now(), devices };
    return devices;
  }

  async connect({ url, token }) {
    const creds = { url: homeUrl(url), token: String(token || "").trim() };
    if (!/^[\w.~+/=-]{20,1000}$/.test(creds.token)) throw new HomeError(tr("Wklej cały token dostępu z profilu w Home Assistant"), 400);
    const devices = await this.list(creds);
    writePrivate(this.file, creds);
    this.creds = creds;
    this.cache = { at: Date.now(), devices };
    return devices;
  }

  disconnect() {
    try {
      fs.unlinkSync(this.file);
    } catch (err) {
      if (err.code !== "ENOENT") throw new HomeError(tr("Nie udało się usunąć tokenu z dysku"), 500);
    }
    this.creds = null;
    this.cache = null;
  }

  async call(domain, service, data) {
    await this.ask(`/api/services/${domain}/${service}`, { method: "POST", body: data });
    this.cache = null;
  }

  async run(action) {
    const { domain, entity } = toEntity(action.device);
    const { op } = action;
    const name = action.name ? `${action.name}: ` : "";
    const wrong = () => new HomeError(tr("To urządzenie nie obsługuje tego działania"), 400);
    if (domain === "scene" || domain === "script") {
      if (op !== "run") throw wrong();
      await this.call(domain, "turn_on", { entity_id: entity });
      return `${name}${tr("uruchomione")}`;
    }
    if (domain === "cover") {
      const service = { toggle: "toggle", open: "open_cover", close: "close_cover", stop: "stop_cover" }[op];
      if (!service) throw wrong();
      await this.call("cover", service, { entity_id: entity });
      return `${name}${{ toggle: tr("w ruchu"), open: tr("otwiera się"), close: tr("zamyka się"), stop: tr("zatrzymane") }[op]}`;
    }
    const now = await this.ask(`/api/states/${entity}`);
    if (now?.state === "unavailable") throw new HomeError(tr("Urządzenie jest offline (sprawdź zasilanie i Wi-Fi)"));
    const caps = capsOf(domain, now?.attributes, now?.state);
    if (["toggle", "on", "off"].includes(op)) {
      const next = op === "toggle" ? !caps.on : op === "on";
      await this.call(domain, next ? "turn_on" : "turn_off", { entity_id: entity });
      return `${name}${next ? tr("włączone") : tr("wyłączone")}`;
    }
    if (domain !== "light") throw wrong();
    const light = (data) => this.call("light", "turn_on", { entity_id: entity, ...data });
    const level = Math.round(((Number(now.attributes?.brightness) || 128) / 255) * 100);
    if (["brightness", "brighter", "dimmer"].includes(op)) {
      if (!caps.bright) throw new HomeError(tr("To urządzenie nie ma regulacji jasności"), 400);
      if (op === "dimmer" && !caps.on) return tr`${name}jest wyłączone`;
      const step = Number(action.step) || 20;
      if (op === "brighter" && !caps.on) {
        await light({});
        return `${name}${tr("włączone")}`;
      }
      const want = op === "brightness" ? Number(action.level) || 100 : op === "brighter" ? level + step : level - step;
      const pct = Math.min(100, Math.max(1, Math.round(want)));
      await light({ brightness_pct: pct });
      return tr`${name}jasność ${pct}%`;
    }
    if (op === "color" || op === "cycle") {
      if (!caps.colour) throw new HomeError(tr("To urządzenie nie świeci w kolorze"), 400);
      if (op === "color") {
        const n = parseInt(String(action.color).slice(1), 16) || 0;
        await light({ rgb_color: [(n >> 16) & 255, (n >> 8) & 255, n & 255], ...(action.level && { brightness_pct: action.level }) });
        return `${name}${action.level ? tr`kolor ustawiony, jasność ${action.level}%` : tr("kolor ustawiony")}`;
      }
      const h = caps.on && COLOR_MODES.includes(now.attributes?.color_mode) ? Number(now.attributes?.hs_color?.[0]) : NaN;
      const far = (x) => Math.min(Math.abs(x - h), 360 - Math.abs(x - h));
      const i = Number.isFinite(h) ? (HUES.reduce((best, x, j) => (far(x) < far(HUES[best]) ? j : best), 0) + 1) % HUES.length : 0;
      await light({ hs_color: [HUES[i], 100] });
      return `${name}${tr`kolor ${HUE_NAMES()[i]}`}`;
    }
    if (op === "white") {
      if (!caps.modes.includes("white")) throw new HomeError(tr("To urządzenie nie ma trybu białego światła"), 400);
      await light(now.attributes.supported_color_modes.includes("color_temp") ? { color_temp_kelvin: 3500 } : { white: Math.max(1, Math.round((level / 100) * 255)) });
      return `${name}${tr("światło białe")}`;
    }
    throw wrong();
  }
}

module.exports = { HomeAssistant, HomeError, isHomeId, homeUrl, readDevice };
