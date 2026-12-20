"use strict";

const crypto = require("crypto");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { EventEmitter } = require("events");
const { psq } = require("./powershell");
const { tr, lang } = require("./i18n");

const EXE = path.join(__dirname, "..", "admin", "deck-admin.exe");
const PROFILES = ["auto", "quiet", "balanced", "full", "custom"];
const ALL_PROFILES = [...PROFILES, "manual"];
const SERVICES = ["audio", "docker", "wsl", "pg-start", "pg-stop", "pg-restart"];
const START_MS = 90000;
const TASK_MS = 20000;
const HELLO_MS = 5000;
const PING_MS = 2000;
const STALE_MS = 6000;
const SVC_MS = 60000;
const CONFIRM_MS = 65000;
const ID_RE = /^[\w/#.:-]{1,120}$/;
const SID_RE = /^S-1-5-21-\d{1,10}-\d{1,10}-\d{1,10}-\d{1,10}$/;
const NAME_MAX = 24;

const TASK_NAME = "Deckly (tryb administratora)";
const SYS32 = path.join(process.env.SystemRoot || "C:\\Windows", "System32");
const INSTALL_DIR = path.join(process.env.ProgramW6432 || process.env.ProgramFiles || "C:\\Program Files", "Deckly", "admin");
const HANDOFF = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Deckly", "admin-start.json");

class FanError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const num = (v, lo, hi) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v * 10) / 10 : null);
const text = (v, max = 80) =>
  String(v ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);

function cleanCurve(pts) {
  if (!Array.isArray(pts) || pts.length < 2 || pts.length > 6) throw new FanError(tr("Krzywa musi mieć od 2 do 6 punktów"));
  const list = pts
    .map((p) => {
      const t = Number(Array.isArray(p) ? p[0] : p?.t);
      const v = Number(Array.isArray(p) ? p[1] : p?.p);
      if (!Number.isFinite(t) || !Number.isFinite(v)) throw new FanError(tr("Nieprawidłowy punkt krzywej"));
      return [Math.round(Math.max(20, Math.min(95, t))), Math.round(Math.max(0, Math.min(100, v)))];
    })
    .sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const p of list) if (!out.length || out[out.length - 1][0] !== p[0]) out.push(p);
  if (out.length < 2) throw new FanError(tr("Krzywa musi mieć co najmniej dwie różne temperatury"));
  for (let i = 1; i < out.length; i++) out[i][1] = Math.max(out[i][1], out[i - 1][1]);
  return out;
}

function cleanName(v) {
  return text(v, NAME_MAX);
}

function sanitizeState(m) {
  const fans = (Array.isArray(m?.fans) ? m.fans : [])
    .filter((f) => f && typeof f.id === "string" && ID_RE.test(f.id))
    .slice(0, 24)
    .map((f) => ({
      id: f.id,
      name: text(f.name, 40) || tr("Wentylator"),
      rpm: num(f.rpm, 0, 30000),
      pct: num(f.pct, 0, 100),
      min: num(f.min, 0, 100) ?? 30,
      mode: f.mode === "set" ? "set" : "bios",
      pump: f.pump === true,
      manual: num(f.manual, 0, 100),
    }));
  let curve = null;
  try {
    curve = Array.isArray(m?.curve) ? cleanCurve(m.curve) : null;
  } catch {
    curve = null;
  }
  return {
    driver: m?.driver === true,
    board: text(m?.board),
    chip: text(m?.chip),
    profile: ALL_PROFILES.includes(m?.profile) ? m.profile : "auto",
    hot: m?.hot === true,
    cpu: num(m?.cpu, 0, 150),
    cpuName: text(m?.cpuName, 40),
    gpu: num(m?.gpu, 0, 150),
    gpuOwn: m?.gpuOwn === true,
    confirm: typeof m?.confirm === "boolean" ? m.confirm : null,
    note: text(m?.note, 200),
    curve,
    fans,
  };
}

function fanCommand(body, data) {
  const op = body?.op;
  if (op === "profile") {
    if (!PROFILES.includes(body.profile)) throw new FanError(tr("Nieznany profil wentylatorów"));
    return { t: "profile", p: body.profile };
  }
  if (op === "set") {
    const fan = data?.fans?.find((f) => f.id === body.id);
    if (!fan) throw new FanError(tr("Nie ma takiego wentylatora"));
    const pct = Number(body.pct);
    if (!Number.isFinite(pct)) throw new FanError(tr("Podaj obroty w procentach"));
    return { t: "set", id: fan.id, pct: Math.round(Math.max(fan.min, Math.min(100, pct))) };
  }
  throw new FanError(tr("Nieznane polecenie"));
}

function launchScript(exe, pipe, token, { install = false, sid = "" } = {}) {
  let args = `--pipe ${pipe} --token ${token}`;
  if (install && SID_RE.test(sid)) args += ` --install --user ${sid}`;
  return [
    `$p = @{ FilePath = '${psq(exe)}'; ArgumentList = '${psq(args)}'; Verb = 'RunAs'; WindowStyle = 'Hidden' }`,
    `$global:DeckBg = @(@($global:DeckBg) | Where-Object { $_ } | Where-Object { if ($_.InvocationStateInfo.State -in 'Completed', 'Failed', 'Stopped') { $_.Dispose(); $false } else { $true } })`,
    `$r = [PowerShell]::Create(); [void]$r.AddScript({ param($p) try { Start-Process @p } catch { } }).AddArgument($p); [void]$r.BeginInvoke(); $global:DeckBg += $r`,
    `'ok'`,
  ].join("\n");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (file, args, timeout = 15000) =>
  new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout }, (err, stdout) => resolve({ code: err ? err.code ?? 1 : 0, out: String(stdout || "") }));
  });

const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");

const CODE_RE = /deckly-admin-code:([0-9a-f]{64})/;
const CODE_2_1 = "34a11b8a4c6c3dc75921b827765b68de8f35b3401dc6452824e10afb25b56e8e";
const UNMARKED = {
  b28ed7e7c2bed98b4166a88b0a48b10ba36337a6de4823f6e1e6b3b0b583dd92: CODE_2_1,
  "040e4ca8ecbc5cc208814d7c055e164153be0c765e6f7ac29350bf4aec4e5572": CODE_2_1,
  a2d7ddade2fabc9fbf832168cbf63284dee852f2203b9e7be51f8be85b64e72c: CODE_2_1,
};

async function helperCode(file) {
  const bytes = await fs.promises.readFile(file);
  const marked = CODE_RE.exec(bytes.toString("latin1"));
  if (marked) return marked[1];
  const sum = sha256(bytes);
  return UNMARKED[sum] || sum;
}

async function fingerprint(dir) {
  const config = await fs.promises.readFile(path.join(dir, "deck-admin.exe.config"), "utf8");
  const parts = [await helperCode(path.join(dir, "deck-admin.exe")), sha256(config.replace(/\r\n/g, "\n"))];
  const lib = path.join(dir, "lib");
  for (const f of (await fs.promises.readdir(lib)).filter((n) => /\.dll$/i.test(n)).sort()) {
    parts.push(`${f}:${(await fs.promises.stat(path.join(lib, f))).size}`);
  }
  return parts.join("|");
}

function systemTask({ exe = EXE, installDir = INSTALL_DIR, handoff = HANDOFF, name = TASK_NAME, exec = run, pause = sleep } = {}) {
  let cached = null;
  let sid = "";
  const schtasks = (args) => exec(path.join(SYS32, "schtasks.exe"), args);
  const exists = async () => (await schtasks(["/query", "/tn", name])).code === 0;
  const helperAlive = async () => /^"deck-admin\.exe",/im.test((await exec(path.join(SYS32, "tasklist.exe"), ["/fi", "imagename eq deck-admin.exe", "/fo", "csv", "/nh"])).out);
  return {
    name,
    handoff,
    async status({ fresh = false } = {}) {
      if (cached && !fresh && Date.now() - cached.at < 60000) return cached.state;
      let state = "missing";
      try {
        if (await exists()) {
          const [mine, theirs] = await Promise.all([fingerprint(path.dirname(exe)), fingerprint(installDir).catch(() => "")]);
          state = mine === theirs ? "ready" : "outdated";
        }
      } catch {
        state = "missing";
      }
      cached = { state, at: Date.now() };
      return state;
    },
    forget() {
      cached = null;
    },
    async run(pipe, token) {
      fs.mkdirSync(path.dirname(handoff), { recursive: true });
      fs.writeFileSync(handoff, JSON.stringify({ pipe, token, lang: lang(), at: Date.now() }));
      const r = await schtasks(["/run", "/tn", name]);
      if (r.code !== 0) {
        this.clear();
        throw new FanError(tr("Nie udało się uruchomić zadania trybu administratora"), 500);
      }
    },
    async remove({ wait = 90000, resend = 5000 } = {}) {
      if (!(await exists())) return "missing";
      const stale = (await this.status({ fresh: true }).catch(() => "")) === "outdated";
      const end = Date.now() + wait;
      let sentAt = 0;
      let tries = 0;
      try {
        while (Date.now() < end) {
          if (sentAt && !fs.existsSync(handoff)) {
            if (!(await exists())) return "removed";
            if (!(await helperAlive())) return (await exists()) ? (stale ? "outdated" : "refused") : "removed";
          } else if (!sentAt || Date.now() - sentAt > resend) {
            if (++tries > 6) break;
            fs.mkdirSync(path.dirname(handoff), { recursive: true });
            fs.writeFileSync(handoff, JSON.stringify({ op: "uninstall", lang: lang(), at: Date.now() }));
            if ((await schtasks(["/run", "/tn", name])).code !== 0) break;
            sentAt = Date.now();
          }
          await pause(400);
        }
        return (await exists()) ? "failed" : "removed";
      } finally {
        this.clear();
        cached = null;
      }
    },
    clear() {
      try {
        fs.rmSync(handoff, { force: true });
      } catch {
      }
    },
    async sid() {
      if (sid) return sid;
      const r = await exec(path.join(SYS32, "whoami.exe"), ["/user", "/fo", "csv", "/nh"]);
      const m = /"(S-1-5-21-[\d-]+)"/.exec(r.out);
      sid = m && SID_RE.test(m[1]) ? m[1] : "";
      return sid;
    },
  };
}

class FanControl extends EventEmitter {
  constructor({ run: runScript, launch = null, task = null, prefs = null, log = () => {}, exe = EXE, gpuTemp = () => null, now = Date.now, startMs = START_MS, taskMs = TASK_MS, helloMs = HELLO_MS, pingMs = PING_MS } = {}) {
    super();
    this.launch = launch || ((file, pipe, token, opts) => runScript(launchScript(file, pipe, token, opts), 8000));
    this.task = task;
    let mem = {};
    this.prefs = prefs || { get: () => mem, set: (patch) => (mem = { ...mem, ...patch }) };
    this.log = log;
    this.exe = exe;
    this.gpuTemp = gpuTemp;
    this.now = now;
    this.startMs = startMs;
    this.taskMs = taskMs;
    this.helloMs = helloMs;
    this.pingMs = pingMs;
    this.status = "off";
    this.mode = "";
    this.taskState = "unknown";
    this.error = "";
    this.data = null;
    this.at = 0;
    this.server = null;
    this.sock = null;
    this.timers = [];
    this.pending = new Map();
    this.restarts = [];
    this.closing = false;
    this.removing = false;
  }

  get available() {
    return fs.existsSync(this.exe);
  }

  get wanted() {
    return this.prefs.get()?.on === true;
  }

  async refreshTask() {
    if (!this.task) return (this.taskState = "missing");
    try {
      this.taskState = await this.task.status();
    } catch {
      this.taskState = "missing";
    }
    return this.taskState;
  }

  async start({ interactive = true, remember = true } = {}) {
    if (this.removing) throw new FanError(tr("Trwa usuwanie trybu administratora z komputera"), 409);
    if (remember) this.prefs.set({ on: true });
    if (this.status !== "off") return this.public();
    if (!this.available) throw new FanError(tr("Brakuje pomocnika administratora. Zbuduj go poleceniem npm run build:admin."), 409);
    const viaTask = (await this.refreshTask()) === "ready";
    if (!viaTask && !interactive) {
      this.error = tr("Kliknij Tryb administratora, Windows raz poprosi o zgodę.");
      this.emit("status", this.status);
      return this.public();
    }
    const token = crypto.randomBytes(32).toString("hex");
    const pipe = `deckly-admin-${crypto.randomBytes(8).toString("hex")}`;
    this.token = Buffer.from(token);
    this.pipe = pipe;
    this.error = "";
    this.data = null;
    this.mode = viaTask ? "task" : "uac";
    this.set("starting");
    const server = net.createServer((sock) => this.accept(sock));
    this.server = server;
    server.on("error", (err) => this.fail(tr`Nie udało się przygotować połączenia: ${err.message}`));
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
      server.listen(`\\\\.\\pipe\\${pipe}`);
    }).catch(() => {});
    if (this.status !== "starting") return this.public();
    if (viaTask) {
      this.timers.push(
        setTimeout(() => {
          if (this.status !== "starting") return;
          this.task.clear();
          this.task.forget?.();
          if (interactive) this.viaUac(pipe, token);
          else this.fail(tr("Tryb administratora nie włączył się sam. Kliknij go w menu ikony."));
        }, this.taskMs)
      );
      try {
        await this.task.run(pipe, token);
      } catch (err) {
        this.task.forget?.();
        if (interactive) this.viaUac(pipe, token);
        else this.fail(err.message);
      }
    } else {
      await this.viaUac(pipe, token);
    }
    return this.public();
  }

  async viaUac(pipe, token) {
    this.mode = "uac";
    this.emit("status", this.status);
    this.timers.push(setTimeout(() => this.status === "starting" && this.fail(tr("Nie potwierdzono uprawnień administratora na komputerze")), this.startMs));
    let sid = "";
    try {
      sid = this.task ? await this.task.sid() : "";
    } catch {
      sid = "";
    }
    try {
      await this.launch(this.exe, pipe, token, { install: Boolean(this.task && sid), sid });
    } catch (err) {
      this.fail(tr`Nie udało się uruchomić pomocnika: ${err.message}`);
    }
  }

  accept(sock) {
    if (this.sock || this.status !== "starting") return sock.destroy();
    let buf = "";
    let authed = false;
    const helloTimer = setTimeout(() => !authed && sock.destroy(), this.helloMs);
    sock.setEncoding("utf8");
    sock.on("data", (chunk) => {
      buf += chunk;
      if (buf.length > 65536) return sock.destroy();
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (!authed) {
          const got = Buffer.from(String(msg?.token ?? ""));
          if (msg?.t !== "hello" || got.length !== this.token.length || !crypto.timingSafeEqual(got, this.token)) {
            clearTimeout(helloTimer);
            this.log(tr("Tryb administratora: odrzucono połączenie bez właściwego tokenu"));
            return sock.destroy();
          }
          authed = true;
          clearTimeout(helloTimer);
          this.connected(sock);
          continue;
        }
        this.handle(msg);
      }
    });
    sock.on("error", () => {});
    sock.on("close", () => {
      clearTimeout(helloTimer);
      if (this.sock === sock) this.lost();
    });
  }

  connected(sock) {
    this.sock = sock;
    this.server?.close();
    this.server = null;
    this.task?.clear();
    this.set("on");
    this.sendLang();
    this.ping();
    this.timers.push(setInterval(() => this.ping(), this.pingMs));
    const p = this.prefs.get() || {};
    if (Array.isArray(p.curve)) this.send({ t: "curve", pts: p.curve });
    if (PROFILES.includes(p.profile) && p.profile !== "auto") this.send({ t: "profile", p: p.profile });
    this.log(this.mode === "task" ? tr("Tryb administratora włączony (bez okna UAC)") : tr("Tryb administratora włączony"));
  }

  sendLang() {
    this.send({ t: "lang", lang: lang() });
  }

  ping() {
    const g = Number(this.gpuTemp());
    this.send({ t: "ping", ...(Number.isFinite(g) && g > 0 && { gpu: Math.round(g) }) });
  }

  handle(msg) {
    if (msg?.t === "state") {
      this.data = sanitizeState(msg);
      this.at = this.now();
      this.emit("state", this.data);
    } else if (msg?.t === "log") {
      const m = text(msg.m, 300);
      this.log(m.startsWith(tr("Tryb administratora")) ? m : tr`Tryb administratora: ${m}`);
    } else if (msg?.t === "installed") {
      this.taskState = msg.ok === true ? "ready" : "failed";
      this.task?.forget?.();
      this.emit("status", this.status);
    } else if (msg?.t === "result") {
      const p = this.pending.get(String(msg.rid));
      if (!p) return;
      this.pending.delete(String(msg.rid));
      clearTimeout(p.timer);
      p.resolve({ ok: msg.ok === true, message: text(msg.m, 200) });
    }
  }

  send(obj) {
    if (!this.sock || this.sock.destroyed) return false;
    this.sock.write(`${JSON.stringify(obj)}\n`);
    return true;
  }

  command(body) {
    if (this.status !== "on" || !this.data) throw new FanError(tr("Tryb administratora jest wyłączony"), 409);
    const msg = fanCommand(body, this.data);
    this.send(msg);
    if (msg.t === "profile") {
      this.prefs.set({ profile: msg.p });
      this.data = { ...this.data, profile: msg.p, note: "", fans: this.data.fans.map(({ manual, ...f }) => f) };
    }
    if (msg.t === "set") this.data = { ...this.data, profile: "manual", fans: this.data.fans.map((f) => (f.id === msg.id ? { ...f, manual: msg.pct } : f)) };
    this.emit("state", this.data);
    return this.public();
  }

  setCurve(pts) {
    const curve = cleanCurve(pts);
    this.prefs.set({ curve });
    this.send({ t: "curve", pts: curve });
    if (this.data) this.data = { ...this.data, curve };
    this.emit("state", this.data);
    return this.public();
  }

  setName(id, name) {
    if (typeof id !== "string" || !ID_RE.test(id)) throw new FanError(tr("Nie ma takiego wentylatora"));
    const names = { ...(this.prefs.get()?.names || {}) };
    const clean = cleanName(name);
    if (clean) names[id] = clean;
    else delete names[id];
    if (Object.keys(names).length > 24) throw new FanError(tr("Za dużo nazw"));
    this.prefs.set({ names });
    this.emit("state", this.data);
    return this.public();
  }

  async profile(p) {
    if (!PROFILES.includes(p)) throw new FanError(tr("Nieznany profil wentylatorów"));
    await this.ensure();
    return this.command({ op: "profile", profile: p });
  }

  async service(name) {
    if (!SERVICES.includes(name)) throw new FanError(tr("Nieznana usługa"));
    await this.ensure();
    const rid = crypto.randomBytes(6).toString("hex");
    const res = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(rid);
        resolve({ ok: false, message: tr("Pomocnik administratora nie odpowiedział") });
      }, SVC_MS + (this.data?.confirm ? CONFIRM_MS : 0));
      this.pending.set(rid, { resolve, timer });
      if (!this.send({ t: "svc", rid, name })) {
        clearTimeout(timer);
        this.pending.delete(rid);
        resolve({ ok: false, message: tr("Tryb administratora jest wyłączony") });
      }
    });
    if (!res.ok) throw new FanError(res.message || tr("Nie udało się"), 500);
    return res.message || tr("Gotowe");
  }

  setConfirm(on) {
    if (typeof on !== "boolean") throw new FanError(tr("Nieprawidłowe ustawienie"));
    if (this.status !== "on" || !this.data) throw new FanError(tr("Najpierw włącz tryb administratora"), 409);
    if (this.data.confirm === null) throw new FanError(tr("Ten pomocnik jest starszy. Wyłącz i włącz tryb administratora, Windows zapyta o zgodę."), 409);
    this.send({ t: "policy", confirm: on });
    return { ...this.public(), asked: !on && this.data.confirm === true };
  }

  async ensure(ms = 15000) {
    if (this.status === "off") {
      const ready = (await this.refreshTask()) === "ready";
      if (!ready) throw new FanError(tr("Ta akcja działa w trybie administratora. Włącz go w menu ikony Deckly na komputerze."), 409);
      await this.start({ interactive: false, remember: false });
    }
    const t = this.now();
    while (!(this.status === "on" && this.data)) {
      if (this.status === "off" || this.now() - t > ms) throw new FanError(this.error || tr("Tryb administratora się nie włączył"), 409);
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  stop(reason = "", { forget = true } = {}) {
    if (forget) this.prefs.set({ on: false });
    if (this.status === "off") return this.public();
    this.send({ t: "quit" });
    const sock = this.sock;
    if (sock) setTimeout(() => sock.destroy(), 3000).unref?.();
    this.reset();
    this.error = reason;
    this.set("off");
    this.log(tr("Tryb administratora wyłączony (wentylatory wracają do BIOS)"));
    return this.public();
  }

  async remove() {
    if (!this.task) throw new FanError(tr("Tryb administratora nie jest zapisany na tym komputerze"), 409);
    if (this.removing) throw new FanError(tr("Usuwanie już trwa"), 409);
    this.removing = true;
    try {
      this.stop("");
      const r = await this.task.remove();
      this.task.forget?.();
      await this.refreshTask();
      if (r === "refused") throw new FanError(tr("Nie potwierdzono na komputerze"), 409);
      if (r === "outdated") throw new FanError(tr("Najpierw włącz tryb administratora (Windows zapyta o zgodę), potem usuń go z komputera"), 409);
      if (r === "failed") throw new FanError(tr("Nie udało się usunąć trybu administratora"), 500);
      if (r === "removed") this.log(tr("Tryb administratora usunięty z komputera"));
      return { ...this.public(), removed: r === "removed" };
    } finally {
      this.removing = false;
    }
  }

  lost() {
    if (this.status === "off") return;
    this.reset();
    this.error = tr("Pomocnik administratora zakończył pracę. Wentylatory wróciły do ustawień BIOS.");
    this.set("off");
    this.log(tr("Tryb administratora: pomocnik się rozłączył"));
    this.retry();
  }

  retry() {
    if (this.closing || !this.wanted || !this.task) return;
    const now = this.now();
    this.restarts = this.restarts.filter((t) => now - t < 300000);
    if (this.restarts.length >= 3) return;
    this.restarts.push(now);
    const t = setTimeout(() => {
      if (this.status === "off" && this.wanted && !this.closing) this.start({ interactive: false, remember: false }).catch(() => {});
    }, 3000);
    t.unref?.();
  }

  fail(reason) {
    this.reset();
    this.error = reason;
    this.set("off");
    this.log(tr`Tryb administratora: ${reason}`);
  }

  reset() {
    for (const t of this.timers) clearTimeout(t), clearInterval(t);
    this.timers = [];
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, message: tr("Tryb administratora się wyłączył") });
    }
    this.pending.clear();
    this.server?.close();
    this.server = null;
    this.sock = null;
    this.data = null;
    this.at = 0;
    if (this.mode === "task") this.task?.clear();
  }

  set(status) {
    if (this.status === status) return;
    this.status = status;
    this.emit("status", status);
  }

  cpuTemp() {
    if (this.status !== "on" || !this.data || this.now() - this.at > STALE_MS) return null;
    return this.data.cpu;
  }

  public() {
    const d = this.status === "on" && this.now() - this.at <= STALE_MS ? this.data : null;
    const p = this.prefs.get() || {};
    const names = p.names && typeof p.names === "object" ? p.names : {};
    const fans = (d?.fans || []).map((f) => ({ ...f, label: names[f.id] || "" }));
    return {
      status: this.status,
      available: this.available,
      error: this.error,
      wanted: p.on === true,
      mode: this.mode,
      task: this.taskState,
      ...(d || {}),
      curve: d?.curve || (Array.isArray(p.curve) ? p.curve : null),
      saved: PROFILES.includes(p.profile) ? p.profile : "auto",
      fans,
    };
  }

  close() {
    this.closing = true;
    this.stop("", { forget: false });
  }
}

module.exports = { FanControl, FanError, sanitizeState, fanCommand, launchScript, cleanCurve, cleanName, systemTask, helperCode, EXE };
