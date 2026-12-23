"use strict";

const { VK, normalizeCombo } = require("./keys");
const { askNames } = require("./ask");
const { tr } = require("./i18n");
const { MAX_MINUTES } = require("./focus");
const { isHomeId } = require("./homeassistant");

const LIMITS = {
  pages: 30,
  buttonsPerPage: 120,
  schedules: 100,
  macroSteps: 25,
  macroTotalDelayMs: 120000,
  stepDelayMs: 30000,
  pageApps: 12,
  panelName: 40,
};

const COLORS = ["cyan", "blue", "violet", "pink", "rose", "orange", "gold", "lime", "green", "slate"];
const SIZE_RE = /^[1-6]x[1-6]$/;
const SIZES = ["1x1", "2x1", "1x2", "2x2"];
const MEDIA_KEYS = ["playpause", "pause", "next", "prev", "stop", "shuffle", "repeat", "seek"];
const VOLUME_KEYS = ["up", "down", "mute", "set"];
const SYSTEM_KEYS = [
  "lock", "displayoff", "sleep", "emptybin", "restart", "shutdown", "abort",
  "dnsflush", "explorer", "wslstop", "power-high", "power-balanced", "power-saver",
  "audiofix", "dockerfix", "wslfix",
];
const ADMIN_SYSTEM_KEYS = { audiofix: "audio", dockerfix: "docker", wslfix: "wsl" };
const FAN_PROFILES = ["auto", "quiet", "balanced", "full", "custom"];
const WIDGETS = ["nowplaying", "volume", "clock", "stats", "mixer", "timer", "devservers", "projects", "claude", "codex", "github", "focus", "sites", "calendar", "worktime"];
const ACTION_TYPES = ["open", "media", "volume", "hotkey", "text", "ps", "terminal", "system", "macro", "page", "widget", "smart", "audio", "timer", "tool", "fans", "service", "task", "layout", "focus"];
const NOT_A_STEP = ["macro", "task", "focus"];
const PLACES = ["left", "right", "top", "bottom", "center", "max", "next", "min"];
const SERVICE_NAMES = ["postgres"];
const SERVICE_OPS = ["toggle", "start", "stop", "restart"];
const TERM_SHELLS = ["auto", "pwsh", "powershell", "cmd", "bash", "zsh", "fish"];
const TERM_WINDOWS = ["tab", "window", "console"];
const SMART_OPS = ["toggle", "on", "off", "sleep", "brightness", "brighter", "dimmer", "color", "cycle", "white", "scene", "run", "open", "close", "stop"];
const AUDIO_OPS = ["output", "cycle", "mic", "appmute", "appvol"];
const MUTE_MODES = ["toggle", "mute", "unmute"];
const APP_KEY_RE = /^(_system|[a-z0-9][\w .+-]{0,63})$/;
const PROC_NAME_RE = /^[a-z0-9][a-z0-9 ._+-]{0,63}$/;
const DEVICE_ID_RE = process.platform === "win32" ? /^\{[\d.]+\}\.\{[0-9a-f-]{36}\}$/i : /^[^\u0000-\u001f-][^\u0000-\u001f]{0,119}$/;
const TIMER_THEN = ["none", "pause", "lock", "displayoff", "sleep", "button"];
const TOOLS = ["touchpad", "clipboard", "timer", "mixer", "scene", "projects"];
const CLIENT_ONLY = ["page", "widget", "tool"];

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const fail = (msg) => {
  throw new ValidationError(msg);
};

function cleanText(value) {
  return String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

function str(value, { field, max, min = 0, trim = true }) {
  let s = cleanText(value);
  if (trim) s = s.trim();
  if (s.length < min) fail(min === 1 ? tr`Pole "${field}" jest wymagane` : tr`Pole "${field}" jest za krótkie`);
  if (s.length > max) fail(tr`Pole "${field}" jest za długie (maks. ${max} znaków)`);
  return s;
}

function int(value, { field, min, max, def }) {
  if (value === undefined || value === null || value === "") {
    if (def !== undefined) return def;
    fail(tr`Pole "${field}" jest wymagane`);
  }
  const n = Number(value);
  if (!Number.isFinite(n)) fail(tr`Pole "${field}" musi być liczbą`);
  return Math.min(max, Math.max(min, Math.round(n)));
}

function oneOf(value, list, field) {
  if (!list.includes(value)) fail(tr`Nieprawidłowa wartość pola "${field}": ${String(value).slice(0, 40)}`);
  return value;
}

function id(value, prefix) {
  const s = cleanText(value).trim();
  if (/^[\w-]{1,64}$/.test(s)) return s;
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function folder(value) {
  const dir = str(value, { field: tr("folder"), max: 260 });
  if (/["<>|*?]/.test(dir)) fail(tr("Folder zawiera niedozwolone znaki"));
  return dir;
}

function validateAction(action, { inMacro = false } = {}) {
  if (!action || typeof action !== "object") fail(tr("Brak akcji"));
  const type = oneOf(action.type, ACTION_TYPES, tr("typ akcji"));
  if (inMacro && (NOT_A_STEP.includes(type) || CLIENT_ONLY.includes(type))) {
    fail(tr("Ten typ akcji nie może być krokiem presetu (makra)"));
  }

  const asks = (out, text) => (action.ask === true && !inMacro && askNames(text).length ? { ...out, ask: true } : out);

  switch (type) {
    case "open": {
      const out = { type, target: str(action.target, { field: tr("co uruchomić"), min: 1, max: 1024 }) };
      if (action.close === true) return action.force === true ? { ...out, close: true, force: true } : { ...out, close: true };
      const args = str(action.args, { field: tr("argumenty"), max: 1024 });
      if (args) out.args = args;
      if (action.focus === false) out.focus = false;
      if (action.admin === true) out.admin = true;
      return out;
    }
    case "media": {
      const key = oneOf(action.key, MEDIA_KEYS, tr("klawisz"));
      if (key === "seek") return { type, key, position: int(action.position, { field: tr("pozycja"), min: 0, max: 86400 }) };
      return { type, key };
    }
    case "volume": {
      const key = oneOf(action.key, VOLUME_KEYS, tr("działanie"));
      if (key === "set") return { type, key, level: int(action.level, { field: tr("poziom"), min: 0, max: 100 }) };
      if (key === "mute") return { type, key };
      return { type, key, steps: int(action.steps, { field: tr("kroki"), min: 1, max: 25, def: 3 }) };
    }
    case "hotkey": {
      if (Array.isArray(action.combo) && action.combo.length) {
        if (action.combo.length > 5) fail(tr("Skrót może mieć najwyżej 5 klawiszy"));
        const combo = normalizeCombo(action.combo);
        for (const k of combo) if (!VK[k]) fail(tr`Nieznany klawisz: ${String(k).slice(0, 20)}`);
        return { type, combo };
      }
      return { type, keys: str(action.keys, { field: tr("sekwencja klawiszy"), min: 1, max: 200, trim: false }) };
    }
    case "text": {
      const out = { type, text: str(action.text, { field: tr("tekst"), min: 1, max: 4000, trim: false }) };
      if (action.enter) out.enter = true;
      return asks(out, out.text);
    }
    case "ps": {
      const out = { type, command: str(action.command, { field: tr("polecenie"), min: 1, max: 8000, trim: false }) };
      return asks(out, out.command);
    }
    case "task": {
      const out = { type, command: str(action.command, { field: tr("polecenie"), min: 1, max: 4000, trim: false }).trimEnd() };
      if (!out.command.trim()) fail(tr`Pole "${tr("polecenie")}" jest wymagane`);
      const dir = folder(action.dir);
      if (dir) out.dir = dir;
      if (action.notify === true) out.notify = true;
      return asks(out, out.command);
    }
    case "layout": {
      const out = { type, place: oneOf(action.place, PLACES, tr("układ okna")) };
      const app = String(action.app ?? "").trim().toLowerCase().replace(/\.exe$/, "");
      if (!app) return out;
      if (!PROC_NAME_RE.test(app)) fail(tr("Nieprawidłowa nazwa programu"));
      out.app = app;
      const name = str(action.name, { field: tr("nazwa programu"), max: 80 });
      if (name) out.name = name;
      return out;
    }
    case "terminal": {
      const out = {
        type,
        shell: oneOf(action.shell ?? "auto", TERM_SHELLS, tr("powłoka")),
        window: oneOf(action.window ?? "tab", TERM_WINDOWS, tr("okno")),
      };
      const dir = folder(action.dir);
      if (dir) out.dir = dir;
      const command = str(action.command, { field: tr("polecenie"), max: 4000, trim: false }).trimEnd();
      if (command.trim()) {
        out.command = command;
        out.run = out.shell === "cmd" || action.run === true;
      }
      if (action.admin === true) out.admin = true;
      return asks(out, out.command);
    }
    case "system":
      return { type, key: oneOf(action.key, SYSTEM_KEYS, tr("akcja systemowa")) };
    case "fans":
      return { type, profile: oneOf(action.profile, FAN_PROFILES, tr("profil wentylatorów")) };
    case "service":
      return { type, name: oneOf(action.name, SERVICE_NAMES, tr("usługa")), op: action.op === undefined ? "toggle" : oneOf(action.op, SERVICE_OPS, tr("działanie usługi")) };
    case "macro": {
      if (!Array.isArray(action.steps) || action.steps.length === 0) fail(tr("Preset musi mieć co najmniej jeden krok"));
      if (action.steps.length > LIMITS.macroSteps) fail(tr`Preset może mieć najwyżej ${LIMITS.macroSteps} kroków`);
      let total = 0;
      const steps = action.steps.map((step, i) => {
        if (!step || typeof step !== "object") fail(tr`Krok ${i + 1}: nieprawidłowe dane`);
        let inner;
        try {
          inner = validateAction(step.action, { inMacro: true });
        } catch (err) {
          fail(tr`Krok ${i + 1}: ${err.message}`);
        }
        const delay = int(step.delay, { field: tr("opóźnienie"), min: 0, max: LIMITS.stepDelayMs, def: 0 });
        total += delay;
        return { action: inner, delay };
      });
      if (total > LIMITS.macroTotalDelayMs) fail(tr("Suma przerw w presecie przekracza 2 minuty"));
      return action.restore === false ? { type, steps, restore: false } : { type, steps };
    }
    case "smart": {
      const device = str(action.device, { field: tr("urządzenie"), min: 1, max: 220 });
      if (!/^[\w-]{6,64}$/.test(device) && !isHomeId(device)) fail(tr("Nieprawidłowe urządzenie"));
      const op = oneOf(action.op, SMART_OPS, tr("działanie"));
      const out = { type, device, op };
      const name = str(action.name, { field: tr("nazwa urządzenia"), max: 80 });
      if (name) out.name = name;
      if (op === "brightness") out.level = int(action.level, { field: tr("jasność"), min: 1, max: 100 });
      if (op === "color") {
        const c = str(action.color, { field: tr("kolor"), min: 1, max: 7 });
        if (!/^#[0-9a-f]{6}$/i.test(c)) fail(tr("Nieprawidłowy kolor"));
        out.color = c.toLowerCase();
        if (action.level !== undefined && action.level !== null && action.level !== "") out.level = int(action.level, { field: tr("jasność"), min: 1, max: 100 });
      }
      if (op === "brighter" || op === "dimmer") out.step = int(action.step, { field: tr("krok jasności"), min: 5, max: 50, def: 20 });
      if (op === "sleep") out.minutes = int(action.minutes, { field: tr("czas"), min: 1, max: 1440, def: 30 });
      return out;
    }
    case "audio": {
      const op = oneOf(action.op, AUDIO_OPS, tr("działanie"));
      const out = { type, op };
      if (op === "output") {
        const device = str(action.device, { field: tr("urządzenie"), min: 1, max: 120 });
        if (!DEVICE_ID_RE.test(device)) fail(tr("Nieprawidłowe urządzenie dźwięku"));
        out.device = device;
        const name = str(action.name, { field: tr("nazwa urządzenia"), max: 120 });
        if (name) out.name = name;
      } else if (op === "mic") {
        out.mode = MUTE_MODES.includes(action.mode) ? action.mode : "toggle";
      } else if (op === "appmute" || op === "appvol") {
        const app = str(action.app, { field: tr("aplikacja"), min: 1, max: 64 }).toLowerCase();
        if (!APP_KEY_RE.test(app)) fail(tr("Nieprawidłowa aplikacja"));
        out.app = app;
        const name = str(action.name, { field: tr("nazwa aplikacji"), max: 80 });
        if (name) out.name = name;
        if (op === "appmute") out.mode = MUTE_MODES.includes(action.mode) ? action.mode : "toggle";
        else out.level = int(action.level, { field: tr("głośność"), min: 0, max: 100 });
      }
      return out;
    }
    case "timer": {
      const out = {
        type,
        minutes: int(action.minutes, { field: tr("minuty"), min: 1, max: 1440 }),
        then: TIMER_THEN.includes(action.then) ? action.then : "none",
      };
      if (out.then === "button") {
        const b = str(action.button, { field: tr("przycisk"), min: 1, max: 64 });
        if (!/^[\w-]{1,64}$/.test(b)) fail(tr("Nieprawidłowy przycisk"));
        out.button = b;
      }
      const label = str(action.label, { field: tr("nazwa minutnika"), max: 40 });
      if (label) out.label = label;
      if (action.ask === true) out.ask = true;
      return out;
    }
    case "focus": {
      const out = { type, minutes: int(action.minutes, { field: tr("minuty"), min: 1, max: MAX_MINUTES }) };
      if (action.mute === true) out.mute = true;
      const preset = str(action.preset, { field: tr("preset"), max: 64 });
      if (preset && !/^[\w-]+$/.test(preset)) fail(tr("Nieprawidłowy przycisk"));
      if (preset) out.preset = preset;
      return out;
    }
    case "tool":
      return { type, tool: oneOf(action.tool, TOOLS, tr("narzędzie")) };
    case "page":
      return { type, page: str(action.page, { field: tr("strona"), min: 1, max: 64 }) };
    case "widget":
      return { type, widget: oneOf(action.widget, WIDGETS, tr("widżet")) };
    default:
      return fail(tr("Nieznany typ akcji"));
  }
}

function validateButton(b, i) {
  if (!b || typeof b !== "object") fail(tr`Przycisk ${i + 1}: nieprawidłowe dane`);
  const out = {
    id: id(b.id, "b"),
    label: str(b.label, { field: tr("nazwa przycisku"), max: 40 }),
    emoji: str(b.emoji, { field: "emoji", max: 16 }),
    color: COLORS.includes(b.color) ? b.color : "cyan",
    size: SIZE_RE.test(String(b.size)) ? b.size : "1x1",
    action: null,
  };
  try {
    out.action = validateAction(b.action);
  } catch (err) {
    fail(tr`Przycisk "${out.label || i + 1}": ${err.message}`);
  }
  if (b.hold && out.action.type !== "widget") {
    try {
      out.hold = validateAction(b.hold);
    } catch (err) {
      fail(tr`Przycisk "${out.label || i + 1}", przytrzymanie: ${err.message}`);
    }
    if (out.hold.type === "widget") delete out.hold;
  }
  const icon = str(b.icon, { field: tr("ikona"), max: 40 });
  if (icon && /^[a-z0-9-]+$/.test(icon)) out.icon = icon;
  const appIcon = str(b.appIcon, { field: tr("ikona aplikacji"), max: 400 });
  if (appIcon) out.appIcon = appIcon;
  if (b.confirm) out.confirm = true;
  if (b.tray === true) out.tray = true;
  if (Array.isArray(b.at) && b.at.length === 2 && b.at.every((n) => Number.isInteger(n) && n >= 0) && b.at[0] < 14 && b.at[1] < 400) {
    out.at = [b.at[0], b.at[1]];
  }
  return out;
}

function validatePage(p, i) {
  if (!p || typeof p !== "object") fail(tr`Strona ${i + 1}: nieprawidłowe dane`);
  if (!Array.isArray(p.buttons)) fail(tr`Strona ${i + 1}: brak listy przycisków`);
  if (p.buttons.length > LIMITS.buttonsPerPage) fail(tr`Strona ${i + 1}: za dużo przycisków (maks. ${LIMITS.buttonsPerPage})`);
  const out = {
    id: id(p.id, "p"),
    name: str(p.name, { field: tr("nazwa strony"), min: 1, max: 24 }),
    buttons: [],
  };
  try {
    out.buttons = p.buttons.map(validateButton);
  } catch (err) {
    fail(tr`Strona "${out.name}": ${err.message}`);
  }
  const icon = str(p.icon, { field: tr("ikona strony"), max: 40 });
  if (icon && /^[a-z0-9-]+$/.test(icon)) out.icon = icon;
  const emoji = str(p.emoji, { field: tr("emoji strony"), max: 16 });
  if (emoji && !out.icon) out.emoji = emoji;
  if (COLORS.includes(p.color)) out.color = p.color;
  if (Array.isArray(p.apps)) {
    const apps = [...new Set(p.apps.map((a) => String(a ?? "").trim().toLowerCase().replace(/\.exe$/, "")))].filter((a) => PROC_NAME_RE.test(a)).slice(0, LIMITS.pageApps);
    if (apps.length) out.apps = apps;
  }
  return out;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const AT_RE = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;

const WHEN_MODES = ["once", "daily", "weekly", "boot", "app", "idle", "temp"];
const TEMP_SENSORS = ["cpu", "gpu"];

function validateSchedule(s, i, buttonIds) {
  if (!s || typeof s !== "object") fail(tr`Automatyzacja ${i + 1}: nieprawidłowe dane`);
  const label = tr`Automatyzacja ${i + 1}`;
  const buttons = Array.isArray(s.buttons) ? [...new Set(s.buttons.map(String))] : [];
  const notify = str(s.notify, { field: tr("powiadomienie"), max: 200 });
  if (buttons.length === 0 && !notify) fail(tr`${label}: wybierz przycisk albo wpisz treść powiadomienia`);
  if (buttons.length > 10) fail(tr`${label}: najwyżej 10 przycisków`);
  for (const b of buttons) if (!buttonIds.has(b)) fail(tr`${label}: wybrany przycisk już nie istnieje`);

  const w = s.when || {};
  const mode = oneOf(w.mode, WHEN_MODES, tr("tryb"));
  let when;
  if (mode === "boot") {
    when = { mode, delay: int(w.delay, { field: tr("opóźnienie"), min: 0, max: 60, def: 0 }) };
  } else if (mode === "app") {
    const app = String(w.app ?? "").trim().toLowerCase().replace(/\.exe$/, "");
    if (!PROC_NAME_RE.test(app)) fail(tr`${label}: wybierz program`);
    when = { mode, app };
  } else if (mode === "idle") {
    when = { mode, minutes: int(w.minutes, { field: tr("czas bezczynności"), min: 1, max: 240, def: 15 }) };
  } else if (mode === "temp") {
    when = { mode, sensor: oneOf(w.sensor, TEMP_SENSORS, tr("czujnik")), above: int(w.above, { field: tr("temperatura"), min: 40, max: 100, def: 85 }) };
  } else if (mode === "once") {
    if (!AT_RE.test(String(w.at || ""))) fail(tr`${label}: nieprawidłowa data i godzina`);
    when = { mode, at: w.at };
  } else {
    if (!TIME_RE.test(String(w.time || ""))) fail(tr`${label}: nieprawidłowa godzina`);
    when = { mode, time: w.time };
    if (mode === "weekly") {
      const days = Array.isArray(w.days) ? [...new Set(w.days.map(Number))].filter((d) => d >= 1 && d <= 7) : [];
      if (days.length === 0) fail(tr`${label}: wybierz co najmniej jeden dzień tygodnia`);
      when.days = days.sort();
    }
  }
  const out = {
    id: id(s.id, "s"),
    name: str(s.name, { field: tr("nazwa harmonogramu"), max: 60 }),
    enabled: s.enabled !== false,
    buttons,
    when,
  };
  if (notify) out.notify = notify;
  if (Number.isFinite(s.lastRun)) out.lastRun = s.lastRun;
  if (typeof s.lastKey === "string" && s.lastKey.length <= 40) out.lastKey = s.lastKey;
  return out;
}

function validateConfig(body, current) {
  if (!body || typeof body !== "object") fail(tr("Nieprawidłowa konfiguracja"));
  if (!Array.isArray(body.pages) || body.pages.length === 0) fail(tr("Konfiguracja musi mieć co najmniej jedną stronę"));
  if (body.pages.length > LIMITS.pages) fail(tr`Za dużo stron (maks. ${LIMITS.pages})`);

  const pages = body.pages.map(validatePage);
  const pageIds = new Set();
  const buttonIds = new Set();
  for (const p of pages) {
    if (pageIds.has(p.id)) p.id = id("", "p");
    pageIds.add(p.id);
    for (const b of p.buttons) {
      if (buttonIds.has(b.id)) b.id = id("", "b");
      buttonIds.add(b.id);
    }
  }

  const rawSchedules = Array.isArray(body.schedules) ? body.schedules : [];
  if (rawSchedules.length > LIMITS.schedules) fail(tr`Za dużo harmonogramów (maks. ${LIMITS.schedules})`);
  const schedules = rawSchedules
    .map((s) => ({ ...s, buttons: Array.isArray(s?.buttons) ? s.buttons.filter((b) => buttonIds.has(String(b))) : [] }))
    .filter((s) => s.buttons.length > 0 || (typeof s?.notify === "string" && s.notify.trim()))
    .map((s, i) => validateSchedule(s, i, buttonIds));

  const prev = new Map((current?.schedules || []).map((s) => [s.id, s]));
  for (const s of schedules) {
    const old = prev.get(s.id);
    delete s.lastRun;
    delete s.lastKey;
    if (old && JSON.stringify(old.when) === JSON.stringify(s.when) && old.enabled === s.enabled) {
      if (old.lastRun) s.lastRun = old.lastRun;
      if (old.lastKey) s.lastKey = old.lastKey;
      s.since = Number.isFinite(old.since) ? old.since : 0;
    } else {
      s.since = Date.now() - 60000;
    }
  }

  const bodySettings = body.settings || {};
  const settings = { ...(current?.settings || {}) };
  if (bodySettings.name !== undefined) settings.name = str(bodySettings.name, { field: tr("nazwa panelu"), max: LIMITS.panelName }) || "Deckly";
  if (bodySettings.onboarded !== undefined) settings.onboarded = Boolean(bodySettings.onboarded);
  if (bodySettings.claude !== undefined) settings.claude = { notify: bodySettings.claude?.notify !== false, account: bodySettings.claude?.account === true };

  return { version: 2, settings, pages, schedules };
}

const TASKBAR_ROWS = ["cpu", "gpu", "ram", "vram", "net"];
const TASKBAR_CHARTS = ["area", "line", "bars", "bar"];
const TASKBAR_MOTION = ["roll", "fade", "off"];
const TASKBAR_COLORS = ["multi", "cyan", "violet", "green", "amber", "rose"];
const TASKBAR_AGENTS = ["claude", "codex"];
const HEX_RE = /^#[0-9a-f]{6}$/i;
const TASKBAR_DEFAULTS = { on: true, rows: ["cpu", "gpu"], chart: "area", motion: "roll", color: "multi", temp: true, claude: false, codex: false, agent: "claude", peek: true, disks: [] };

function diskLetter(v) {
  const d = String(v ?? "").trim();
  if (!/^[a-z]:?\\?$/i.test(d)) fail(tr("Nieprawidłowy dysk"));
  return d[0].toUpperCase();
}

function validateTaskbar(body, current) {
  if (!body || typeof body !== "object") fail(tr("Nieprawidłowe ustawienia paska zadań"));
  const out = { ...TASKBAR_DEFAULTS, ...(current || {}) };
  if (!Array.isArray(current?.disks) && /^[A-Z]$/.test(String(current?.disk))) out.disks = [current.disk];
  if (body.on !== undefined) out.on = body.on === true;
  if (body.rows !== undefined) {
    if (!Array.isArray(body.rows)) fail(tr("Nieprawidłowa lista parametrów"));
    const rows = [...new Set(body.rows.map(String))].filter((r) => TASKBAR_ROWS.includes(r)).slice(0, 4);
    if (!rows.length) fail(tr("Wybierz co najmniej jeden parametr"));
    out.rows = rows;
  }
  if (body.chart !== undefined) out.chart = oneOf(body.chart, TASKBAR_CHARTS, tr("wykres"));
  if (body.motion !== undefined) out.motion = oneOf(body.motion, TASKBAR_MOTION, tr("animacja"));
  if (body.color !== undefined) out.color = HEX_RE.test(String(body.color)) ? String(body.color).toLowerCase() : oneOf(body.color, TASKBAR_COLORS, tr("kolory"));
  if (body.temp !== undefined) out.temp = body.temp !== false;
  if (body.claude !== undefined) out.claude = body.claude === true;
  if (body.codex !== undefined) out.codex = body.codex === true;
  if (body.agent !== undefined) out.agent = oneOf(body.agent, TASKBAR_AGENTS, tr("asystent"));
  if (body.peek !== undefined) out.peek = body.peek !== false;
  if (body.disks !== undefined) {
    if (!Array.isArray(body.disks)) fail(tr("Nieprawidłowa lista dysków"));
    out.disks = [...new Set(body.disks.map(diskLetter))].slice(0, 3);
  } else if (body.disk !== undefined) out.disks = body.disk === "auto" ? [] : [diskLetter(body.disk)];
  return {
    on: out.on !== false,
    rows: (Array.isArray(out.rows) ? out.rows : TASKBAR_DEFAULTS.rows).filter((r) => TASKBAR_ROWS.includes(r)).slice(0, 4),
    chart: TASKBAR_CHARTS.includes(out.chart) ? out.chart : TASKBAR_DEFAULTS.chart,
    motion: TASKBAR_MOTION.includes(out.motion) ? out.motion : TASKBAR_DEFAULTS.motion,
    color: TASKBAR_COLORS.includes(out.color) || HEX_RE.test(String(out.color)) ? out.color : TASKBAR_DEFAULTS.color,
    temp: out.temp !== false,
    claude: out.claude === true,
    codex: out.codex === true,
    agent: TASKBAR_AGENTS.includes(out.agent) ? out.agent : TASKBAR_DEFAULTS.agent,
    peek: out.peek !== false,
    disks: (Array.isArray(out.disks) ? out.disks : []).filter((d) => /^[A-Z]$/.test(d)).slice(0, 3),
  };
}

function validatePin(pin) {
  const s = String(pin ?? "").trim();
  if (s === "") return "";
  if (!/^\d{4,12}$/.test(s)) fail(tr("PIN musi mieć od 4 do 12 cyfr"));
  return s;
}

module.exports = {
  validateAction,
  validateConfig,
  validateTaskbar,
  TASKBAR_DEFAULTS,
  ADMIN_SYSTEM_KEYS,
  SERVICE_NAMES,
  validatePin,
  ValidationError,
  LIMITS,
  SIZES,
  CLIENT_ONLY,
  SMART_OPS,
  APP_KEY_RE,
  DEVICE_ID_RE,
  cleanText,
};
