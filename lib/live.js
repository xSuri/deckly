"use strict";

const os = require("os");

const STATS_MS = 2000;
const FAST_STATS_MS = 1000;
const MEDIA_MS = 2000;
const RUNNING_MS = 3000;
const HISTORY = 60;
const LONG_MS = 3600 * 1000;
const LONG_STEP_MS = 2000;

function cpuTimes() {
  return os.cpus().map((c) => {
    let total = 0;
    for (const v of Object.values(c.times)) total += v;
    return { idle: c.times.idle, total };
  });
}

class Live {
  constructor({ broadcast, hasClients, readLive, readArt, workerReady, gpu = null, appName = (id) => id, allowApp = () => {}, readWindows = null, runningIds = null, isFast = () => false, onFocus = null, needGpu = () => false, onStats = null, cpuTemp = null, memFree = () => null }) {
    this.broadcast = broadcast;
    this.hasClients = hasClients;
    this.onFocus = onFocus;
    this.isFast = isFast;
    this.needGpu = needGpu;
    this.onStats = onStats;
    this.cpuTemp = cpuTemp;
    this.memFree = memFree;
    this.readLive = readLive;
    this.readArt = readArt;
    this.workerReady = workerReady;
    this.readWindows = readWindows;
    this.runningIds = runningIds;
    this.running = [];
    this.runBusy = false;
    this.mic = null;
    this.gpu = gpu;
    this.appName = appName;
    this.allowApp = allowApp;
    this.prevCpu = cpuTimes();
    this.stats = null;
    this.cores = [];
    this.series = { cpu: [], ram: [], gpu: [] };
    this.long = [];
    this.volume = null;
    this.media = null;
    this.art = null;
    this.artTries = 0;
    this.busy = false;
    this.pokeTimer = null;
    this.focus = null;
    this.recentApps = [];
  }

  start() {
    this.statsLoop();
    setInterval(() => this.mediaTick(), MEDIA_MS);
    if (this.readWindows && this.runningIds) setInterval(() => this.runningTick(), RUNNING_MS);
  }

  async runningTick() {
    if (this.runBusy || !this.hasClients() || !this.workerReady()) return;
    this.runBusy = true;
    try {
      const ids = this.runningIds(await this.readWindows());
      if (ids === null) return;
      ids.sort();
      if (ids.join(",") !== this.running.join(",")) {
        this.running = ids;
        this.broadcast({ type: "running", ids });
      }
    } catch {
    } finally {
      this.runBusy = false;
    }
  }

  statsLoop() {
    clearTimeout(this.statsTimer);
    this.statsTick();
    this.statsTimer = setTimeout(() => this.statsLoop(), this.isFast() ? FAST_STATS_MS : STATS_MS);
  }

  recordLong(cpu, ram, gpu, now = Date.now()) {
    const last = this.long[this.long.length - 1];
    if (last && now - last.t < LONG_STEP_MS - 300) return;
    this.long.push({ t: now, cpu, ram, gpu: Number.isFinite(gpu) ? gpu : null });
    while (this.long.length && this.long[0].t < now - LONG_MS) this.long.shift();
  }

  history(range, points = 120) {
    return historyBuckets(this.long, { range: range * 1000, points });
  }

  speedUp() {
    clearTimeout(this.statsTimer);
    this.statsTimer = setTimeout(() => this.statsLoop(), 250);
  }

  pokeRunning(delay = 1500) {
    clearTimeout(this.runPoke);
    this.runPoke = setTimeout(() => this.runningTick(), delay);
  }

  statsTick() {
    const cur = cpuTimes();
    let di = 0;
    let dt = 0;
    this.cores = cur.map((c, i) => {
      const p = this.prevCpu[i] || c;
      const ci = c.idle - p.idle;
      const ct = c.total - p.total;
      di += ci;
      dt += ct;
      return ct > 0 ? Math.max(0, Math.min(100, Math.round(100 * (1 - ci / ct)))) : 0;
    });
    this.prevCpu = cur;
    const cpu = dt > 0 ? Math.max(0, Math.min(100, Math.round(100 * (1 - di / dt)))) : 0;
    const total = os.totalmem();
    const used = total - (this.memFree() ?? os.freemem());
    const ram = Math.round((100 * used) / total);

    const watching = this.hasClients();
    const wantGpu = watching || this.needGpu();
    if (this.gpu) {
      if (wantGpu) {
        this.gpu.setInterval?.(this.isFast() ? FAST_STATS_MS : STATS_MS);
        this.gpu.start();
      } else this.gpu.stop();
    }
    if (wantGpu) this.cpuTemp?.poll();
    const g = wantGpu ? this.gpu?.read() : null;
    const gpu = g ? { name: g.name, util: g.util, memUsed: g.memUsed, memTotal: g.memTotal, temp: g.temp, power: g.power, powerLimit: g.powerLimit, fan: g.fan, clock: g.clock, memClock: g.memClock, clockMax: g.clockMax } : null;

    const push = (k, v) => {
      this.series[k].push(v);
      if (this.series[k].length > HISTORY) this.series[k].shift();
    };
    push("cpu", cpu);
    push("ram", ram);
    if (gpu && Number.isFinite(gpu.util)) push("gpu", gpu.util);
    this.recordLong(cpu, ram, gpu?.util);

    this.stats = {
      cpu,
      ram,
      ramUsed: +(used / 1024 ** 3).toFixed(1),
      ramTotal: +(total / 1024 ** 3).toFixed(1),
      uptime: Math.round(os.uptime()),
      cores: cur.length,
      gpu,
      cpuTemp: wantGpu ? (this.cpuTemp?.read() ?? null) : null,
    };
    if (watching) this.broadcast({ type: "stats", now: Date.now(), ...this.stats });
    try {
      this.onStats?.(this.stats);
    } catch {
    }
  }

  async mediaTick() {
    if (this.busy || !this.hasClients() || !this.workerReady()) return;
    this.busy = true;
    try {
      const data = await this.readLive();
      if (data.volume && JSON.stringify(data.volume) !== JSON.stringify(this.volume)) {
        this.volume = data.volume;
        this.broadcast({ type: "volume", now: Date.now(), ...this.volume });
      }
      if (Number.isInteger(data.mic) && data.mic !== this.mic) {
        this.mic = data.mic;
        this.broadcast({ type: "mic", state: this.mic });
      }
      this.updateFocus(data.fg);
      const media = this.decorate(data.media || { available: false });
      if (JSON.stringify(media) !== JSON.stringify(this.media)) {
        this.media = media;
        this.broadcast({ type: "media", now: Date.now(), media });
      }
      await this.updateArt(media);
    } catch {
    } finally {
      this.busy = false;
    }
  }

  updateFocus(raw) {
    const parsed = parseFocus(raw);
    if (!parsed || parsed.app === this.focus?.app) return;
    const { file, ...fg } = parsed;
    if (file) this.onFocus?.(fg.app, file, fg.name);
    const shell = IGNORE_FOCUS.has(fg.app);
    this.focus = { ...fg, shell };
    if (!shell) this.recentApps = [fg, ...this.recentApps.filter((a) => a.app !== fg.app)].slice(0, RECENT_APPS);
    this.broadcast({ type: "focus", ...this.focus, recent: this.recentApps });
  }

  decorate(media) {
    const sessions = (Array.isArray(media.sessions) ? media.sessions : media.sessions ? [media.sessions] : []).map((s) => {
      this.allowApp(s.id);
      return { id: s.id, name: this.appName(s.id), status: s.status };
    });
    const out = { ...media, sessions };
    if (media.app) {
      this.allowApp(media.app);
      out.appName = this.appName(media.app);
    }
    return out;
  }

  async updateArt(media) {
    const key = media.active ? `${media.app}|${media.title}|${media.artist}` : "";
    if (!key) {
      if (this.art) {
        this.art = null;
        this.broadcast({ type: "art", key: "", data: "" });
      }
      return;
    }
    if (this.art?.key === key && (this.art.data || this.artTries >= 3)) return;
    if (this.art?.key !== key) this.artTries = 0;
    if (!media.hasArt) {
      this.art = { key, data: "" };
      this.artTries = 3;
      this.broadcast({ type: "art", key, data: "" });
      return;
    }
    this.artTries += 1;
    let data = "";
    try {
      data = String((await this.readArt()) || "");
    } catch {
      data = "";
    }
    if (data.length > 1.5 * 1024 * 1024 || !data.startsWith("data:image/")) data = "";
    this.art = { key, data };
    if (data || this.artTries >= 3) this.broadcast({ type: "art", key, data });
  }

  poke(delay = 350) {
    clearTimeout(this.pokeTimer);
    this.pokeTimer = setTimeout(() => this.mediaTick(), delay);
  }

  snapshot() {
    return {
      now: Date.now(),
      stats: this.stats,
      series: this.series,
      volume: this.volume,
      mic: this.mic,
      running: this.running,
      media: this.media,
      art: this.art,
      focus: this.focus,
      recentApps: this.recentApps,
    };
  }
}

function historyBuckets(samples, { now = Date.now(), range = 600000, points = 120 } = {}) {
  const start = now - range;
  const step = range / points;
  const buckets = new Map();
  const out = { range: Math.round(range / 1000), t: [], cpu: [], ram: [], gpu: [], from: null, avg: {}, peak: {} };
  const sum = { cpu: 0, ram: 0, gpu: 0 };
  const cnt = { cpu: 0, ram: 0, gpu: 0 };
  for (const s of samples) {
    if (!(s.t > start && s.t <= now)) continue;
    if (out.from === null) out.from = s.t;
    const i = Math.min(points - 1, Math.floor((s.t - start) / step));
    let b = buckets.get(i);
    if (!b) buckets.set(i, (b = { t: 0, cpu: 0, ram: 0, gpu: 0, n: 0, gn: 0 }));
    b.t = s.t;
    b.n++;
    b.cpu += s.cpu;
    b.ram += s.ram;
    if (Number.isFinite(s.gpu)) {
      b.gn++;
      b.gpu += s.gpu;
    }
    for (const k of ["cpu", "ram", "gpu"]) {
      const v = s[k];
      if (!Number.isFinite(v)) continue;
      sum[k] += v;
      cnt[k]++;
      if (!out.peak[k] || v > out.peak[k].v) out.peak[k] = { v, t: s.t };
    }
  }
  for (const i of [...buckets.keys()].sort((a, b) => a - b)) {
    const b = buckets.get(i);
    out.t.push(b.t);
    out.cpu.push(Math.round(b.cpu / b.n));
    out.ram.push(Math.round(b.ram / b.n));
    out.gpu.push(b.gn ? Math.round(b.gpu / b.gn) : null);
  }
  for (const k of ["cpu", "ram", "gpu"]) if (cnt[k]) out.avg[k] = Math.round(sum[k] / cnt[k]);
  if (!cnt.gpu) out.gpu = [];
  return out;
}

const RECENT_APPS = 14;
const IGNORE_FOCUS = new Set(["explorer", "searchhost", "startmenuexperiencehost", "shellexperiencehost", "lockapp", "applicationframehost", "textinputhost", "searchapp", "taskmgr", "systemsettings", "gnome-shell", "plasmashell", "loginwindow", "dock"]);
const APP_NAME_RE = /^[a-z0-9][a-z0-9 ._+-]{0,63}$/;

function parseFocus(raw) {
  if (typeof raw !== "string" || !raw) return null;
  const [rawApp = "", rawName = "", rawFile = ""] = raw.split("|");
  const app = rawApp.trim().toLowerCase();
  if (!APP_NAME_RE.test(app)) return null;
  const name = rawName.replace(/\s+/g, " ").trim().slice(0, 80);
  const file = /^([a-z]:\\.{1,400}\.exe|app:[^\u0000-\u001f/]{1,200})$/i.test(rawFile.trim()) ? rawFile.trim() : "";
  return { app, name: name || app, file };
}

module.exports = { Live, parseFocus, historyBuckets };
