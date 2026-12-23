"use strict";

const http = require("http");
const https = require("https");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const { WebSocketServer } = require("ws");
const QRCode = require("qrcode");

const pkg = require("./package.json");
const { execute, readLive, readArt, readAudio, readWindows, readPresetState, setMediaSource, smarthome, tuya, homeAssistant } = require("./actions");
const { computer: pc } = require("./lib/platform");
const store = require("./lib/config");
const { validateConfig, validatePin, validateAction, validateTaskbar, ValidationError, CLIENT_ONLY, cleanText } = require("./lib/validate");
const { PresetMemory } = require("./lib/presets");
const { DevServers } = require("./lib/devservers");
const { Projects } = require("./lib/projects");
const { ClaudeAgents } = require("./lib/claude");
const { CodexAgents } = require("./lib/codex");
const { GitHub } = require("./lib/github");
const { Sites, siteUrl, EVERY: SITE_EVERY, MAX_SITES } = require("./lib/sites");
const { Calendar, LEADS } = require("./lib/calendar");
const { WorkTime } = require("./lib/worktime");
const { ServiceStates } = require("./lib/services");
const { AudioViz } = require("./lib/audioviz");
const sec = require("./lib/security");
const { Timers } = require("./lib/timers");
const { FocusMode } = require("./lib/focus");
const { Tasks } = require("./lib/tasks");
const { ClipLog } = require("./lib/cliplog");
const { wants: asksFirst } = require("./lib/ask");
const { runningButtonIds } = require("./lib/procs");
const { createScheduler } = require("./lib/scheduler");
const { Live } = require("./lib/live");
const { GpuMonitor } = require("./lib/gpu");
const { CpuTemp } = require("./lib/cputemp");
const { FanControl, systemTask } = require("./lib/fans");
const { Automations, parseSense } = require("./lib/automations");
const { seed, relabelConfig } = require("./lib/seed");
const { adaptPages } = require("./lib/starter");
const { AppsService } = require("./lib/apps");
const { SysMonitor, NetRate, hardwareInfo, lanAddresses } = require("./lib/sysinfo");
const autostart = require("./lib/autostart");
const { staticText } = require("./lib/static-text");
const desktop = require("./lib/desktop");
const taskbar = require("./lib/taskbar");
const flyout = require("./lib/flyout");
const fmt = require("./lib/fmt");
const { plural } = fmt;
const { Updater } = require("./lib/updater");
const { AppUpdate, runUpdateCommand } = require("./lib/app-update");
const { UnixInstall } = require("./lib/unix-install");
const { Host, pageFromPath } = require("./lib/host");
const x509 = require("./lib/x509");
const { PushService } = require("./lib/webpush");
const { WidgetKeys, widgetData, widgetScript } = require("./lib/widget");
const { DeviceStore, parseHello } = require("./lib/devices");
const { createTouchpad } = require("./lib/touchpad");
const { SecureServer } = require("./lib/secure-server");
const diagnostics = require("./lib/diagnostics");
const { imageType } = require("./lib/platform/exec");
const { RESTART_CODE } = require("./lib/login");
const i18n = require("./lib/i18n");

const { tr, N, lang } = i18n;
const starterFor = { id: pc.id, can: pc.can, has: (id) => Boolean(pc.apps.has?.(id)) };
let config = store.load({
  starter: (pages) => {
    starterFor.extras = pc.extras();
    return adaptPages(pages, starterFor);
  },
});
i18n.setLang(i18n.resolveLang(config.settings?.lang));
function useLangInConfig() {
  if ((config.settings?.textsLang || "pl") === lang()) return false;
  const next = relabelConfig(config);
  config = { ...next, settings: { ...next.settings, textsLang: lang() } };
  return true;
}
if (useLangInConfig()) {
  try {
    store.write(config);
  } catch (err) {
    console.log(`   ${tr`Nie udało się zapisać ustawień: ${err.message}`}`);
  }
}
(function applySeed() {
  const next = seed(config, starterFor);
  if (!next) return;
  try {
    const { seededNow, ...body } = next;
    const valid = validateConfig(body, config);
    valid.settings = { ...valid.settings, seeded: [...(Array.isArray(config.settings?.seeded) ? config.settings.seeded : []), seededNow] };
    config = valid;
    store.write(config);
  } catch (err) {
    console.log(`   ${tr`Nie udało się dodać strony "Szybkie akcje": ${err.message}`}`);
  }
})();
(function claudeAccountDefault() {
  const done = Array.isArray(config.settings?.seeded) ? config.settings.seeded : [];
  if (done.includes("claude-account-v1")) return;
  const was = config.settings?.claude || {};
  config.settings = { ...config.settings, claude: { notify: was.notify !== false, account: was.account ?? Boolean(config.settings?.onboarded) }, seeded: [...done, "claude-account-v1"] };
  try {
    store.write(config);
  } catch (err) {
    console.log(`   ${tr`Nie udało się zapisać ustawienia limitów Claude: ${err.message}`}`);
  }
})();
const PORT = Number(process.env.PORT || config.settings?.port || 7788);
const host = Host.fromEnv();
host?.connect();
const TRAY = Boolean(host);
const MANAGED = TRAY || desktop.asService();
const HTTPS_PORT = Number(process.env.HTTPS_PORT || PORT + 1);
const push = new PushService({ dir: desktop.dataDir(), log: (m) => console.log(`   ${m}`) });
const widget = new WidgetKeys({ dir: desktop.dataDir() });
const devices = new DeviceStore({ dir: desktop.dataDir() });
const extraHosts = () => (Array.isArray(config.settings?.allowedHosts) ? config.settings.allowedHosts : []);

const authLimiter = new sec.AuthLimiter();
const actionLimiter = new sec.RateLimiter({ capacity: 40, refillPerSec: 15 });
const MANY_ACTIONS = N("Za dużo akcji naraz, odczekaj chwilę");
function overLimit(req, res, error = N("Za dużo zmian naraz")) {
  if (actionLimiter.take(sec.clientIp(req))) return false;
  res.status(429).json({ ok: false, error: tr(error) });
  return true;
}
const widgetLimiter = new sec.RateLimiter({ capacity: 6, refillPerSec: 0.1 });

const AGENT_SAVE_MS = 30000;
let agentPick = "";
let agentSave = null;

function saveConfig(next) {
  if (store.revision(next) !== store.revision(config)) {
    try {
      store.backups.daily(config);
    } catch (err) {
      log(tr`Nie udało się zapisać kopii: ${err.message}`);
    }
  }
  store.write(next);
  config = next;
  broadcastConfig();
  updateTray();
  presets.prune((id) => {
    const a = findButton(id)?.action;
    return a?.type === "macro" && a.restore !== false;
  });
}

function saveSettings(patch) {
  if (patch.taskbar) {
    agentPick = "";
    clearTimeout(agentSave);
  }
  const next = { ...(config.settings || {}), ...patch };
  if (JSON.stringify(next) === JSON.stringify(config.settings || {})) return;
  saveConfig({ ...config, settings: next });
}

function applyLang() {
  const before = lang();
  i18n.setLang(i18n.resolveLang(config.settings?.lang));
  if (lang() === before) return;
  useLangInConfig();
  saveConfig(config);
  host?.lang(lang());
  fans.sendLang();
  claude.statusLineRefresh();
  broadcast({ type: "lang", lang: lang() });
}

const allButtons = () => config.pages.flatMap((p) => p.buttons);
const findButton = (id) => allButtons().find((b) => b.id === id) || null;


const HISTORY_MAX = 60;
const history = [];

function record(entry) {
  const item = { id: crypto.randomUUID(), at: Date.now(), ...entry };
  history.unshift(item);
  if (history.length > HISTORY_MAX) history.length = HISTORY_MAX;
  broadcast({ type: "executed", entry: item });
  return item;
}

const PRESET_SETTLE_MS = 700;
let inflight = 0;
async function runAndRecord({ action, label, emoji, icon, color, buttonId, source, quiet = false, client = "", device = "", values = null }) {
  const started = Date.now();
  const ctx = {
    values,
    tasks: (task) => tasks.start({ id: buttonId || "test", action: task, label, meta: { emoji, icon, color, buttonId, source, notify: task.notify === true } }),
    onStep: (step, total, failed = false) => broadcast({ type: "progress", buttonId, step, total, ...(failed && { failed }) }),
    buttonId,
    timers,
    focus: startFocus,
    source,
    startedTimers: [],
    admin: { service: (name) => fans.service(name), profile: (p) => fans.profile(p) },
    services,
  };
  const who = client ? { client, device } : {};
  inflight += 1;
  let snap = null;
  try {
    if (action?.type === "macro" && buttonId && source !== "test") {
      try {
        snap = await presets.before(buttonId, validateAction(action));
      } catch {
        snap = null;
      }
    }
    const result = await execute(action, ctx);
    if (snap) {
      const name = findButton(buttonId)?.label || label;
      setTimeout(() => presets.after(snap, { label: name, timers: ctx.startedTimers }).catch(() => {}), PRESET_SETTLE_MS);
    }
    const entry = quiet || action?.type === "task"
      ? { ms: Date.now() - started }
      : record({ label, emoji, icon, color, buttonId, source, type: action?.type, ok: true, result, ms: Date.now() - started, ...who });
    if (["media", "volume", "macro", "audio"].includes(action?.type)) live.poke(action?.type === "media" ? 200 : 350);
    if (action?.type === "open" || action?.type === "macro") live.pokeRunning();
    return { ok: true, result, entry };
  } catch (err) {
    presets.cancel(snap);
    const error = err.message || tr("Nieznany błąd");
    const entry = record({ label, emoji, icon, color, buttonId, source, type: action?.type, ok: false, error, ms: Date.now() - started, ...who });
    return { ok: false, error, entry, status: err.status || 500 };
  } finally {
    inflight -= 1;
  }
}

const presets = new PresetMemory({
  readState: readPresetState,
  onChange: (list) => broadcast({ type: "presets", list }),
  nameFor: (target) => apps.nameFor(target),
});

async function bringBack(buttonId, { source = "panel", keepPrograms = false } = {}) {
  const b = findButton(buttonId);
  const started = Date.now();
  inflight += 1;
  try {
    const out = await presets.restore(buttonId, { execute: (a) => execute(a, { timers, source }), cancelTimer: (id) => timers.cancel(id), keepPrograms });
    live.poke(350);
    live.pokeRunning();
    const result = out.failed.length ? tr`Przywrócono ${out.done} z ${out.done + out.failed.length}` : tr("Przywrócono stan sprzed presetu");
    record({ label: tr`Powrót: ${b?.label || out.label || tr("preset")}`, icon: "undo-2", color: b?.color, buttonId, source, type: "macro", ok: !out.failed.length || out.done > 0, result, ms: Date.now() - started });
    return { result, failed: out.failed };
  } finally {
    inflight -= 1;
  }
}

const timers = new Timers({
  onChange: (list) => broadcast({ type: "timers", now: Date.now(), timers: list }),
  onDone: (t) => timerDone(t),
});

const tasks = new Tasks({
  launch: (action) => pc.task(action),
  onChange: (task) => broadcast({ type: "task", task }),
  onDone: taskDone,
});

function taskDone({ id, state, ms, code, label, last, meta: { notify, ...meta } }) {
  const ok = state === "ok";
  const took = fmt.duration(ms);
  const text = ok ? tr`Gotowe w ${took}` : state === "stop" ? tr`Zatrzymane po ${took}` : code === null ? tr`Przerwane po ${took}` : tr`Kod ${code} po ${took}`;
  record({ label, ...meta, type: "task", ok, ...(ok ? { result: text } : { error: last && state === "fail" ? `${text}: ${last.slice(0, 160)}` : text }), ms });
  if (notify && state !== "stop") pushNotice({ kind: "task", task: id, icon: ok ? "circle-check" : "circle-x", title: ok ? tr`${label}: gotowe` : tr`${label}: błąd`, text });
}

const focus = new FocusMode({
  dir: desktop.dataDir(),
  onChange: (snap) => broadcast({ type: "focus-mode", ...snap }),
  onEnd: (result) => focusEnded(result),
  log: (m) => console.log(`   ${m}`),
});

const focusPrefs = () => {
  const f = config.settings?.focusMode || {};
  return { minutes: Number(f.minutes) || 25, mute: f.mute === true, preset: String(f.preset || ""), waiting: f.waiting !== false };
};

let focusReady = Promise.resolve();
function inFocusOrder(work) {
  focusReady = focusReady.then(work).catch(() => {});
}

function startFocus(choice) {
  const session = focus.start({ ...focusPrefs(), ...choice });
  inFocusOrder(() => enterFocus(session));
  return session;
}

async function flipMute(want) {
  const { volume } = await readPresetState({ volume: true });
  if (!volume || volume.muted === want) return false;
  await execute({ type: "volume", key: "mute" });
  live.poke(350);
  return true;
}

async function enterFocus(session) {
  const b = findButton(session.preset);
  const usable = b?.action?.type === "macro" && !presets.has(b.id);
  if (!usable && session.preset) focus.mark(session, { preset: "" });
  if (usable) {
    await runAndRecord({ action: b.action, label: b.label || "Preset", emoji: b.emoji, icon: b.icon, color: b.color, buttonId: b.id, source: "skupienie" });
    await new Promise((r) => setTimeout(r, PRESET_SETTLE_MS * 2));
  }
  if (session.mute && focus.session === session && (await flipMute(true))) focus.mark(session, { muted: true });
}

function focusEnded({ session, ms, done, held }) {
  const ids = new Set(notices.map((n) => n.id));
  notices.unshift(...held.filter((n) => !ids.has(n.id)));
  notices.sort((a, b) => b.at - a.at);
  notices.length = Math.min(notices.length, NOTICES_MAX);
  const minutes = Math.round(ms / 60e3);
  broadcast({ type: "focus-done", done, minutes, held });
  if (done) {
    const title = tr`Koniec skupienia: ${fmt.minutes(minutes)}`;
    const n = held.length;
    const text = n ? tr`W tym czasie: ${n} ${plural(n, "powiadomienie", "powiadomienia", "powiadomień")}` : tr("W tym czasie nic nie przyszło");
    tellDesktop(title, text);
    push.notify({ kind: "focus", title, text }, { away: pcAway, badge: waitingCount() }).catch(() => {});
  }
  inFocusOrder(async () => {
    if (session.muted) await flipMute(false);
    if (session.preset && presets.has(session.preset)) await bringBack(session.preset, { source: "skupienie", keepPrograms: true });
  });
}

const clipLog = new ClipLog({ peek: (seen) => pc.clipboard.peek(seen), on: () => pc.can.cliplog && config.settings?.clipHistory === true });

const TIMER_ACTIONS = {
  pause: { type: "media", key: "pause" },
  lock: { type: "system", key: "lock" },
  displayoff: { type: "system", key: "displayoff" },
  sleep: { type: "system", key: "sleep" },
};

async function timerDone(t) {
  const label = t.label || tr("Minutnik");
  if (t.late && t.then !== "none") {
    const text = tr("Komputer wtedy spał, więc Deckly nic nie zrobił.");
    record({ label, icon: "timer", source: "minutnik", type: "timer", ok: false, error: text });
    pushNotice({ kind: "timer", icon: "clock", title: tr`${label}: czas minął`, text });
    return;
  }
  broadcast({ type: "timer-done", timer: t });
  if (t.then === "button") {
    const b = findButton(t.button);
    if (!b || CLIENT_ONLY.includes(b.action?.type)) {
      record({ label, icon: "timer", source: "minutnik", type: "timer", ok: false, error: tr("Przycisk z minutnika już nie istnieje") });
      return;
    }
    await runAndRecord({ action: b.action, label: b.label || label, emoji: b.emoji, icon: b.icon, color: b.color, buttonId: b.id, source: "minutnik" });
    return;
  }
  const action = TIMER_ACTIONS[t.then];
  if (!action) {
    record({ label, icon: "timer", source: "minutnik", type: "timer", ok: true, result: tr("Czas minął") });
    return;
  }
  await runAndRecord({ action, label, icon: "timer", source: "minutnik" });
}

const handleInput = createTouchpad({ mouse: pc.mouse, execute });

const app = express();
app.disable("x-powered-by");

let cspHttps = { at: 0, list: "" };
function cspConnectExtra() {
  if (!push.https) return "";
  if (Date.now() - cspHttps.at > 60e3) cspHttps = { at: Date.now(), list: secure.urls().map((u) => ` ${u}`).join("") };
  return cspHttps.list;
}

app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Content-Security-Policy":
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; " +
      `connect-src 'self' ws: wss:${cspConnectExtra()}; font-src 'self'; manifest-src 'self'; worker-src 'self'; ` +
      "frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
  });
  next();
});

app.use((req, res, next) => {
  if (sec.hostAllowed(req.headers.host, extraHosts())) return next();
  res
    .status(403)
    .type("text/plain; charset=utf-8")
    .send(tr("Niedozwolony adres hosta. Otwórz panel przez adres IP komputera albo dopisz nazwę do settings.allowedHosts w config.json."));
});

function webManifest() {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, "public", "manifest.webmanifest"), "utf8"));
  return {
    ...m,
    lang: lang(),
    description: tr(m.description),
    shortcuts: m.shortcuts.map((s) => ({ ...s, name: tr(s.name), short_name: tr(s.short_name) })),
  };
}

const api = express.Router();
api.use(express.json({ limit: "1mb" }));

api.use((req, res, next) => {
  if (sec.originAllowed(req.headers.origin, req.headers.host)) return next();
  res.status(403).json({ ok: false, error: tr("Żądanie z innej strony zostało zablokowane") });
});

const isLocal = (req) => ["127.0.0.1", "::1"].includes(sec.clientIp(req));

const KNOCK_MS = 30 * 60e3;
let knockedAt = 0;
function tellAboutPin(req) {
  const device = desktop.deviceKind(req.headers["user-agent"]);
  if (device.kind === "other" || Date.now() - knockedAt < KNOCK_MS) return;
  knockedAt = Date.now();
  const title = tr("Ustaw PIN, żeby połączyć telefon");
  const text = tr`${device.name} czeka na połączenie. Bez PIN-u Deckly działa tylko na tym komputerze.`;
  pushNotice({ kind: "pin", icon: "shield", title, text });
  if (host) host.notify(title, text);
  else pc.notify?.(title, text)?.catch(() => {});
}

function refusedWithoutPin(req, res) {
  if (!sec.waitsForPin(req, config.settings)) return false;
  tellAboutPin(req);
  res.status(403).json({ ok: false, setup: true, error: tr("Najpierw ustaw PIN na komputerze z Deckly. Bez PIN-u panel działa tylko na nim.") });
  return true;
}

api.get("/info", (req, res) => {
  const locked = sec.waitsForPin(req, config.settings);
  if (locked) tellAboutPin(req);
  res.json({
    ok: true,
    name: config.settings?.name || "Deckly",
    pinRequired: sec.pinRequired(config.settings),
    locked,
    hostname: os.hostname(),
    addresses: lanAddresses(),
    port: PORT,
    version: pkg.version,
    local: isLocal(req),
    features: { worker: pc.ready, media: pc.hasMedia, gpu: gpu.available },
    links: desktop.projectLinks(),
  });
});

api.post("/auth", (req, res) => {
  if (refusedWithoutPin(req, res)) return;
  const ip = sec.clientIp(req);
  const wait = authLimiter.retryAfter(ip);
  if (wait) return res.status(429).json({ ok: false, error: tr`Zbyt wiele prób. Spróbuj za ${wait} s`, retryAfter: wait });
  const role = sec.roleFor(req.body?.pin ?? "", config.settings);
  if (role) {
    if (role === "admin") authLimiter.success(ip);
    return res.json({ ok: true, role });
  }
  const after = authLimiter.fail(ip);
  res.status(401).json({ ok: false, error: tr("Nieprawidłowy PIN"), retryAfter: after });
});

api.post("/app/show", (req, res) => {
  if (!isLocal(req)) return res.status(403).json({ ok: false, error: tr("Okno panelu można otworzyć tylko na tym komputerze") });
  const page = desktop.safePage(req.body?.page);
  if (page === null) return res.status(400).json({ ok: false, error: tr("Nieznane okno") });
  if (host) host.show(page ? `?open=${page}` : "");
  else
    desktop
      .launchWindow(PORT, page, pc)
      .then((how) => how === "focused" && page && sendLocal({ type: "open", what: page }))
      .catch((err) => log(err.message));
  res.json({ ok: true, tray: TRAY });
});

api.get("/widget", (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!widgetLimiter.take(sec.clientIp(req))) return res.status(429).json({ ok: false, error: tr("Za często, spróbuj za chwilę") });
  const was = widget.recent();
  if (!widget.check(req.headers["x-widget-key"])) return res.status(401).json({ ok: false, error: tr("Klucz widżetu jest nieaktualny") });
  if (!was) claude.poll().catch(() => {});
  res.json({ ok: true, ...widgetData(claude.snapshot()) });
});

api.use((req, res, next) => {
  if (refusedWithoutPin(req, res)) return;
  if (!sec.pinRequired(config.settings)) {
    req.role = "admin";
    return next();
  }
  const ip = sec.clientIp(req);
  const wait = authLimiter.retryAfter(ip);
  if (wait) return res.status(429).json({ ok: false, pin: true, error: tr`Zbyt wiele prób. Spróbuj za ${wait} s`, retryAfter: wait });
  const pin = req.headers["x-pin"];
  if (pin === undefined) return res.status(401).json({ ok: false, pin: true, error: tr("Wymagany PIN") });
  const role = sec.roleFor(pin, config.settings);
  if (!role) {
    const after = authLimiter.fail(ip);
    return res.status(401).json({ ok: false, pin: true, error: tr("Nieprawidłowy PIN"), retryAfter: after });
  }
  req.role = role;
  next();
});

const GUEST_ROUTES = new Set(["GET /config", "POST /action", "GET /live", "GET /appicon", "POST /media/source", "GET /timers", "GET /smarthome/devices"]);
api.use((req, res, next) => {
  if (req.role !== "guest" || GUEST_ROUTES.has(`${req.method} ${req.path}`)) return next();
  res.status(403).json({ ok: false, error: tr("Tryb gościa: ta funkcja jest niedostępna") });
});

api.get("/config", (req, res) => {
  res.json({ ok: true, role: req.role, ...configFor(req.role) });
});

api.put("/config", (req, res) => {
  const base = req.get("x-config-rev");
  if (!base) return res.status(409).json({ ok: false, error: tr("Ten panel jest w starej wersji. Zamknij go, otwórz jeszcze raz i powtórz zmianę.") });
  const next = validateConfig(req.body, config);
  const now = store.revision(config);
  if (store.revision(next) !== now) {
    if (base !== now) return res.status(409).json({ ok: false, error: tr("Panel zmienił się w tym czasie na innym urządzeniu"), ...configFor("admin") });
    saveConfig(next);
  }
  res.json({ ok: true, ...configFor("admin") });
});

const backupList = () => store.backups.list();

api.get("/backups", (req, res) => res.json({ ok: true, backups: backupList() }));

api.post("/backups", (req, res) => {
  if (overLimit(req, res)) return;
  try {
    const { created } = store.backups.save(config, "manual");
    res.json({ ok: true, created, backups: backupList() });
  } catch (err) {
    log(tr`Nie udało się zapisać kopii: ${err.message}`);
    res.status(500).json({ ok: false, error: tr("Nie udało się zapisać kopii. Sprawdź, czy na dysku jest wolne miejsce.") });
  }
});

api.post("/backups/restore", (req, res) => {
  if (overLimit(req, res)) return;
  const { id, data } = req.body || {};
  const from = id === undefined ? data : store.backups.read(String(id))?.data;
  if (!from) return res.status(404).json({ ok: false, error: tr("Tej kopii już nie ma albo jest uszkodzona") });
  const now = store.revision(config);
  if (req.get("x-config-rev") !== now) return res.status(409).json({ ok: false, error: tr("Panel zmienił się w tym czasie na innym urządzeniu"), ...configFor("admin") });
  const name = from.settings?.name;
  let next = validateConfig({ pages: from.pages, schedules: from.schedules, settings: name ? { name } : {} }, config);
  if (from.settings?.textsLang && from.settings.textsLang !== lang()) next = relabelConfig(next);
  if (store.revision(next) !== now) {
    try {
      store.backups.save(config, "before");
    } catch (err) {
      log(tr`Nie udało się zapisać kopii: ${err.message}`);
      return res.status(500).json({ ok: false, error: tr("Nie udało się zapisać kopii obecnego panelu, więc nic się nie zmieniło. Sprawdź, czy na dysku jest wolne miejsce.") });
    }
    saveConfig(next);
  }
  res.json({ ok: true, ...configFor("admin") });
});

api.post("/pin", (req, res) => {
  const pin = validatePin(req.body?.pin);
  const g = config.settings?.guest;
  if (pin && g?.pinHash && sec.verifyPin(pin, { pinHash: g.pinHash, pinSalt: g.pinSalt })) {
    return res.status(400).json({ ok: false, error: tr("PIN administratora musi różnić się od PIN-u gościa") });
  }
  const settings = { ...config.settings };
  delete settings.pinHash;
  delete settings.pinSalt;
  if (pin) Object.assign(settings, sec.hashPin(pin));
  saveConfig({ ...config, settings });
  res.json({ ok: true, pinSet: Boolean(pin) });
  setImmediate(() => {
    for (const client of wss.clients) client.close(4002, "PIN");
  });
});

const GUEST_FREE_TYPES = ["media", "volume"];

api.post("/action", async (req, res) => {
  if (overLimit(req, res, MANY_ACTIONS)) return;
  const body = req.body || {};
  let { action, label, emoji, icon, color, buttonId, test } = body;
  if (req.role === "guest") {
    const b = buttonId ? store.guestButtons(config).get(String(buttonId)) : null;
    if (b) ({ action, label, emoji, icon, color } = b);
    else if (!GUEST_FREE_TYPES.includes(action?.type)) return res.status(403).json({ ok: false, error: tr("Tryb gościa: ta akcja jest niedostępna") });
    else { buttonId = ""; label = emoji = icon = color = ""; }
    test = false;
  }
  if (action && CLIENT_ONLY.includes(action.type)) {
    return res.status(400).json({ ok: false, error: tr("Ta akcja działa tylko w panelu") });
  }
  const out = await runAndRecord({
    action,
    label: String(label || action?.type || tr("Akcja")).slice(0, 60),
    emoji: String(emoji || "").slice(0, 16),
    icon: String(icon || "").slice(0, 40),
    color: String(color || "").slice(0, 12),
    buttonId: String(buttonId || "").slice(0, 64),
    source: test ? "test" : req.role === "guest" ? "gość" : "panel",
    quiet: body.quiet === true && action?.type === "volume" && action?.key === "set",
    client: /^[\w-]{1,40}$/.test(String(body.client || "")) ? String(body.client) : "",
    device: ["phone", "tablet", "desktop"].includes(body.device) ? body.device : "",
    values: req.role !== "guest" && body.values && typeof body.values === "object" ? body.values : null,
  });
  const guest = req.role === "guest";
  if (out.ok) return res.json({ ok: true, ...(guest ? {} : { result: out.result }), ms: out.entry.ms });
  res.status(out.status).json({ ok: false, error: guest && out.status >= 500 ? tr("Akcja się nie udała") : out.error });
});

api.get("/devservers", async (req, res) => {
  try {
    res.json({ ok: true, servers: await devservers.list() });
  } catch (err) {
    res.status(503).json({ ok: false, error: tr("Nie udało się sprawdzić serwerów. Spróbuj za chwilę") });
  }
});

api.post("/devservers/stop", async (req, res) => {
  if (overLimit(req, res, MANY_ACTIONS)) return;
  const started = Date.now();
  try {
    const s = await devservers.stop(req.body?.pid, req.body?.port);
    record({ label: tr`Zatrzymano ${s.label}`, icon: "square", color: "rose", source: "panel", type: "open", ok: true, result: tr`Port ${s.port} jest wolny`, ms: Date.now() - started });
    res.json({ ok: true, result: tr`Zatrzymano ${s.label} (port ${s.port})` });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: (err.status && err.message) || tr("Nie udało się zatrzymać") });
  }
});

api.get("/projects", async (req, res) => {
  try {
    res.json({ ok: true, projects: await projects.list() });
  } catch {
    res.status(503).json({ ok: false, error: tr("Nie udało się odczytać projektów. Spróbuj za chwilę") });
  }
});

api.post("/projects/open", async (req, res) => {
  if (overLimit(req, res, MANY_ACTIONS)) return;
  let p;
  try {
    p = await projects.actionFor(req.body?.id, req.body?.how || "code");
  } catch (err) {
    return res.status(err.status || 500).json({ ok: false, error: (err.status && err.message) || tr("Nie udało się otworzyć projektu") });
  }
  const out = await runAndRecord({ action: p.action, label: p.label, icon: p.icon, color: "blue", source: "panel", client: /^[\w-]{1,40}$/.test(String(req.body?.client || "")) ? String(req.body.client) : "", device: ["phone", "tablet", "desktop"].includes(req.body?.device) ? req.body.device : "" });
  if (out.ok) return res.json({ ok: true, result: out.result });
  res.status(out.status).json({ ok: false, error: out.error });
});

api.get("/claude", async (req, res) => {
  claude.bump();
  await claude.poll().catch(() => {});
  res.json({ ok: true, ...claude.snapshot() });
});

api.get("/codex", async (req, res) => {
  await codex.poll();
  res.json({ ok: true, ...codex.snapshot() });
});

api.post("/codex", async (req, res) => {
  if (overLimit(req, res)) return;
  const was = { on: false, notify: true, ...(config.settings?.codex || {}) };
  const next = { on: req.body?.on === undefined ? was.on : req.body.on === true, notify: req.body?.notify === undefined ? was.notify : req.body.notify !== false };
  if (next.on && !codex.installed) return res.status(409).json({ ok: false, error: tr("Nie znalazłem Codexa na tym komputerze") });
  setCodex(next, next.on && !was.on && taskbarPrefs().claude ? { codex: true } : null);
  await codex.poll();
  res.json({ ok: true, ...codex.snapshot() });
});

api.get("/github", async (req, res) => {
  if (github.on && !github.data) await github.read();
  res.json({ ok: true, ...github.snapshot() });
});

api.post("/github", async (req, res) => {
  if (overLimit(req, res)) return;
  const was = githubPrefs();
  const pick = (key) => (typeof req.body?.[key] === "boolean" ? req.body[key] : was[key]);
  saveSettings({ github: { on: pick("on"), notify: pick("notify") } });
  if (github.on !== was.on) await github.toggled();
  else if (req.body?.refresh === true) await github.read();
  res.json({ ok: true, ...github.snapshot() });
});

api.get("/sites", (req, res) => res.json({ ok: true, ...sites.snapshot() }));

api.post("/sites", (req, res) => {
  if (overLimit(req, res)) return;
  const { on, every, notify } = req.body || {};
  saveSites({ ...(typeof on === "boolean" && { on }), ...(SITE_EVERY.includes(every) && { every }), ...(typeof notify === "boolean" && { notify }) });
  res.json({ ok: true, ...sites.snapshot() });
});

api.post("/sites/check", async (req, res) => {
  if (overLimit(req, res)) return;
  await sites.checkNow(String(req.body?.id || ""));
  res.json({ ok: true, ...sites.snapshot() });
});

function siteFrom(body, id = "") {
  const url = siteUrl(body?.url);
  if (sites.list.some((s) => s.url === url && s.id !== id)) throw Object.assign(new Error(tr("Ta strona jest już na liście")), { status: 409 });
  return { url, name: cleanText(body?.name).trim().slice(0, 60) };
}

api.post("/sites/list", (req, res) => {
  if (overLimit(req, res)) return;
  const list = sites.list;
  if (list.length >= MAX_SITES) return res.status(409).json({ ok: false, error: tr`Możesz mieć najwyżej ${MAX_SITES} stron` });
  const site = { id: `s${crypto.randomBytes(5).toString("hex")}`, ...siteFrom(req.body) };
  saveSites({ list: [...list, site] });
  if (sites.on) sites.checkNow(site.id).catch(() => {});
  res.json({ ok: true, id: site.id, ...sites.snapshot() });
});

const oldSite = (req) => {
  const site = sites.list.find((s) => s.id === req.params.id);
  if (!site) throw Object.assign(new Error(tr("Nie ma takiej strony")), { status: 404 });
  return site;
};

api.put("/sites/list/:id", (req, res) => {
  if (overLimit(req, res)) return;
  const was = oldSite(req);
  const site = { id: was.id, ...siteFrom(req.body, was.id) };
  saveSites({ list: sites.list.map((s) => (s.id === was.id ? site : s)) });
  if (sites.on && site.url !== was.url) sites.checkNow(site.id).catch(() => {});
  res.json({ ok: true, ...sites.snapshot() });
});

api.delete("/sites/list/:id", (req, res) => {
  if (overLimit(req, res)) return;
  const was = oldSite(req);
  saveSites({ list: sites.list.filter((s) => s.id !== was.id) });
  res.json({ ok: true, ...sites.snapshot() });
});

api.get("/calendar", async (req, res) => {
  if (calendar.on) await calendar.read();
  res.json({ ok: true, ...calendar.snapshot() });
});

api.post("/calendar", async (req, res) => {
  if (overLimit(req, res)) return;
  const was = calendarPrefs();
  const { on, lead, refresh } = req.body || {};
  saveSettings({ calendar: { on: typeof on === "boolean" ? on : was.on, lead: LEADS.includes(lead) ? lead : was.lead } });
  if (calendar.on !== was.on) await calendar.toggled();
  else if (refresh === true && calendar.on) await calendar.read({ force: true });
  calendar.send();
  res.json({ ok: true, ...calendar.snapshot() });
});

api.post("/calendar/list", async (req, res) => {
  if (overLimit(req, res)) return;
  if (!calendar.on) return res.status(409).json({ ok: false, error: tr("Kalendarz jest wyłączony") });
  await calendar.add({ url: req.body?.url, name: cleanText(req.body?.name) });
  res.json({ ok: true, ...calendar.snapshot() });
});

api.delete("/calendar/list/:id", (req, res) => {
  if (overLimit(req, res)) return;
  calendar.remove(req.params.id);
  res.json({ ok: true, ...calendar.snapshot() });
});

api.get("/worktime", (req, res) => {
  const projects = worktime.report(String(req.query.from || ""), String(req.query.to || ""));
  res.json({ ok: true, ...worktime.snapshot(), projects });
});

api.post("/worktime", (req, res) => {
  if (overLimit(req, res)) return;
  if (typeof req.body?.on === "boolean") saveSettings({ worktime: { on: req.body.on } });
  worktime.tick();
  worktime.send();
  res.json({ ok: true, ...worktime.snapshot() });
});

api.post("/worktime/project", (req, res) => {
  if (overLimit(req, res)) return;
  worktime.rename(String(req.body?.from || ""), req.body?.to);
  res.json({ ok: true, ...worktime.snapshot() });
});

api.delete("/worktime/project", (req, res) => {
  if (overLimit(req, res)) return;
  worktime.drop(String(req.body?.name || ""));
  res.json({ ok: true, ...worktime.snapshot() });
});

api.post("/worktime/day", (req, res) => {
  if (overLimit(req, res)) return;
  const { project, day, minutes } = req.body || {};
  worktime.set(project, String(day || ""), minutes);
  res.json({ ok: true, ...worktime.snapshot() });
});

function setCodex(next, bar = null) {
  const was = codex.on;
  saveSettings({ codex: next, ...(bar && { taskbar: validateTaskbar(bar, taskbarPrefs()) }) });
  if (codex.on !== was) codex.toggled().then(() => applyTaskbar());
  else if (bar) applyTaskbar();
}

function pushState(req) {
  return {
    ok: true,
    https: { on: push.https, running: secure.listening, port: HTTPS_PORT, urls: secure.urls(), fingerprint: secure.fingerprint },
    key: push.https ? push.publicKey() : "",
    devices: push.list(),
    secure: Boolean(req.secure),
  };
}

api.get("/push", (req, res) => res.json(pushState(req)));

function widgetUrls() {
  const ips = lanAddresses({ withVirtual: false }).filter(x509.privateIp);
  const name = os.hostname().toLowerCase().replace(/[^a-z0-9-]/g, "");
  return [
    ...ips.slice(0, 1).map((a) => `http://${a}:${PORT}`),
    ...(push.https ? ips.slice(0, 1).map((a) => `https://${a}:${HTTPS_PORT}`) : []),
    ...(name ? [`http://${name}.local:${PORT}`] : []),
  ];
}

api.get("/widget/key", (req, res) => res.json({ ok: true, ...widget.status(), urls: widgetUrls() }));

api.post("/widget/key", (req, res) => {
  if (overLimit(req, res)) return;
  const urls = widgetUrls();
  if (!urls.length) return res.status(409).json({ ok: false, error: tr("Deckly nie widzi domowej sieci. Połącz komputer z siecią i spróbuj jeszcze raz") });
  const key = widget.create();
  res.set("Cache-Control", "no-store");
  res.json({ ok: true, ...widget.status(), urls, script: widgetScript({ urls, key }) });
});

api.delete("/widget/key", (req, res) => {
  widget.revoke();
  res.json({ ok: true, ...widget.status(), urls: widgetUrls() });
});

api.post("/push/setup", async (req, res) => {
  if (overLimit(req, res)) return;
  const on = req.body?.on !== false;
  if (!on) {
    push.setHttps(false);
    secure.stop();
    return res.json(pushState(req));
  }
  const err = await secure.start();
  if (err) return res.status(500).json({ ok: false, error: err });
  push.setHttps(true);
  res.json(pushState(req));
});

api.post("/push/subscribe", (req, res) => {
  if (overLimit(req, res)) return;
  if (!push.https) return res.status(409).json({ ok: false, error: tr("Najpierw włącz bezpieczny adres") });
  const device = push.subscribe(req.body, { ua: req.headers["user-agent"] });
  claude.poll().catch(() => {});
  codex.poll();
  res.json({ ok: true, device, devices: push.list() });
});

api.post("/push/prefs", (req, res) => {
  if (overLimit(req, res)) return;
  const device = push.setPrefs(String(req.body?.id || ""), req.body?.prefs);
  res.json({ ok: true, device, devices: push.list() });
});

api.post("/push/test", async (req, res) => {
  if (overLimit(req, res)) return;
  const id = String(req.body?.id || "");
  if (!push.list().some((d) => d.id === id)) return res.status(404).json({ ok: false, error: tr("Nie ma takiego urządzenia") });
  const sent = await push.broadcast({ title: "Deckly", body: tr("Powiadomienia działają. Tak przyjdzie na przykład „Claude czeka na Ciebie”."), tag: "deckly-test", url: "/", badge: waitingCount() }, (p, d) => d.id === id);
  if (!sent) return res.status(502).json({ ok: false, error: tr("Telefon nie odebrał powiadomienia. Sprawdź, czy ma internet, i spróbuj jeszcze raz") });
  res.json({ ok: true, devices: push.list() });
});

api.delete("/push/:id", (req, res) => {
  if (!push.remove(String(req.params.id || ""))) return res.status(404).json({ ok: false, error: tr("Nie ma takiego urządzenia") });
  res.json({ ok: true, devices: push.list() });
});

api.post("/claude/statusline", (req, res) => {
  if (!isLocal(req)) return res.status(403).json({ ok: false, error: tr("To ustawisz tylko na komputerze z Claude Code") });
  try {
    claude.statusLineSetup();
    claude.send();
    res.json({ ok: true, ...claude.snapshot() });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: (err.status && err.message) || tr("Nie udało się zmienić ustawień Claude Code") });
  }
});

api.get("/notifications", (req, res) => res.json({ ok: true, list: notices }));

api.get("/fans", (req, res) => res.json({ ok: true, ...fans.public() }));

api.post("/fans", async (req, res) => {
  if (overLimit(req, res)) return;
  if (!pc.can.admin) return res.status(409).json({ ok: false, error: tr("Ta akcja nie działa na tym komputerze") });
  try {
    const op = req.body?.op;
    if (op === "start") return res.json({ ok: true, ...(await fans.start()) });
    if (op === "stop") return res.json({ ok: true, ...fans.stop() });
    if (op === "remove") return res.json({ ok: true, ...(await fans.remove()) });
    if (op === "curve") return res.json({ ok: true, ...fans.setCurve(req.body.points) });
    if (op === "name") return res.json({ ok: true, ...fans.setName(req.body.id, req.body.name) });
    if (op === "confirm") return res.json({ ok: true, ...fans.setConfirm(req.body.on) });
    res.json({ ok: true, ...fans.command(req.body) });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: (err.status && err.message) || tr("Nie udało się") });
  }
});

async function diskChoices() {
  let vols = volumesFresh();
  if (!vols) vols = (await sysmon.get().catch(() => null))?.disk?.volumes || [];
  return flyout
    .diskList(vols)
    .map((v) => ({ id: v.id, label: String(v.label || "").slice(0, 32), size: v.size, free: v.free }))
    .sort((a, b) => a.id.localeCompare(b.id));
}
api.get("/taskbar", async (req, res) => res.json({ ok: true, taskbar: taskbarPrefs(), gpu: Boolean(gpu.available), app: TRAY, disks: await diskChoices() }));

api.post("/taskbar", (req, res) => {
  if (overLimit(req, res)) return;
  try {
    const next = validateTaskbar(req.body, taskbarPrefs());
    desktop.setTaskbarStats(next.on);
    saveSettings({ taskbar: next });
    if (req.body.codex === true && codex.installed && !codex.on) setCodex({ notify: true, ...(config.settings?.codex || {}), on: true });
    applyTaskbar();
    res.json({ ok: true, taskbar: next, gpu: Boolean(gpu.available), app: TRAY });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: (err.status && err.message) || tr("Nie udało się zapisać") });
  }
});

api.post("/presets", async (req, res) => {
  if (overLimit(req, res, MANY_ACTIONS)) return;
  const buttonId = String(req.body?.buttonId || "").slice(0, 64);
  const op = req.body?.op === "forget" ? "forget" : "restore";
  if (!presets.has(buttonId)) return res.status(404).json({ ok: false, error: tr("Ten preset nie ma już czego przywracać") });
  if (op === "forget") {
    presets.forget(buttonId);
    return res.json({ ok: true });
  }
  try {
    res.json({ ok: true, ...(await bringBack(buttonId)) });
  } catch (err) {
    res.status(500).json({ ok: false, error: tr("Nie udało się przywrócić") });
  }
});

api.post("/guest", (req, res) => {
  if (!sec.pinRequired(config.settings)) {
    return res.status(400).json({ ok: false, error: tr("Najpierw ustaw swój PIN") });
  }
  const { pin, pages, remove } = req.body || {};
  const settings = { ...config.settings };
  const closeGuests = () =>
    setImmediate(() => {
      for (const c of wss.clients) if (c.role === "guest") c.close(4002, "PIN");
    });
  if (remove === true) {
    delete settings.guest;
    saveConfig({ ...config, settings });
    closeGuests();
    return res.json({ ok: true, guest: null });
  }
  const guest = { ...(settings.guest || {}) };
  const newPin = validatePin(pin);
  if (newPin) {
    if (sec.verifyPin(newPin, config.settings)) return res.status(400).json({ ok: false, error: tr("PIN gościa musi różnić się od PIN-u administratora") });
    Object.assign(guest, sec.hashPin(newPin));
  }
  if (!guest.pinHash) return res.status(400).json({ ok: false, error: tr("Podaj PIN gościa (4-12 cyfr)") });
  if (pages !== undefined) {
    if (!Array.isArray(pages)) return res.status(400).json({ ok: false, error: tr("Nieprawidłowa lista stron") });
    const ids = new Set(config.pages.map((p) => p.id));
    guest.pages = [...new Set(pages.map(String))].filter((id) => ids.has(id)).slice(0, 30);
  }
  settings.guest = guest;
  saveConfig({ ...config, settings });
  if (newPin) closeGuests();
  res.json({ ok: true, guest: store.publicConfig(config).settings.guest });
});

api.get("/audio", async (req, res) => {
  try {
    const data = await readAudio();
    const apps = (data.apps || []).map(({ path: file, ...a }) => {
      if (a.proc && file) sysmon.remember(a.proc, file, a.name);
      return { ...a, icon: Boolean(file) };
    });
    res.json({ ok: true, devices: data.devices || [], apps, mic: data.mic });
  } catch (err) {
    res.status(503).json({ ok: false, error: tr`Mikser jest niedostępny (${err.message})` });
  }
});

api.post("/audio", async (req, res) => {
  if (overLimit(req, res)) return;
  try {
    const result = await execute({ ...(req.body || {}), type: "audio" });
    live.poke(300);
    res.json({ ok: true, result });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message || tr("Nie udało się") });
  }
});

api.get("/projects/branches", async (req, res) => {
  if (overLimit(req, res, MANY_ACTIONS)) return;
  try {
    res.json({ ok: true, branches: await projects.branches(req.query.id) });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: (err.status && err.message) || tr("Nie udało się odczytać gałęzi") });
  }
});

const GIT_RECORD = { fetch: ["refresh-cw", N("Git, sprawdzenie zmian")], pull: ["download", N("Git, pobranie zmian")], push: ["upload", N("Git, wysłanie zmian")], switch: ["git-branch", N("Git, zmiana gałęzi")] };

api.post("/projects/git", async (req, res) => {
  if (overLimit(req, res, MANY_ACTIONS)) return;
  const { id, op, branch } = req.body || {};
  const started = Date.now();
  const [icon, title] = GIT_RECORD[op] || [];
  const note = (more) => icon && record({ label: tr(title), icon, color: "blue", source: "panel", type: "git", ms: Date.now() - started, ...more });
  inflight += 1;
  try {
    const { name, result, git } = await projects.gitDo(id, String(op || ""), String(branch || ""));
    note({ ok: true, result: [name, result].filter(Boolean).join(", ") });
    res.json({ ok: true, git });
  } catch (err) {
    const error = (err.status && err.message) || tr("Git zakończył się błędem");
    note({ ok: false, error });
    res.status(err.status || 500).json({ ok: false, error });
  } finally {
    inflight -= 1;
  }
});

api.get("/tasks/:id", (req, res) => {
  const task = tasks.output(String(req.params.id));
  if (!task) return res.status(404).json({ ok: false, error: tr("Nie ma już wyniku tego polecenia") });
  res.json({ ok: true, now: Date.now(), task });
});

api.delete("/tasks/:id", (req, res) => {
  if (overLimit(req, res, MANY_ACTIONS)) return;
  if (!tasks.stop(String(req.params.id))) return res.status(404).json({ ok: false, error: tr("To polecenie już się skończyło") });
  res.json({ ok: true });
});

const CLIP_MAX = 20000;

api.get("/clipboard", async (req, res) => {
  try {
    const text = await pc.clipboard.read();
    res.json({ ok: true, text: text.slice(0, CLIP_MAX), truncated: text.length > CLIP_MAX });
  } catch (err) {
    res.status(503).json({ ok: false, error: tr`Nie udało się odczytać schowka (${err.message})` });
  }
});

api.post("/clipboard", async (req, res) => {
  const text = cleanText(req.body?.text ?? "");
  if (!text.trim()) return res.status(400).json({ ok: false, error: tr("Pusty tekst") });
  if (text.length > CLIP_MAX) return res.status(400).json({ ok: false, error: tr`Za długi tekst (maks. ${CLIP_MAX} znaków)` });
  try {
    await pc.clipboard.write(text);
    res.json({ ok: true });
  } catch (err) {
    res.status(503).json({ ok: false, error: tr`Nie udało się zapisać schowka (${err.message})` });
  }
});

const clipState = () => ({ ok: true, on: config.settings?.clipHistory === true, items: clipLog.list() });
const noClipLog = (res) => !pc.can.cliplog && res.status(409).json({ ok: false, error: tr("Historia schowka nie działa na tym komputerze") });
const clipGone = (res) => res.status(404).json({ ok: false, error: tr("Tego tekstu nie ma już w historii") });

api.get("/clipboard/history", (req, res) => noClipLog(res) || res.json(clipState()));

api.post("/clipboard/history", (req, res) => {
  if (noClipLog(res) || overLimit(req, res)) return;
  saveSettings({ clipHistory: req.body?.on === true });
  clipLog.apply();
  res.json(clipState());
});

api.get("/clipboard/history/:id", (req, res) => {
  const text = clipLog.text(String(req.params.id));
  if (text === null) return clipGone(res);
  res.json({ ok: true, text });
});

api.delete("/clipboard/history", (req, res) => {
  clipLog.clear();
  res.json(clipState());
});

api.delete("/clipboard/history/:id", (req, res) => {
  if (!clipLog.remove(String(req.params.id))) return clipGone(res);
  res.json(clipState());
});

api.get("/timers", (req, res) => res.json({ ok: true, now: Date.now(), timers: timers.list() }));

api.post("/timers", (req, res) => {
  const { seconds, minutes, then, button, label } = req.body || {};
  if (then === "button") {
    const b = findButton(String(button || ""));
    if (!b || CLIENT_ONLY.includes(b.action?.type)) return res.status(400).json({ ok: false, error: tr("Wybierz przycisk wykonywany na komputerze") });
  }
  const timer = timers.start({ seconds, minutes, then, button, label: cleanText(label ?? "").trim(), source: "panel" });
  res.json({ ok: true, now: Date.now(), timer });
});

api.patch("/timers/:id", (req, res) => {
  const timer = timers.extend(String(req.params.id), req.body?.seconds);
  res.json({ ok: true, now: Date.now(), timer });
});

api.delete("/timers/:id", (req, res) => {
  if (!timers.cancel(String(req.params.id))) return res.status(404).json({ ok: false, error: tr("Ten minutnik już się skończył") });
  res.json({ ok: true });
});

api.post("/focus", (req, res) => {
  if (overLimit(req, res)) return;
  const body = req.body || {};
  const was = focusPrefs();
  const flag = (key) => (typeof body[key] === "boolean" ? body[key] : was[key]);
  const minutes = body.minutes === undefined ? was.minutes : body.minutes;
  const { preset = "", ...rest } = validateAction({ type: "focus", minutes, mute: flag("mute"), preset: body.preset === undefined ? was.preset : body.preset });
  const choice = { minutes: rest.minutes, mute: rest.mute === true, preset, waiting: flag("waiting"), project: worktime.on ? cleanText(body.project) : "" };
  startFocus(choice);
  if (body.remember === true) saveSettings({ focusMode: choice });
  res.json({ ok: true, now: Date.now(), ...focus.snapshot() });
});

api.patch("/focus", (req, res) => {
  focus.extend(req.body?.seconds);
  res.json({ ok: true, now: Date.now(), ...focus.snapshot() });
});

api.delete("/focus", (req, res) => {
  if (!focus.finish()) return res.status(404).json({ ok: false, error: tr("Skupienie już się skończyło") });
  res.json({ ok: true, now: Date.now(), ...focus.snapshot() });
});

api.get("/history", (req, res) => res.json({ ok: true, history }));

api.delete("/history", (req, res) => {
  history.length = 0;
  broadcast({ type: "history-cleared" });
  res.json({ ok: true });
});

api.get("/live", (req, res) => res.json({ ok: true, ...liveFor(req.role) }));

api.get("/apps", async (req, res, next) => {
  try {
    const list = await apps.getList({ refresh: req.query.refresh === "1" });
    res.json({ ok: true, apps: list });
  } catch (err) {
    next(Object.assign(new Error(tr("Nie udało się odczytać listy aplikacji")), { status: 503, expose: true, cause: err }));
  }
});

api.get("/appicon", async (req, res) => {
  const size = Number(req.query.s) || 96;
  let source = null;
  if (typeof req.query.app === "string" && req.query.app.length <= 400) source = { app: req.query.app };
  else if (typeof req.query.proc === "string" && /^[\w .+-]{1,80}$/.test(req.query.proc)) {
    const file = sysmon.procPath(req.query.proc);
    if (file) source = { file };
  }
  const buf = source ? await apps.icon(source, size).catch(() => null) : null;
  if (!buf) return res.status(404).json({ ok: false, error: tr("Brak ikony") });
  const type = imageType(buf);
  res.set("Cache-Control", "private, max-age=86400");
  if (type === "image/svg+xml") res.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.type(type).send(buf);
});

api.get("/sys", async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await sysmon.get()) });
  } catch (err) {
    next(Object.assign(new Error(tr("Nie udało się odczytać danych systemu")), { status: 503, expose: true, cause: err }));
  }
});

api.get("/sys/more", async (req, res) => {
  try {
    pollWindowed();
    const [sys, dev] = await Promise.all([sysmon.get().catch(() => null), freshDevList()]);
    if (Array.isArray(sys?.disk?.volumes)) lastVolumes = { at: Date.now(), list: sys.disk.volumes };
    const more = flyout.gaugeMore({ stats: live.stats, cores: live.cores, long: live.long, sys, volumes: sys?.disk?.volumes, dev, windowed: windowedFresh(), disks: taskbarPrefs().disks, now: Date.now() });
    delete more.net;
    res.json({ ok: true, more });
  } catch {
    res.status(503).json({ ok: false, error: tr("Nie udało się odczytać szczegółów") });
  }
});

api.post("/sys/act", async (req, res) => {
  if (overLimit(req, res, MANY_ACTIONS)) return;
  try {
    res.json({ ok: true, result: await flyAction(req.body?.id) });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: (err.status && err.message) || tr("Nie udało się") });
  }
});

const HISTORY_RANGES = new Set([60, 600, 3600]);
api.get("/sys/history", (req, res) => {
  const range = Number(req.query.range);
  if (!HISTORY_RANGES.has(range)) return res.status(400).json({ ok: false, error: tr("Nieznany zakres historii") });
  res.json({ ok: true, now: Date.now(), ...live.history(range, 120) });
});

api.get("/hardware", async (req, res, next) => {
  try {
    res.json({ ok: true, hardware: await hardwareInfo({ refresh: req.query.refresh === "1" }) });
  } catch (err) {
    next(Object.assign(new Error(tr("Nie udało się odczytać podzespołów")), { status: 503, expose: true, cause: err }));
  }
});

api.post("/media/source", async (req, res) => {
  const id = cleanText(req.body?.id ?? "").trim();
  const known = (live.media?.sessions || []).some((s) => s.id === id);
  if (id && !known) return res.status(400).json({ ok: false, error: tr("To źródło już nie odtwarza") });
  try {
    await setMediaSource(id);
    live.poke(100);
    res.json({ ok: true });
  } catch (err) {
    res.status(503).json({ ok: false, error: tr`Nie udało się zmienić źródła (${err.message})` });
  }
});

const smartErr = (res, err) => {
  if (!err?.status) console.error(err);
  res.status(err?.status || 500).json({ ok: false, error: err?.status ? err.message : tr("Błąd smarthome") });
};

api.get("/smarthome", (req, res) => res.json({ ok: true, ...smarthome.status() }));

api.post("/smarthome", async (req, res) => {
  const { accessId, accessSecret, region } = req.body || {};
  try {
    await tuya.connect({ accessId, accessSecret, region });
    res.json({ ok: true, ...smarthome.status(), devices: await smarthome.devices() });
  } catch (err) {
    smartErr(res, err);
  }
});

api.delete("/smarthome", (req, res) => {
  tuya.disconnect();
  res.json({ ok: true, ...smarthome.status() });
});

api.post("/smarthome/ha", async (req, res) => {
  if (overLimit(req, res)) return;
  try {
    await homeAssistant.connect({ url: req.body?.url, token: req.body?.token });
    res.json({ ok: true, ...smarthome.status(), devices: await smarthome.devices() });
  } catch (err) {
    smartErr(res, err);
  }
});

api.delete("/smarthome/ha", (req, res) => {
  homeAssistant.disconnect();
  res.json({ ok: true, ...smarthome.status() });
});

const smartIdsOf = (a, set) => {
  if (a?.type === "smart") set.add(a.device);
  else if (a?.type === "macro") for (const s of a.steps || []) smartIdsOf(s.action, set);
  return set;
};

api.get("/smarthome/devices", async (req, res) => {
  try {
    let devices = await smarthome.devices({ refresh: req.query.refresh === "1" && req.role !== "guest" });
    if (req.role === "guest") {
      const ids = new Set();
      for (const b of store.guestButtons(config).values()) smartIdsOf(b.action, ids);
      devices = devices.filter((d) => ids.has(d.id));
    }
    res.json({ ok: true, devices });
  } catch (err) {
    smartErr(res, err);
  }
});

api.get("/system/startup", async (req, res) => {
  const st = await autostart.status().catch(() => ({ autostart: false, desktop: false, startmenu: false }));
  res.json({ ok: true, local: isLocal(req), tray: TRAY, managed: MANAGED, ...st });
});

api.get("/system/needs", async (req, res) => {
  const needs = await pc.needs().catch(() => ({ session: "", items: [], command: "" }));
  res.json({ ok: true, ...needs });
});

api.get("/diagnostics", async (req, res) => {
  if (overLimit(req, res)) return;
  const [needs, log] = await Promise.all([pc.needs().catch(() => ({ items: [] })), diagnostics.serviceLog({ dir: desktop.dataDir(), tray: TRAY })]);
  const hostname = os.hostname();
  const text = diagnostics.report({
    version: pkg.version,
    mode: process.env.APP_HOST_MODE === "installed" ? "installed" : MANAGED ? "project folder, started by the app" : "project folder, started in a console",
    system: diagnostics.systemName(),
    lang: lang(),
    counts: {
      pages: config.pages.length,
      buttons: config.pages.reduce((n, p) => n + p.buttons.length, 0),
      schedules: (config.schedules || []).length,
      clients: clientList().length,
    },
    pin: sec.pinRequired(config.settings),
    can: pc.can,
    features: { worker: pc.ready, media: pc.hasMedia, gpu: gpu.available },
    needs,
    log,
    redact: diagnostics.redactor({ names: [hostname, hostname.split(".")[0], diagnostics.userName()] }),
  });
  res.json({ ok: true, text });
});

api.post("/system/startup", async (req, res) => {
  if (!isLocal(req)) return res.status(403).json({ ok: false, error: tr("Tę opcję można zmienić tylko na komputerze z panelem") });
  const { autostart: on, desktop: desk, startmenu } = req.body || {};
  try {
    let st = await autostart.status();
    if (typeof on === "boolean") st = await autostart.setAutostart(on);
    if (typeof desk === "boolean") st = await autostart.setDesktopShortcut(desk);
    if (typeof startmenu === "boolean") st = await autostart.setStartMenu(startmenu);
    trayAutostart = st.autostart;
    updateTray();
    res.json({ ok: true, local: true, tray: TRAY, managed: MANAGED, ...st });
  } catch (err) {
    res.status(500).json({ ok: false, error: tr`Nie udało się zapisać skrótu. ${err.message}` });
  }
});

api.get("/clients", (req, res) => res.json({ ok: true, list: clientList() }));

const onlineDevices = () => new Set([...wss.clients].filter((c) => c.readyState === 1 && c.deviceId).map((c) => c.deviceId));
const configIds = () => ({
  pageIds: new Set(config.pages.map((p) => p.id)),
  buttonIds: new Set(config.pages.flatMap((p) => p.buttons.map((b) => b.id))),
});

api.get("/devices", (req, res) => {
  const on = onlineDevices();
  const list = devices.list.map((d) => devices.view(d, on.has(d.id))).sort((a, b) => Number(b.online) - Number(a.online) || b.seen - a.seen);
  res.json({ ok: true, list });
});

api.patch("/devices/:id", (req, res) => {
  if (overLimit(req, res)) return;
  const id = String(req.params.id || "");
  if (!devices.get(id)) return res.status(404).json({ ok: false, error: tr("Nie ma takiego urządzenia") });
  let d;
  try {
    d = devices.update(id, req.body || {}, configIds());
  } catch {
    return res.status(500).json({ ok: false, error: tr("Nie udało się zapisać ustawień urządzenia") });
  }
  devices.tidy(id, onlineDevices());
  deviceChanged(id);
  res.json({ ok: true, device: devices.view(d, onlineDevices().has(id)) });
});

api.delete("/devices/:id", (req, res) => {
  if (overLimit(req, res)) return;
  const id = String(req.params.id || "");
  if (onlineDevices().has(id)) return res.status(409).json({ ok: false, error: tr("To urządzenie jest teraz połączone. Możesz przywrócić jego ustawienia domyślne.") });
  let removed;
  try {
    removed = devices.remove(id);
  } catch {
    return res.status(500).json({ ok: false, error: tr("Nie udało się usunąć urządzenia") });
  }
  if (!removed) return res.status(404).json({ ok: false, error: tr("Nie ma takiego urządzenia") });
  sendAdmins({ type: "devices" });
  res.json({ ok: true });
});

api.post("/app/update", (req, res) => {
  if (overLimit(req, res)) return;
  if (!appUpdate.run()) return res.status(404).json({ ok: false, error: tr("Nie ma teraz nowej wersji do zainstalowania") });
  res.json({ ok: true, update: appUpdate.snapshot() });
});

api.post("/app/quit", (req, res) => {
  if (!isLocal(req)) return res.status(403).json({ ok: false, error: tr("Deckly można zamknąć tylko na komputerze z panelem") });
  const restart = req.body?.restart === true;
  if (restart && !MANAGED && !desktop.hostExe()) {
    return res.status(409).json({ ok: false, error: tr("W oknie konsoli uruchom Deckly ponownie sam") });
  }
  res.json({ ok: true, restart });
  setTimeout(() => shutdown({ restart }), 150);
});

api.post("/lang", (req, res) => {
  if (overLimit(req, res)) return;
  const want = String(req.body?.lang || "");
  if (want !== "auto" && !i18n.LANGS.includes(want)) return res.status(400).json({ ok: false, error: tr("Nieznany język") });
  saveSettings({ lang: want });
  applyLang();
  res.json({ ok: true, setting: want, lang: lang() });
});

api.get("/qr", async (req, res) => {
  const url = String(req.query.url || "");
  if (!/^https?:\/\/[\w.:[\]-]+(\/[\w./-]*)?(\?open=[a-z]+)?$/.test(url) || url.length > 200) {
    return res.status(400).json({ ok: false, error: tr("Nieprawidłowy adres") });
  }
  const svg = await QRCode.toString(url, {
    type: "svg",
    margin: 1,
    width: 240,
    color: { dark: "#0a1230", light: "#ffffff" },
  });
  res.type("image/svg+xml").send(svg);
});

api.get("/export", (req, res) => {
  const { pages, schedules, settings } = store.publicConfig(config);
  const { name, textsLang } = settings;
  const day = new Date().toISOString().slice(0, 10);
  res.set("Content-Disposition", `attachment; filename="${tr`deckly-kopia-${day}.json`}"`);
  res.json({ version: 2, exportedAt: new Date().toISOString(), settings: { name, textsLang }, pages, schedules });
});

api.use((req, res) => res.status(404).json({ ok: false, error: tr("Nie znaleziono") }));

app.use("/api", api);

app.get(["/deckly.mobileconfig", "/deckly-ca.crt"], (req, res) => {
  const der = secure.caDer();
  if (!der) return res.status(404).type("text/plain; charset=utf-8").send(tr("Najpierw włącz bezpieczny adres w Ustawieniach, w sekcji Powiadomienia."));
  res.set("Cache-Control", "no-store");
  if (req.path.endsWith(".mobileconfig")) {
    res.set("Content-Disposition", 'attachment; filename="Deckly.mobileconfig"');
    return res.type("application/x-apple-aspen-config").send(x509.mobileconfig(der, { label: os.hostname() }));
  }
  res.set("Content-Disposition", 'attachment; filename="Deckly.crt"');
  res.type("application/x-x509-ca-cert").send(der);
});

app.get("/lang.js", (req, res) => {
  res.set("Cache-Control", "no-cache");
  res.type("text/javascript; charset=utf-8").send(`${i18n.panelScript()}\nwindow.DECKLY_PLATFORM = ${JSON.stringify({ id: pc.id, can: pc.can })};\n`);
});

app.get("/manifest.webmanifest", (req, res) => {
  res.set("Cache-Control", "no-cache");
  res.type("application/manifest+json; charset=utf-8").send(JSON.stringify(webManifest()));
});

app.use(staticText(path.join(__dirname, "public")));
app.use(
  express.static(path.join(__dirname, "public"), {
    setHeaders(res, filePath) {
      if (/\.(woff2|png)$/i.test(filePath)) res.set("Cache-Control", "public, max-age=604800");
      else res.set("Cache-Control", "no-cache");
    },
  })
);

app.use((err, req, res, next) => {
  let status = err.status || err.statusCode || 500;
  let error = tr("Błąd serwera");
  if (err.type === "entity.parse.failed") error = tr("Nieprawidłowy JSON");
  else if (err.type === "entity.too.large") error = tr("Za duże dane");
  else if (err instanceof ValidationError || status < 500 || err.expose === true) error = err.message;
  if (status >= 500) console.error(err);
  if (status < 400) status = 500;
  res.status(status).json({ ok: false, error });
});

const server = http.createServer(app);
const wss = new WebSocketServer({
  server,
  path: "/ws",
  maxPayload: 16 * 1024,
  handleProtocols: (protocols) => (protocols.has("deck.v2") ? "deck.v2" : false),
  verifyClient: ({ req }, cb) => {
    const ok = sec.hostAllowed(req.headers.host, extraHosts()) && sec.originAllowed(req.headers.origin, req.headers.host);
    cb(ok, ok ? undefined : 403);
  },
});

wss.on("error", () => {});

const secure = new SecureServer({ dir: path.join(desktop.dataDir(), "https"), port: HTTPS_PORT, app, wss, addresses: lanAddresses });

wss.on("connection", (ws, req) => {
  ws.on("error", () => ws.terminate());
  ws.viaTls = Boolean(req.socket.encrypted);
  let role = "admin";
  if (sec.waitsForPin(req, config.settings)) {
    ws.close(4003, "SETUP");
    return;
  }
  if (sec.pinRequired(config.settings)) {
    const ip = sec.clientIp(req);
    const pin = sec.pinFromProtocols(req.headers["sec-websocket-protocol"]);
    const locked = authLimiter.retryAfter(ip);
    role = locked ? null : sec.roleFor(pin, config.settings);
    if (!role) {
      if (!locked && pin) authLimiter.fail(ip);
      ws.close(4001, "PIN");
      return;
    }
  }
  ws.role = role;
  ws.isAlive = true;
  ws.ip = sec.clientIp(req);
  ws.local = ["127.0.0.1", "::1"].includes(ws.ip);
  ws.device = desktop.deviceKind(req.headers["user-agent"]);
  ws.since = Date.now();
  const known = devices.touch(parseHello(req.headers["sec-websocket-protocol"]), { ua: req.headers["user-agent"], local: ws.local, guest: role === "guest", online: onlineDevices(), ip: ws.ip });
  ws.deviceId = known?.device.id || "";
  if (role === "admin") devices.tidy(ws.deviceId, onlineDevices());
  ws.on("close", () => {
    handleInput.release(ws);
    viz.drop(ws);
    clientsChanged();
  });
  clientsChanged();
  ws.inputLimiter = new sec.RateLimiter({ capacity: 240, refillPerSec: 150 });
  ws.pingLimiter = new sec.RateLimiter({ capacity: 6, refillPerSec: 1 });
  ws.on("pong", () => (ws.isAlive = true));
  ws.on("message", (data) => {
    if (data.length > 4096 && ws.role !== "admin") return;
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (msg && msg.type === "ping") {
      const t = Number(msg.t);
      if (Number.isFinite(t) && ws.pingLimiter.take("ws") && ws.readyState === 1) ws.send(JSON.stringify({ type: "pong", t }));
      return;
    }
    if (ws.role !== "admin") return;
    if (msg && msg.type === "input") handleInput(ws, msg);
    else if (msg && msg.type === "fast" && ws.pingLimiter.take("fast")) {
      const on = msg.on === true;
      if (on !== Boolean(ws.fast)) {
        ws.fast = on;
        if (on) live.speedUp();
      }
    }
    else if (msg && msg.type === "viz" && ws.pingLimiter.take("viz")) viz.want(ws, msg.on === true);
  });
  if (role === "admin") services.poll().catch(() => {});
  const snap = { ...liveFor(role), presets: presets.list(), services: services.snapshot(), claude: claude.snapshot(), codex: codex.snapshot(), github: github.snapshot(), sites: sites.snapshot(), calendar: calendar.snapshot(), worktime: worktime.snapshot(), focusMode: focus.snapshot(), notices, viz: viz.available, update: appUpdate.snapshot() };
  if (role === "guest") {
    delete snap.viz;
    delete snap.update;
    delete snap.claude;
    delete snap.codex;
    delete snap.github;
    delete snap.sites;
    delete snap.calendar;
    delete snap.worktime;
    delete snap.focusMode;
    delete snap.notices;
    delete snap.presets;
    delete snap.services;
  }
  const device = ws.deviceId ? devices.view(devices.get(ws.deviceId), true) : null;
  ws.send(JSON.stringify({ type: "hello", ...snap, ...configFor(role), timers: timers.list(), tasks: role === "guest" ? tasks.list().filter((task) => forGuest({ type: "task", task })) : tasks.list(), role, device, version: pkg.version, build: updater?.build || pkg.version, lang: lang() }));
});

function sendAdmins(msg) {
  const data = JSON.stringify(msg);
  for (const c of wss.clients) if (c.readyState === 1 && c.role === "admin") c.send(data);
}

function deviceChanged(id) {
  const d = devices.get(id);
  if (d) {
    const data = JSON.stringify({ type: "device", device: devices.view(d, true) });
    for (const c of wss.clients) if (c.readyState === 1 && c.deviceId === id) c.send(data);
  }
  sendAdmins({ type: "devices", id });
}

const forGuest = (msg) => sec.guestMessage(msg, () => store.guestButtons(config));

function liveFor(role) {
  const snap = live.snapshot();
  if (role !== "guest") return snap;
  const out = { ...snap, running: forGuest({ type: "running", ids: snap.running }).ids };
  delete out.focus;
  delete out.recentApps;
  return out;
}

function broadcast(msg) {
  if (msg?.type === "media") sendThumbs(msg.media);
  const data = JSON.stringify(msg);
  let guestData;
  for (const client of wss.clients) {
    if (client.readyState !== 1) continue;
    if (client.role === "guest") {
      if (guestData === undefined) {
        const g = forGuest(msg);
        guestData = g ? JSON.stringify(g) : null;
      }
      if (guestData) client.send(guestData);
    } else client.send(data);
  }
}

function sendLocal(msg) {
  const data = JSON.stringify(msg);
  let n = 0;
  for (const client of wss.clients) {
    if (client.readyState === 1 && client.local && client.role === "admin") {
      client.send(data);
      n += 1;
    }
  }
  return n;
}

function clientList() {
  const byKey = new Map();
  for (const ws of wss.clients) {
    if (ws.readyState !== 1 || ws.local || !ws.device) continue;
    const key = `${ws.ip}|${ws.device.name}`;
    const cur = byKey.get(key);
    if (cur) {
      cur.tabs += 1;
      cur.since = Math.min(cur.since, ws.since);
      if (ws.role === "admin") cur.role = "admin";
    } else {
      byKey.set(key, { id: key, ip: ws.ip, kind: ws.device.kind, name: ws.device.name, role: ws.role, since: ws.since, tabs: 1 });
    }
  }
  return [...byKey.values()].sort((a, b) => a.since - b.since);
}

let clientsTimer = null;
let lastClients = "";
let lastDevices = "";
function clientsChanged() {
  clearTimeout(clientsTimer);
  clientsTimer = setTimeout(() => {
    const online = [...onlineDevices()].sort().join(",");
    if (online !== lastDevices) {
      lastDevices = online;
      sendAdmins({ type: "devices" });
    }
    const list = clientList();
    const sig = JSON.stringify(list.map((c) => [c.id, c.tabs, c.role]));
    if (sig === lastClients) return;
    lastClients = sig;
    broadcast({ type: "clients", list });
    updateTray();
  }, 250);
}

let trayAutostart = false;
let traySent = "";
let trayStarted = false;
function taskbarPrefs() {
  const t = config.settings?.taskbar || {};
  return validateTaskbar({}, { ...t, agent: agentPick || t.agent, on: t.on ?? desktop.taskbarStats() });
}
let trayTaskbar = taskbarPrefs().on;

let quickIds = [];
function trayQuick() {
  const list = allButtons()
    .filter((b) => b.tray && !b.confirm && b.action && !CLIENT_ONLY.includes(b.action.type) && !asksFirst(b.action))
    .slice(0, 20);
  quickIds = list.map((b) => b.id);
  return list.map((b, i) => ({ id: `quick:${i}`, text: b.label || tr("Przycisk") }));
}

const windowTitles = () => [...new Set([config.settings?.name || "Deckly", "Deckly"])];

function claudeInstalled() {
  try {
    return claude.installed;
  } catch {
    return false;
  }
}

function codexOnBar() {
  return codex.installed ? Boolean(codex.on && taskbarPrefs().codex) : null;
}

function updateTray() {
  if (!host) return;
  const ip = lanAddresses({ withVirtual: false })[0] || "";
  const name = config.settings?.name || "Deckly";
  const state = {
    tip: desktop.tipText({ name, addr: ip ? `${ip}:${PORT}` : "", count: clientList().length }),
    menu: desktop.hostMenu({ addr: ip ? `http://${ip}:${PORT}` : "", label: ip ? `${ip}:${PORT}` : "", autostart: trayAutostart, taskbar: trayTaskbar, tbClaude: claudeInstalled() ? Boolean(taskbarPrefs().claude) : null, tbCodex: codexOnBar(), tbPeek: taskbarPrefs().peek !== false, admin: fans.status, adminMode: fans.mode, quick: trayQuick() }),
    titles: windowTitles(),
    jump: desktop.jumpList({ admin: fans.status, quick: trayQuick() }),
  };
  const sig = JSON.stringify(state);
  if (sig === traySent) return;
  traySent = sig;
  host.menu(state.menu);
  host.tip(state.tip);
  host.window({ titles: state.titles });
  host.jumplist(state.jump);
}

let thumbsSent = "";
function sendThumbs(media) {
  if (!host || !trayStarted) return;
  const items = desktop.thumbItems(media);
  const sig = JSON.stringify(items);
  if (sig === thumbsSent) return;
  thumbsSent = sig;
  host.thumbs(items);
}

function setTrayAutostart(on) {
  autostart
    .setAutostart(on)
    .then((st) => (trayAutostart = st.autostart))
    .catch((err) => log(`Autostart: ${err.message}`))
    .finally(updateTray);
}

let gaugesFrom = 0;
function sendGauges(stats) {
  if (!host || !trayStarted || !trayTaskbar) return;
  if (!stats?.gpu && gpu.available && Date.now() - gaugesFrom < 6000) return;
  const prefs = taskbarPrefs();
  const wantNet = prefs.rows.includes("net");
  if (wantNet || peeking()) netRate.poll();
  if (peeking() && prefs.peek !== false) pollPeekSys();
  if (wantNet && !netRate.read() && Date.now() - gaugesFrom < 6000) return;
  trackNet();
  const items = taskbar.gaugeItems(stats, prefs, netRate.read());
  const detail = prefs.peek !== false ? flyout.gaugeDetail({ stats, series: live.series, net: netRate.read(), netHist, cores: live.cores, long: live.long, sys: peekSysFresh(), volumes: volumesFresh(), dev: devFresh(), windowed: windowedFresh(), disks: prefs.disks }) : null;
  if (items) host.gauges(items, "?open=monitor", taskbar.gaugeLook(prefs), "", detail);
  sendAgentGauges(prefs);
}

let agentGaugesOn = false;
function agentsOnBar(prefs = taskbarPrefs()) {
  const snaps = { claude: prefs.claude && claude.snapshot(), codex: prefs.codex && codex.snapshot() };
  return { snaps, ...taskbar.shownAgents(prefs, snaps) };
}

function sendAgentGauges(prefs = taskbarPrefs()) {
  const wanted = prefs.on && (prefs.claude || prefs.codex);
  if (!wanted && !agentGaugesOn) return;
  const { snaps, list, active } = wanted ? agentsOnBar(prefs) : { list: [], active: "" };
  const items = active ? taskbar.agentGaugeItems(snaps[active], active, { keep: active === "codex" || list.length > 1 }) : null;
  if (!items && !agentGaugesOn) return;
  agentGaugesOn = Boolean(items);
  const other = list.find((id) => id !== active) || "";
  const detail = items && prefs.peek !== false ? flyout.agentDetail(snaps[active], { agent: active, other }) : null;
  host.gauges(items, `?open=${active || "claude"}`, taskbar.gaugeLook(prefs), "side", detail, taskbar.agentSwap({ list, active }));
}

function keepAgent() {
  if (!agentPick) return;
  try {
    saveSettings({ taskbar: taskbarPrefs() });
  } catch (err) {
    console.log(`   ${err.message}`);
  }
}

function switchAgent(id) {
  const { list, active } = agentsOnBar();
  if (!list.includes(id) || id === active) return;
  agentPick = id;
  clearTimeout(agentSave);
  agentSave = setTimeout(keepAgent, AGENT_SAVE_MS);
  broadcast({ type: "bar-agent", id });
  bumpAgent(id);
  sendAgentGauges();
}

const bumpAgent = (id) => (id === "codex" ? codex.poll() : claude.bump());
const onTaskbar = (agent) => Boolean(host && trayTaskbar && taskbarPrefs()[agent]);

function applyTaskbar() {
  trayTaskbar = taskbarPrefs().on;
  gaugesFrom = Date.now();
  if (host && trayStarted) {
    if (trayTaskbar) sendGauges(live.stats);
    else {
      host.gauges(null);
      if (agentGaugesOn) host.gauges(null, "", null, "side");
      agentGaugesOn = false;
    }
  }
  updateTray();
}

function setTaskbarPref(patch) {
  saveSettings({ taskbar: validateTaskbar(patch, taskbarPrefs()) });
  applyTaskbar();
}

function setTrayTaskbar(on) {
  desktop.setTaskbarStats(on);
  saveSettings({ taskbar: validateTaskbar({ on }, taskbarPrefs()) });
  applyTaskbar();
}

function startTray() {
  host.on("click", ({ id, checked }) => {
    if (id === "autostart") setTrayAutostart(checked === true);
    if (id === "taskbar") setTrayTaskbar(checked === true);
    if (id === "tbclaude") setTaskbarPref({ claude: checked === true });
    if (id === "tbcodex") {
      if (checked === true && !codex.on) setCodex({ notify: true, ...(config.settings?.codex || {}), on: true }, { codex: true });
      else setTaskbarPref({ codex: checked === true });
    }
    const agent = /^agent:(claude|codex)$/.exec(String(id || ""));
    if (agent) switchAgent(agent[1]);
    if (id === "tbpeek") setTaskbarPref({ peek: checked === true });
    if (id === "admin") {
      if (fans.status === "off") fans.start().then(() => fans.mode === "uac" && host.show("?open=fans"), (err) => host.notify(tr("Tryb administratora"), err.message));
      else fans.stop();
    }
    if (id === "donate" && desktop.projectLinks().sponsor) pc.openUrl(desktop.projectLinks().sponsor).catch(() => {});
    const quick = /^quick:(\d{1,2})$/.exec(String(id || ""));
    if (quick) runQuick(quickIds[Number(quick[1])]);
    const media = /^media:(prev|playpause|next)$/.exec(String(id || ""));
    if (media) runAndRecord({ action: { type: "media", key: media[1] }, label: tr("Muzyka"), source: "pasek zadań", quiet: true }).catch(() => {});
    if (String(id || "").startsWith("fly:")) flyAction(id).catch((err) => err.status && err.status !== 400 && host.notify("Deckly", err.message));
  });
  host.on("opened", ({ path }) => {
    const page = desktop.safePage(pageFromPath(path));
    if (page) sendLocal({ type: "open", what: page });
  });
  host.on("peek", ({ on, slot }) => {
    if (slot === "side") {
      if (on === true) bumpAgent(agentsOnBar().active);
      return;
    }
    peekAt = on === true ? Date.now() : 0;
    if (on === true) {
      netRate.poll();
      live.speedUp();
      pollPeekSys();
    }
  });
  host.on("stop", ({ reason }) => shutdown({ fromHost: true, reason }));
  host.on("update", ({ version }) => {
    if (appUpdate.offer(version)) console.log(`   ${tr`Wersja ${version} jest gotowa. Zainstaluje ją przycisk w panelu albo następne uruchomienie Deckly.`}`);
  });
  host.on("lost", () => shutdown({ fromHost: true, reason: "quit" }));
  host.lang(lang());
  host.ready({ url: `http://localhost:${PORT}/`, titles: windowTitles() });
  trayStarted = true;
  gaugesFrom = Date.now();
  updateTray();
  sendThumbs(live.media);
  sendGauges(live.stats);
  autostart
    .status()
    .then((st) => {
      trayAutostart = st.autostart;
      updateTray();
    })
    .catch(() => {});
  autostart
    .refresh(host.exe)
    .then((n) => n && log(tr`Poprawiono skróty: ${n}`))
    .catch(() => {});
  if (desktop.firstTrayRun()) {
    host.notify(tr("Deckly działa w tle"), tr("Ikona jest w zasobniku obok zegara (pod strzałką). Kliknij ją, aby otworzyć panel. Zamkniesz go z menu ikony."));
  }
}

function configFor(role) {
  return { config: role === "guest" ? store.guestConfig(config) : store.publicConfig(config), rev: store.revision(config, role) };
}

function broadcastConfig() {
  const byRole = {};
  for (const client of wss.clients) {
    if (client.readyState !== 1) continue;
    client.send((byRole[client.role] ??= JSON.stringify({ type: "config", ...configFor(client.role) })));
  }
}

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

const log = (m) => console.log(`   ${m}`);
const gpu = pc.gpu?.() || new GpuMonitor({ log });
const apps = new AppsService({ source: pc.apps, log });
const adminPrefs = {
  get: () => config.settings?.admin || {},
  set: (patch) => saveSettings({ admin: { ...(config.settings?.admin || {}), ...patch } }),
};
const fans = new FanControl({
  run: (script, timeout) => pc.runElevated(script, timeout),
  ...(pc.can.admin ? {} : { exe: "" }),
  task: pc.can.admin ? systemTask() : null,
  prefs: adminPrefs,
  log,
  gpuTemp: () => live.stats?.gpu?.temp,
});
fans.on("status", () => updateTray());
const netRate = new NetRate({ readNet: pc.sys.net });
let peekAt = 0;
const peeking = () => Date.now() - peekAt < 120_000;
let peekSys = null;
let lastVolumes = null;
let lastDev = null;
let windowed = null;
let windowedBusy = false;
function pollPeekSys() {
  sysmon
    .get()
    .then((r) => {
      peekSys = { at: Date.now(), procs: r.procs, volumes: r.disk?.volumes };
      if (Array.isArray(r.disk?.volumes)) lastVolumes = { at: Date.now(), list: r.disk.volumes };
    })
    .catch(() => {});
  pollWindowed();
  freshDevList();
}
const DEV_EVERY = 10_000;
function freshDevList() {
  if (lastDev && Date.now() - lastDev.at < DEV_EVERY) return Promise.resolve(lastDev.list);
  return devservers.list().then(
    (list) => (lastDev = { at: Date.now(), list }).list,
    () => devFresh()
  );
}
const peekSysFresh = () => (peekSys && peeking() && Date.now() - peekSys.at < 15_000 ? peekSys : null);
const volumesFresh = () => (lastVolumes && Date.now() - lastVolumes.at < 600_000 ? lastVolumes.list : null);
const devFresh = () => (lastDev && Date.now() - lastDev.at < 120_000 ? lastDev.list : null);
function pollWindowed() {
  if (windowedBusy || !pc.ready || (windowed && Date.now() - windowed.at < 3000)) return;
  windowedBusy = true;
  readWindows()
    .then((set) => (windowed = { at: Date.now(), set }))
    .catch(() => {})
    .finally(() => (windowedBusy = false));
}
const windowedFresh = () => (windowed && Date.now() - windowed.at < 15_000 ? windowed.set : null);

const flyError = (status, message) => Object.assign(new Error(message), { status });
async function flyAction(id) {
  const f = flyout.parseFlyId(id);
  if (!f) throw flyError(400, tr("Nieznane polecenie"));
  if (!pc.ready) throw flyError(503, tr("Deckly jeszcze się uruchamia"));
  if (f.kind === "p") {
    const p = ((await sysmon.get()).procs || []).find((x) => String(x?.name || "").toLowerCase() === f.key);
    if (!p) throw flyError(404, tr("Ten program już nie działa"));
    if (!(await pc.windows.focus(p.name))) throw flyError(409, tr("Ten program nie ma okna"));
    return tr("Przełączono na okno");
  }
  if (f.kind === "d") {
    const vols = volumesFresh() || (await sysmon.get()).disk?.volumes || [];
    const vol = vols.find((v) => v?.type === 3 && /^[A-Z]:$/.test(v.id) && v.id.toLowerCase() === `${f.key}:`);
    if (!vol) throw flyError(404, tr("Nie ma takiego dysku"));
    await pc.openVolume(vol.id);
    return tr`Otwarto dysk ${vol.id}`;
  }
  if (f.kind === "v") {
    const srv = (await devservers.list()).find((x) => x.port === f.key && x.kind !== "service");
    if (!srv) throw flyError(404, tr("Ten serwer już nie działa"));
    await pc.openUrl(`http://localhost:${Number(srv.port)}/`);
    return tr`Otwarto localhost:${srv.port}`;
  }
  if (f.kind === "x") {
    const s = codex.sessions.find((x) => x.key === f.key);
    if (!s) throw flyError(404, tr("Ta sesja już się skończyła"));
    for (const pid of await pc.programs.pids(["codex"]).catch(() => [])) if (await pc.windows.focusTree(pid, s.project).catch(() => false)) return tr("Przełączono na sesję Codexa");
    throw flyError(409, tr("Nie znalazłem okna tej sesji"));
  }
  const ses = (claude.sessions || []).find((x) => x.pid === f.key);
  if (!ses) throw flyError(404, tr("Ta sesja już się skończyła"));
  if (!(await pc.windows.focusTree(ses.pid, ses.project))) throw flyError(409, tr("Nie znalazłem okna tej sesji"));
  return tr("Przełączono na sesję");
}
const netHist = { rx: [], tx: [], at: 0 };
function trackNet() {
  const r = netRate.read();
  if (!r || r.at === netHist.at) return;
  netHist.at = r.at;
  netHist.rx.push(r.rx);
  netHist.tx.push(r.tx);
  if (netHist.rx.length > 60) {
    netHist.rx.shift();
    netHist.tx.shift();
  }
}
const hwinfo = new CpuTemp({ run: pc.sys.cpuTemp, ready: () => pc.ready });
const live = new Live({
  broadcast,
  hasClients: () => wss.clients.size > 0,
  isFast: () => peeking() || [...wss.clients].some((c) => c.fast && c.readyState === 1),
  needGpu: () => (trayStarted && trayTaskbar) || automations.needs("temp"),
  onStats: sendGauges,
  readLive,
  readArt,
  workerReady: () => pc.ready,
  gpu,
  memFree: () => pc.memFree?.() ?? null,
  cpuTemp: { poll: () => hwinfo.poll(), read: (maxAge) => hwinfo.read(maxAge) ?? fans.cpuTemp() },
  appName: (id) => apps.nameFor(id),
  allowApp: (id) => apps.allow(id),
  readWindows,
  runningIds: (windowed) => {
    const buttons = allButtons().filter((b) => b.action?.type === "open");
    if (!buttons.length) return null;
    if (runCache.size > 500) runCache.clear();
    return runningButtonIds(buttons, windowed, runCache);
  },
  onFocus: (app, file, name) => sysmon.remember(app, file, name),
});
const runCache = new Map();
const sysmon = new SysMonitor({ source: pc.sys, live, gpu });
const devservers = new DevServers({ ports: pc.ports, ownPort: PORT });
const projects = new Projects();
const serviceButtons = () => {
  const names = new Set();
  const visit = (a) => {
    if (a?.type === "service") names.add(a.name);
    if (a?.type === "macro") (a.steps || []).forEach((st) => visit(st.action || st));
  };
  allButtons().forEach((b) => visit(b.action));
  return [...names];
};
const services = new ServiceStates({ read: pc.services, broadcast, hasClients: () => wss.clients.size > 0, wanted: serviceButtons });
services.start();

const worktime = new WorkTime({
  dir: desktop.dataDir(),
  enabled: () => config.settings?.worktime?.on === true,
  active: () => [...(claude.sessions || []), ...codex.sessions].filter((s) => s.status === "busy" && s.project).map((s) => s.project).concat(focus.session?.project || []),
  broadcast,
  log: (m) => console.log(`   ${m}`),
});
worktime.start();

const claude = new ClaudeAgents({
  broadcast: (m) => {
    broadcast(m);
    if (m.type === "claude") watchLimits(m.usage, "claude");
  },
  wanted: () => agentWatched("claude") || widget.recent() || worktime.on,
  onEvent: (e) => agentNotice("claude", e),
  dataDir: desktop.dataDir(),
  accountOn: () => config.settings?.claude?.account === true,
});
claude.start();

const codex = new CodexAgents({
  broadcast: (m) => {
    broadcast(m);
    watchLimits(m.usage, "codex");
  },
  enabled: () => config.settings?.codex?.on === true,
  wanted: () => agentWatched("codex") || worktime.on,
  onEvent: (e) => agentNotice("codex", e),
  pids: (names) => pc.programs.pids(names),
  dataDir: desktop.dataDir(),
});
codex.start();

const githubPrefs = () => ({ on: config.settings?.github?.on === true, notify: config.settings?.github?.notify === true });
const github = new GitHub({
  broadcast,
  enabled: () => githubPrefs().on,
  notify: () => githubPrefs().notify,
  wanted: () => [...wss.clients].some((c) => c.readyState === 1 && c.role === "admin"),
  onEvent: githubNotice,
});
github.start();

function githubNotice({ kind, pull }) {
  if (!githubPrefs().notify) return;
  const where = `${pull.repo.split("/").pop()} #${pull.number}`;
  if (kind === "review") return pushNotice({ kind: "github-review", icon: "eye", title: tr("Ktoś prosi Cię o sprawdzenie zmian"), text: `${where}: ${pull.title}` });
  const failed = pull.checks.failed.join(", ");
  if (kind === "ok") return pushNotice({ kind: "github-ok", icon: "circle-check", title: tr("Testy na GitHubie przeszły"), text: `${where}: ${pull.title}` });
  return pushNotice({ kind: "github-fail", icon: "circle-x", title: tr("Testy na GitHubie nie przeszły"), text: failed ? `${where}: ${failed}` : `${where}: ${pull.title}` });
}

const sites = new Sites({
  dir: desktop.dataDir(),
  prefs: () => config.settings?.sites || {},
  broadcast,
  onEvent: siteNotice,
  log: (m) => console.log(`   ${m}`),
});
sites.start();

function saveSites(patch) {
  const { on = false, every = 5, notify = true } = config.settings?.sites || {};
  saveSettings({ sites: { on, every, notify, list: sites.list, ...patch } });
  sites.changed();
}

function siteNotice({ kind, site, status, problem, days }) {
  if (config.settings?.sites?.notify === false) return;
  const name = site.name || new URL(site.url).hostname;
  const say = (icon, title, text) => pushNotice({ kind: `site-${kind}`, tag: site.id, icon, title, text });
  if (kind === "up") return say("circle-check", tr`${name}: strona znowu działa`, tr("Odpowiada poprawnie"));
  if (kind === "cert") return say("shield-alert", tr`${name}: kończy się certyfikat`, days ? tr`Zostało ${days} ${plural(days, "dzień", "dni", "dni")}. Potem przeglądarka zacznie ostrzegać` : tr("Kończy się dzisiaj. Potem przeglądarka zacznie ostrzegać"));
  const why = { status: tr`Odpowiada błędem ${status}`, timeout: tr("Nie odpowiada na czas"), dns: tr("Adres nie istnieje w sieci"), cert: tr("Certyfikat jest nieprawidłowy"), offline: tr("Serwer nie przyjmuje połączeń") }[problem];
  return say("circle-x", tr`${name}: strona nie działa`, why || tr("Nie udało się jej otworzyć"));
}

const calendarPrefs = () => {
  const { on, lead } = config.settings?.calendar || {};
  return { on: on === true, lead: LEADS.includes(lead) ? lead : 5 };
};
const calendar = new Calendar({ dir: desktop.dataDir(), prefs: calendarPrefs, broadcast, onEvent: meetingNotice });
calendar.start();

function meetingNotice({ minutes, event }) {
  const title = event.title || tr("Spotkanie");
  const text = tr`Zaczyna się za ${minutes} min`;
  tellDesktop(title, text);
  pushNotice({ kind: "meeting", icon: "calendar-clock", title, text, ...(event.link && { link: event.link }) });
}

function agentWatched(agent) {
  return [...wss.clients].some((c) => c.readyState === 1 && c.role === "admin") || onTaskbar(agent) || push.list().length > 0;
}

const viz = new AudioViz({ log: (m) => console.log(`   ${m}`), ...(pc.can.viz ? {} : { exe: "" }) });

const scheduler = createScheduler({
  getConfig: () => config,
  onUpdate: () => saveConfig(config),
  log: (m) => console.log(`   ${m}`),
  runSchedule: (s) => runSchedule(s, {}, "harmonogram"),
});

const automations = new Automations({
  getConfig: () => config,
  sense: () => pc.sense(),
  bootTime: () => pc.bootTime(),
  temps: () => ({ cpu: live.stats?.cpuTemp, gpu: live.stats?.gpu?.temp }),
  fire: (s, detail) => {
    const cur = (config.schedules || []).find((x) => x.id === s.id);
    if (cur) {
      cur.lastRun = Date.now();
      try {
        saveConfig(config);
      } catch (err) {
        log(tr`Nie udało się zapisać ustawień: ${err.message}`);
      }
    }
    return runSchedule(s, detail, "automatyzacja");
  },
  log,
});

async function runSchedule(s, detail = {}, source = "harmonogram") {
  if (s.notify) {
    const temp = Number.isFinite(detail.temp) ? `${detail.temp}°C` : "";
    const text = s.notify.replace(/\{temp\}/g, temp).replace(/\{app\}/g, detail.app || "").replace(/\s+/g, " ").trim();
    notifyAll(s.name || "Deckly", text, source, Boolean(temp));
  }
  for (const id of s.buttons || []) {
    const button = findButton(id);
    if (!button || CLIENT_ONLY.includes(button.action?.type)) continue;
    await runAndRecord({
      action: button.action,
      label: button.label || s.name || tr("Automatyzacja"),
      emoji: button.emoji,
      icon: button.icon,
      color: button.color,
      buttonId: button.id,
      source,
    });
  }
}

const NOTICES_MAX = 30;
const notices = [];
let noticeSeq = 0;
function pushNotice({ urgent = false, ...n }) {
  const item = { id: `n${Date.now().toString(36)}${(noticeSeq++).toString(36)}`, at: Date.now(), kind: "info", icon: "bell", ...n };
  if (focus.hold(urgent ? { ...item, urgent } : item)) return item;
  notices.unshift(item);
  notices.length = Math.min(notices.length, NOTICES_MAX);
  broadcast({ type: "notify", ...item });
  push.notify(item, { away: pcAway, badge: waitingCount() }).catch(() => {});
  return item;
}

function waitingCount() {
  try {
    return [...(claude.sessions || []), ...codex.sessions].filter((s) => s.status === "waiting").length;
  } catch {
    return 0;
  }
}

const AWAY_MS = 2 * 60e3;
let awayCache = { at: 0, v: true };
async function pcAway() {
  if (Date.now() - awayCache.at < 10e3) return awayCache.v;
  let v = true;
  try {
    const { idle } = parseSense(await pc.sense());
    v = idle === null || idle >= AWAY_MS;
  } catch {
    v = true;
  }
  awayCache = { at: Date.now(), v };
  return v;
}

const LIMIT_STEPS = [80, 95];
function watchLimits(u, agent) {
  if (!u) return;
  const tag = agent === "claude" ? "" : `${agent}:`;
  for (const [key, w] of [["week", u.week], ["five", u.five]]) {
    if (!w || !Number.isFinite(w.pct) || !w.resets) continue;
    const step = LIMIT_STEPS.filter((x) => w.pct >= x).pop();
    const win = Math.round(Number(w.resets) / 3600e3);
    if (!step || !push.limitOnce(`${tag}${key}:${win}:${step}`)) continue;
    for (const lower of LIMIT_STEPS.filter((x) => x < step)) push.limitOnce(`${tag}${key}:${win}:${lower}`);
    const label = fmt.limitName(w.span, key === "week");
    pushNotice({ kind: `${agent}-limit`, icon: "gauge", title: `${agent === "codex" ? "Codex, " : ""}${label}: ${w.pct}%`, text: tr`Odnowa ${fmt.resetWhen(w.resets)}` });
  }
}

function agentSummary(snap) {
  if (!snap.installed || snap.on === false) return "";
  const u = snap.usage;
  const parts = [];
  if (u?.week) parts.push(u.week.resets ? tr`tydzień ${u.week.pct}% (odnowa ${fmt.resetWhen(u.week.resets)})` : tr`tydzień ${u.week.pct}%`);
  if (u?.five?.pct) parts.push(tr`5 godzin ${u.five.pct}%`);
  const tk = snap.tokens;
  if (tk?.today?.total) parts.push(tr`dziś ${fmt.tokText(tk.today.total)} tokenów`);
  const top = tk?.models?.[0]?.name;
  if (top) parts.push(tr`najczęściej ${top}`);
  const body = parts.join(", ");
  return body && body[0].toUpperCase() + body.slice(1);
}

function daySummary() {
  const [c, x] = [agentSummary(claude.snapshot()), agentSummary(codex.snapshot())];
  if (c && x) return { title: tr("Claude i Codex dziś"), body: `Claude: ${c}. Codex: ${x}` };
  if (x) return { title: tr("Codex dziś"), body: x, url: "/?open=codex" };
  return c ? { title: tr("Claude dziś"), body: c } : null;
}
const summaryHours = new Map();
setInterval(() => {
  if (!push.list().some((d) => d.prefs.summary >= 0)) return summaryHours.clear();
  const now = Date.now();
  summaryHours.set(Math.floor(now / 900e3), now);
  if (focus.session) return;
  const due = [...summaryHours.values()];
  summaryHours.clear();
  due.reduce((before, at) => before.then(() => push.summaryTick(at, daySummary)), Promise.resolve()).catch(() => {});
}, 60e3).unref();

function tellDesktop(title, text) {
  if (host) host.notify(title, text);
  else if (pc.notify) pc.notify(title, text).catch(() => {});
  else console.log(`   ${title}: ${text}`);
}

function notifyAll(title, text, source = "automatyzacja", urgent = false) {
  if (urgent || !focus.session) tellDesktop(title, text);
  pushNotice({ title, text, kind: "automation", icon: "bell", urgent });
  record({ label: title, icon: "bell", source, type: "notify", ok: true, result: text, ms: 0 });
}

function agentNotice(agent, { kind, session }) {
  if (config.settings?.[agent]?.notify === false) return;
  const where = session.project && session.project !== session.name ? ` (${session.project})` : "";
  if (kind === "waiting") pushNotice({ kind: `${agent}-wait`, icon: "bot", title: agent === "codex" ? tr("Codex czeka na Ciebie") : tr("Claude czeka na Ciebie"), text: `${session.name}${where}: ${session.waiting}` });
  else pushNotice({ kind: `${agent}-done`, icon: "check", title: agent === "codex" ? tr("Codex skończył") : tr("Claude skończył"), text: `${session.name}${where}` });
}

function runQuick(id) {
  const b = id && findButton(id);
  if (!b?.tray || b.confirm || !b.action || CLIENT_ONLY.includes(b.action.type) || asksFirst(b.action)) return;
  runAndRecord({ action: b.action, label: b.label || tr("Szybka akcja"), emoji: b.emoji, icon: b.icon, color: b.color, buttonId: b.id, source: "menu ikony" })
    .then((r) => !r.ok && host?.notify(b.label || "Deckly", r.error))
    .catch(() => {});
}

async function adminAutostart() {
  if (!fans.wanted || !pc.can.admin) return;
  try {
    const state = await fans.refreshTask();
    const asked = Number(config.settings?.admin?.askedAt) || 0;
    const interactive = state !== "ready" && TRAY && Date.now() - asked > 10 * 60000;
    if (interactive) adminPrefs.set({ askedAt: Date.now() });
    await fans.start({ interactive, remember: false });
  } catch (err) {
    log(tr`Tryb administratora: ${err.message}`);
  }
}

let restartWait = null;
function restartWhenIdle(files) {
  if (!MANAGED) {
    console.log(`   ${tr`Zmienił się kod serwera (${files.join(", ")}). Uruchom ponownie, aby wczytać nową wersję.`}`);
    return;
  }
  clearTimeout(restartWait);
  const busy = inflight > 0 ? "akcja" : tasks.running().length ? "polecenie" : timers.list().length ? "minutnik" : "";
  if (busy) {
    if (!restartWait) console.log(`   ${tr`Jest nowa wersja serwera, uruchomię ponownie, gdy skończy się ${tr(busy)}.`}`);
    restartWait = setTimeout(() => restartWhenIdle(files), busy === "minutnik" ? 30000 : 2000);
    return;
  }
  restartWait = null;
  console.log(`   ${tr`Nowa wersja serwera (${files.join(", ")}), uruchamiam ponownie.`}`);
  shutdown({ restart: true });
}

const unixCopy = host || process.platform === "win32" ? null : new UnixInstall();

function restartIntoUpdate() {
  return new Promise(() => {
    const go = () => (inflight > 0 ? setTimeout(go, 500) : shutdown({ restart: true }));
    setTimeout(go, 300);
  });
}

const appUpdate = new AppUpdate({
  version: pkg.version,
  everyHours: require("./app.json").update?.intervalHours,
  find: unixCopy?.installed ? () => unixCopy.latest() : null,
  install: host ? restartIntoUpdate : () => runUpdateCommand({ dir: desktop.dataDir() }).then(() => appUpdate.set(null)),
  onChange: (update) => sendAdmins({ type: "update", update }),
});

const updater =
  process.env.DECK_WATCH === "0" || host?.mode === "installed" || process.env.APP_HOST_MODE === "installed"
    ? null
    : new Updater({
        root: __dirname,
        onClient: (build) => broadcast({ type: "reload", build }),
        onServer: restartWhenIdle,
      });

server.on("error", async (err) => {
  let code = 1;
  if (err.code === "EADDRINUSE") {
    if (await desktop.isDeckAt(PORT)) {
      await desktop.showAt(PORT);
      if (host) host.fatal(tr`Na porcie ${PORT} działa już inny Deckly, na przykład w oknie konsoli.`);
      else console.log(`\n   ${pc.can.tray ? tr("Deckly już działa (ikona w zasobniku obok zegara). Pokazuję jego okno.") : tr("Deckly już działa. Pokazuję jego okno.")}\n`);
      stopAll();
      setTimeout(() => process.exit(host ? 1 : 0), 200);
      return;
    }
    console.error(`\n   ${tr`Port ${PORT} zajmuje inny program.`}`);
    console.error(`   ${tr('Zamknij go albo zmień "port" w config.json.')}\n`);
    host?.fatal(tr`Port ${PORT} zajmuje inny program. Zamknij go albo zmień port w config.json.`);
    if (!host && desktop.asService()) code = 0;
  } else {
    console.error(err);
    host?.fatal(tr("Serwer panelu nie wystartował."));
  }
  stopAll();
  setTimeout(() => process.exit(code), 200);
});

function stopAll() {
  keepAgent();
  updater?.stop();
  appUpdate.stop();
  automations.stop();
  fans.close();
  clearTimeout(restartWait);
  pc.stop();
  timers.stopAll();
  focus.stop();
  tasks.stopAll();
  clipLog.stop();
  gpu.stop();
  viz.stop();
  codex.stop();
  github.stop();
  sites.stop();
  calendar.stop();
  worktime.stop();
  secure.stop();
  devices.flush();
}

let closing = false;
function shutdown({ restart = false, fromHost = false, reason = "" } = {}) {
  if (closing) return;
  closing = true;
  const again = restart || reason === "restart";
  console.log(again ? `\n   ${tr("Uruchamiam ponownie…")}` : `\n   ${tr("Zamykam Deckly…")}`);
  if (host && !fromHost) {
    if (restart) host.restart();
    else host.quit();
  } else if (!host && restart && !MANAGED) {
    desktop.relaunch();
  }
  for (const ws of wss.clients) ws.close(1001, again ? "restart" : "quit");
  server.close();
  stopAll();
  setTimeout(() => process.exit(!host && again && MANAGED ? RESTART_CODE : 0), 400);
}

function boot() {
  server.listen(PORT, "0.0.0.0", onListening);
}

function tellRecovery() {
  const found = store.recovery();
  if (!found) return;
  const title = found.from !== "defaults" ? tr("Przywrócone ustawienia z kopii") : tr("Ustawienia zaczynają się od nowa");
  const text =
    found.from === "backup"
      ? tr`Plik ustawień był uszkodzony. Deckly wczytał kopię (${fmt.dayTime(found.at)}), więc ostatnia zmiana mogła przepaść.`
      : found.from === "dated"
        ? tr`Plik ustawień był uszkodzony. Deckly wczytał strony i automatyzacje z kopii (${fmt.dayTime(found.at)}), a PIN trzeba ustawić jeszcze raz.`
        : tr("Pliku ustawień i jego kopii nie dało się odczytać. Uszkodzone pliki leżą obok ustawień, a PIN trzeba ustawić jeszcze raz.");
  console.warn(`   ${title}. ${text}`);
  pushNotice({ icon: "triangle-alert", title, text, urgent: true });
  host?.notify(title, text);
}

function onListening() {
  pc.start();
  live.start();
  focus.load();
  scheduler.start();
  automations.start();
  clipLog.apply();
  updater?.start();
  appUpdate.start();
  if (host) startTray();
  else if (!pc.can.tray) autostart.refresh().catch(() => {});
  adminAutostart();
  if (push.https) secure.start();
  tellRecovery();

  const addrs = lanAddresses({ withVirtual: false });
  console.log("");
  console.log("  ============================================");
  console.log(`   DECKLY ${pkg.version}, ${tr("panel sterowania komputerem")}`);
  console.log("  ============================================");
  console.log("");
  console.log(`   ${tr("Na tym komputerze:")}  http://localhost:${PORT}`);
  for (const a of addrs) console.log(`   ${tr("Z tabletu albo telefonu:")} http://${a}:${PORT}`);
  console.log(`   ${tr`Albo po nazwie:     http://${os.hostname().toLowerCase()}.local:${PORT}  (jeśli sieć to wspiera)`}`);
  console.log("");
  if (addrs[0] && !MANAGED) {
    QRCode.toString(`http://${addrs[0]}:${PORT}`, { type: "terminal", small: true })
      .then((qr) => console.log(qr.replace(/^/gm, "   ")))
      .catch(() => {});
  }
  if (!sec.pinRequired(config.settings)) {
    console.log(`   ${tr("Panel nie ma PIN-u, więc działa tylko na tym komputerze.")}`);
    console.log(`   ${tr("Żeby sterować z telefonu, ustaw PIN: Ustawienia, Bezpieczeństwo.")}`);
    console.log("");
  }
  if (pc.id === "windows") {
    console.log(`   ${tr("Wskazówka: przy pierwszym uruchomieniu Windows zapyta o dostęp w zaporze.")}`);
    console.log(`   ${tr("Kliknij Zezwól (sieć prywatna), inaczej telefon się nie połączy.")}`);
  } else console.log(`   ${tr`Jeśli telefon się nie łączy, zezwól w zaporze tego komputera na port ${PORT}.`}`);
  console.log("");
}

boot();

process.on("unhandledRejection", (err) => console.error(`   ${tr("Nieobsłużony błąd:")}`, err?.message || err));
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    stopAll();
    process.exit(0);
  });
}

module.exports = { app, server };
