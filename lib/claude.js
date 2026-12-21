"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { AccountUsage } = require("./claude-usage");
const { ClaudeTokens, whereWent } = require("./claude-tokens");
const { BackgroundTasks } = require("./claude-bg");
const { tr, locale } = require("./i18n");

const SAFETY_MS = 20_000;
const FULL_MS = 90_000;
const MIN_GAP_MS = 1500;
const STATUSES = ["busy", "idle", "waiting"];

const home = () => process.env.USERPROFILE || os.homedir();
const claudeDir = () => path.join(home(), ".claude");
const snapshotPath = () => path.join(claudeDir(), "usage-snapshot.json");
const VERSION_NODE = /^(.*)[\\/]app[\\/][^\\/]+[\\/]runtime[\\/](node(?:\.exe)?)$/i;
const samePath = (a, b) => {
  const norm = (p) => path.resolve(p).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
};

function findExe() {
  if (process.platform !== "win32") return require("./platform/exec").createFinder()("claude") || null;
  const c = [path.join(home(), ".local", "bin", "claude.exe")];
  return c.find((p) => fs.existsSync(p)) || null;
}

const clean = (s, max) =>
  String(s ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

function waitingText(w) {
  const t = String(w || "").toLowerCase();
  if (!t) return tr("czeka na Ciebie");
  if (/perm|approv|tool|allow/.test(t)) return tr("czeka na zgodę");
  if (/plan/.test(t)) return tr("czeka na akceptację planu");
  if (/question|ask|input|answer|elicit/.test(t)) return tr("czeka na odpowiedź");
  return tr("czeka na Ciebie");
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

function transcriptPath(cwd, sessionId, root = path.join(os.homedir(), ".claude", "projects")) {
  if (!/^[0-9a-f-]{8,64}$/i.test(String(sessionId || "")) || !cwd) return "";
  const slug = String(cwd).replace(/[^a-zA-Z0-9]/g, "-");
  if (!slug || slug.length > 240) return "";
  return path.join(root, slug, `${sessionId}.jsonl`);
}

function transcriptTime(cwd, sessionId, root) {
  const file = transcriptPath(cwd, sessionId, root);
  if (!file) return 0;
  try {
    return Math.round(fs.statSync(file).mtimeMs);
  } catch {
    return 0;
  }
}

function agentFiles(text, root) {
  let arr;
  try {
    arr = JSON.parse(String(text || "[]"));
  } catch {
    return null;
  }
  if (!Array.isArray(arr)) return null;
  return arr
    .slice(0, 40)
    .map((a) => ({ pid: Number(a?.pid), file: transcriptPath(a?.cwd, a?.sessionId, root), since: Number(a?.startedAt) || 0 }))
    .filter((a) => Number.isInteger(a.pid) && a.pid > 0 && a.file);
}

function parseAgents(text, lastActive = transcriptTime, bgOf = () => 0) {
  let arr;
  try {
    arr = JSON.parse(String(text || "[]"));
  } catch {
    return null;
  }
  if (!Array.isArray(arr)) return null;
  const out = [];
  for (const a of arr.slice(0, 40)) {
    const pid = Number(a?.pid);
    if (!Number.isInteger(pid) || pid <= 0) continue;
    const reported = STATUSES.includes(a.status) ? a.status : "idle";
    const bg = reported === "idle" ? Math.max(0, Math.min(99, Math.floor(Number(bgOf(pid)) || 0))) : 0;
    const status = bg ? "busy" : reported;
    const project = clean(path.win32.basename(String(a.cwd || "")), 80);
    out.push({
      pid,
      name: clean(a.name, 120) || project || tr("Sesja"),
      project,
      status,
      bg,
      waiting: status === "waiting" ? waitingText(a.waitingFor) : "",
      kind: a.kind === "background" ? "background" : "interactive",
      startedAt: Number(a.startedAt) || 0,
      lastAt: Number(lastActive(a.cwd, a.sessionId)) || 0,
    });
  }
  const rank = { waiting: 0, busy: 1, idle: 2 };
  const recent = (s) => Math.max(s.lastAt, s.startedAt);
  return out.sort((x, y) => rank[x.status] - rank[y.status] || recent(y) - recent(x));
}

function parseUsage(text, at = Date.now()) {
  let d;
  try {
    d = JSON.parse(String(text || ""));
  } catch {
    return null;
  }
  if (!d || typeof d !== "object") return null;
  const win = (w) => {
    if (!w || typeof w.used_percentage !== "number" || !Number.isFinite(w.used_percentage)) return null;
    const resets = Number(w.resets_at) > 0 ? Number(w.resets_at) * 1000 : 0;
    if (resets && resets < at) return { pct: 0, resets: 0, renewed: true };
    return { pct: Math.max(0, Math.min(100, Math.round(w.used_percentage))), resets };
  };
  const rl = d.rate_limits || {};
  const ctx = d.context_window?.used_percentage;
  return {
    model: clean(d.model?.display_name, 40),
    five: win(rl.five_hour),
    week: win(rl.seven_day),
    context: typeof ctx === "number" && Number.isFinite(ctx) ? Math.round(ctx) : null,
    at,
  };
}

const statusLineScript = () => `const T = ${JSON.stringify({ locale: locale(), context: tr("kontekst"), week: tr("tydzień"), renews: tr("odnowa") })};
const fs = require("fs"), path = require("path"), os = require("os");
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", () => {
  const dir = path.join(process.env.USERPROFILE || os.homedir(), ".claude");
  const file = path.join(dir, "usage-snapshot.json");
  try { fs.writeFileSync(file + ".tmp", input); fs.renameSync(file + ".tmp", file); } catch {}
  let d = {};
  try { d = JSON.parse(input); } catch {}
  const rl = d.rate_limits || {};
  const pct = (w) => (w && typeof w.used_percentage === "number" ? Math.round(w.used_percentage) + "%" : "-");
  const parts = [(d.model && d.model.display_name) || "Claude"];
  const ctx = d.context_window && d.context_window.used_percentage;
  if (typeof ctx === "number") parts.push(T.context + " " + Math.round(ctx) + "%");
  parts.push("5 h " + pct(rl.five_hour), T.week + " " + pct(rl.seven_day));
  if (rl.five_hour && rl.five_hour.resets_at) {
    parts.push(T.renews + " " + new Date(rl.five_hour.resets_at * 1000).toLocaleTimeString(T.locale, { hour: "2-digit", minute: "2-digit" }));
  }
  process.stdout.write(parts.join(" · "));
});
`;

class ClaudeAgents {
  constructor({ broadcast = () => {}, wanted = () => true, onEvent = () => {}, exe = findExe(), run = null, dataDir = "", account, tokens, bg, accountOn = () => true } = {}) {
    this.broadcast = broadcast;
    this.accountOn = accountOn;
    this.wanted = wanted;
    this.onEvent = onEvent;
    this.exe = exe;
    this.run = run || ((args) => new Promise((resolve, reject) => {
      execFile(this.exe, args, { timeout: 8000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
    }));
    this.dataDir = dataDir;
    this.account = account === undefined ? new AccountUsage() : account;
    this.tokens = tokens === undefined ? (dataDir ? new ClaudeTokens({ cacheFile: path.join(dataDir, "claude-tokens.json") }) : null) : tokens;
    this.bg = bg === undefined ? new BackgroundTasks() : bg;
    this.raw = "";
    this.sessions = [];
    this.usage = null;
    this.sent = "";
    this.prev = null;
    this.busy = false;
    this.lastAt = 0;
    this.fullAt = 0;
    this.sig = "";
    this.snapAt = 0;
    this.timer = null;
    this.watcher = null;
    this.debounce = null;
  }

  get installed() {
    return Boolean(this.exe);
  }

  start() {
    if (!this.exe) return;
    this.statusLineRepair();
    this.statusLineRefresh();
    const dir = path.join(claudeDir(), "sessions");
    try {
      this.watcher = fs.watch(dir, { persistent: false }, (ev, name) => {
        if (name && !String(name).endsWith(".json")) return;
        clearTimeout(this.debounce);
        this.debounce = setTimeout(() => this.poll(), 350);
      });
      this.watcher.on("error", () => {});
    } catch {
    }
    this.timer = setInterval(() => this.poll({ safety: true }), SAFETY_MS);
    this.timer.unref?.();
    this.poll();
  }

  stop() {
    this.tokens?.stop();
    clearInterval(this.timer);
    clearTimeout(this.debounce);
    try {
      this.watcher?.close();
    } catch {}
  }

  async sessionSig() {
    const dir = path.join(claudeDir(), "sessions");
    try {
      const names = (await fs.promises.readdir(dir)).filter((n) => n.endsWith(".json")).sort();
      const parts = await Promise.all(names.map((n) => fs.promises.stat(path.join(dir, n)).then((s) => `${n}:${s.size}:${Math.round(s.mtimeMs)}`, () => n)));
      return parts.join("|");
    } catch {
      return "";
    }
  }

  async readUsage() {
    try {
      const st = await fs.promises.stat(snapshotPath());
      if (st.mtimeMs === this.snapAt && this.usage) {
        if (this.usage.five?.resets && this.usage.five.resets < Date.now()) this.usage = { ...this.usage, five: { pct: 0, resets: 0, renewed: true } };
        if (this.usage.week?.resets && this.usage.week.resets < Date.now()) this.usage = { ...this.usage, week: { pct: 0, resets: 0, renewed: true } };
        return;
      }
      this.snapAt = st.mtimeMs;
      const u = parseUsage(await fs.promises.readFile(snapshotPath(), "utf8"), Math.round(st.mtimeMs));
      if (u) this.usage = u;
    } catch {
      this.usage = null;
    }
  }

  async poll({ safety = false } = {}) {
    if (!this.exe || this.busy) return;
    if (!this.wanted() && this.prev) return;
    const now = Date.now();
    if (now - this.lastAt < MIN_GAP_MS) {
      clearTimeout(this.debounce);
      this.debounce = setTimeout(() => this.poll(), MIN_GAP_MS - (now - this.lastAt) + 50);
      return;
    }
    this.busy = true;
    try {
      await this.readUsage();
      if (this.wanted()) this.extras();
      const sig = await this.sessionSig();
      const stale = safety && (now - this.fullAt > FULL_MS || this.sessions.some((s) => !alive(s.pid)));
      if (sig !== this.sig || stale || !this.prev) {
        this.sig = sig;
        this.lastAt = this.fullAt = Date.now();
        const raw = await this.run(["agents", "--json"]);
        const files = agentFiles(raw);
        if (files) {
          this.raw = raw;
          this.bg?.track(files);
        }
      }
      if (this.raw) {
        await this.bg?.refresh();
        const list = parseAgents(this.raw, transcriptTime, (pid) => this.bg?.count(pid) || 0);
        if (list) this.update(list);
      }
      this.send();
    } catch {
    } finally {
      this.busy = false;
    }
  }

  extras(soon = false) {
    if (!this.exe) return;
    for (const src of [this.account, this.tokens]) {
      if (!src || (src === this.account && !this.accountOn())) continue;
      src.refresh({ soon }).then((changed) => changed && this.send(), () => {});
    }
  }

  bump() {
    this.extras(true);
  }

  mergedUsage() {
    const acc = this.accountOn() ? this.account?.view() || null : null;
    const s = this.usage;
    if (!acc) return s;
    const top = this.tokens?.data?.models?.[0]?.name || "";
    return {
      source: "account",
      plan: acc.plan,
      five: acc.five,
      week: acc.week,
      scoped: acc.scoped,
      shares: acc.shares,
      meter: acc.meter,
      at: acc.at,
      model: s?.model || top,
      context: s?.context ?? null,
    };
  }

  update(list) {
    const prev = this.prev;
    const next = new Map(list.map((s) => [s.pid, s.status]));
    if (prev) {
      for (const s of list) {
        const was = prev.get(s.pid);
        if (s.status === "waiting" && was && was !== "waiting") this.onEvent({ kind: "waiting", session: s });
        else if (s.status === "idle" && was === "busy") this.onEvent({ kind: "done", session: s });
      }
    }
    this.prev = next;
    this.sessions = list;
  }

  snapshot() {
    const c = { busy: 0, waiting: 0, idle: 0 };
    for (const s of this.sessions) c[s.status] += 1;
    const usage = this.mergedUsage();
    const tokens = this.tokens?.data || null;
    return {
      installed: this.installed,
      sessions: this.sessions,
      counts: c,
      usage,
      tokens,
      where: whereWent(usage?.shares, tokens?.places),
      account: this.account && this.accountOn() ? this.account.state : "off",
      statusLine: this.statusLineState(),
    };
  }

  send() {
    const snap = this.snapshot();
    const j = JSON.stringify(snap);
    if (j === this.sent) return;
    this.sent = j;
    this.broadcast({ type: "claude", ...snap });
  }

  statusLineState() {
    if (this._slAt && Date.now() - this._slAt < 30_000) return this._sl;
    let v = "none";
    try {
      const s = JSON.parse(fs.readFileSync(path.join(claudeDir(), "settings.json"), "utf8"));
      const cmd = String(s?.statusLine?.command || "");
      v = !cmd ? "none" : /claude-statusline\.js|statusline-usage/.test(cmd) ? "ours" : "other";
    } catch {
      v = "none";
    }
    this._sl = v;
    this._slAt = Date.now();
    return v;
  }

  statusLineRepair({ node = process.execPath } = {}) {
    try {
      if (!this.dataDir) return false;
      const s = JSON.parse(fs.readFileSync(path.join(claudeDir(), "settings.json"), "utf8"));
      const cmd = String(s?.statusLine?.command || "");
      const ref = /"([^"]*[\\/]claude-statusline\.js)"/.exec(cmd)?.[1];
      if (!ref) return false;
      if (fs.existsSync(ref)) {
        if (!samePath(ref, path.join(this.dataDir, "claude-statusline.js"))) return false;
        const old = VERSION_NODE.exec(/^"([^"]+)"/.exec(cmd)?.[1] || "");
        if (!old || !samePath(path.join(old[1], "runtime", old[2]), node)) return false;
        this.statusLineSetup({ node });
        return true;
      }
      const parent = (p) => path.dirname(path.dirname(path.resolve(p))).toLowerCase();
      if (parent(ref) !== path.dirname(path.resolve(this.dataDir)).toLowerCase()) return false;
      this.statusLineSetup({ node });
      return true;
    } catch {
      return false;
    }
  }

  statusLineRefresh() {
    if (!this.dataDir) return;
    const file = path.join(this.dataDir, "claude-statusline.js");
    const text = statusLineScript();
    try {
      if (fs.readFileSync(file, "utf8") !== text) fs.writeFileSync(file, text);
    } catch {
    }
  }

  statusLineSetup({ node = process.execPath } = {}) {
    const settingsFile = path.join(claudeDir(), "settings.json");
    let raw = "{}";
    try {
      raw = fs.readFileSync(settingsFile, "utf8");
    } catch (err) {
      if (err.code !== "ENOENT") throw Object.assign(new Error(tr("Nie udało się odczytać ustawień Claude Code")), { status: 500 });
    }
    let s;
    try {
      s = JSON.parse(raw);
    } catch {
      throw Object.assign(new Error(tr("Ustawienia Claude Code mają błąd, popraw je najpierw ręcznie")), { status: 409 });
    }
    const cur = String(s?.statusLine?.command || "");
    if (cur && !/claude-statusline\.js/.test(cur)) {
      throw Object.assign(new Error(tr("Masz już własną linię stanu w Claude Code. Zostawiam ją bez zmian")), { status: 409 });
    }
    if (!this.dataDir) throw Object.assign(new Error(tr("Brak folderu danych")), { status: 500 });
    fs.mkdirSync(this.dataDir, { recursive: true });
    const script = path.join(this.dataDir, "claude-statusline.js");
    fs.writeFileSync(script, statusLineScript());
    const backup = `${settingsFile}.przed-panelem.json`;
    const mode = fs.existsSync(settingsFile) ? fs.statSync(settingsFile).mode & 0o777 : 0o600;
    if (raw.trim() && raw.trim() !== "{}" && !fs.existsSync(backup)) fs.writeFileSync(backup, raw, { mode });
    const q = (p) => `"${String(p).replace(/\\/g, "/")}"`;
    s.statusLine = { type: "command", command: `${q(node)} ${q(script)}` };
    fs.mkdirSync(claudeDir(), { recursive: true });
    fs.writeFileSync(`${settingsFile}.tmp`, JSON.stringify(s, null, 2) + "\n", { mode });
    fs.renameSync(`${settingsFile}.tmp`, settingsFile);
    this._slAt = 0;
    return { ok: true };
  }
}

module.exports = { ClaudeAgents, parseAgents, agentFiles, parseUsage, waitingText, transcriptTime, statusLineScript };
