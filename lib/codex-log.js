"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { aggregate } = require("./claude-tokens");
const { tr, N } = require("./i18n");

const CACHE_V = 1;
const KEEP_MS = 35 * 864e5;
const WALK_MS = 5 * 60e3;
const SAVE_MS = 60e3;
const COUNT_MS = 3 * 60e3;
const CHUNK = 4 << 20;
const MAX_LINE = 1 << 20;
const HEAD = 400;
const NL = 10;
const FILE_RE = /^rollout-[\w-]{1,120}\.jsonl$/;
const ID_RE = /^[\w-]{8,64}$/;
const LINE_RE = /^\{"timestamp":"([^"]{10,40})",(?:"\w+":(?:-?\d+|true|false|null|"[^"]{0,80}"),)*?"type":"(\w+)","payload":\{(?:"type":"(\w+)")?/;
const CALL_ID_RE = /"call_id":"([^"]{1,120})"/;

const IDLE_OPEN_MS = 12 * 3600e3;
const IDLE_NO_LOCK_MS = 3600e3;
const FRESH_MS = 3 * 60e3;
const STUCK_MS = 10 * 60e3;
const STUCK_TOOL_MS = 45 * 60e3;

const codexDir = () => process.env.CODEX_HOME || path.join(process.env.USERPROFILE || os.homedir(), ".codex");

const clean = (s, max) =>
  String(s ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : 0);

function codexModelName(id) {
  const s = clean(id, 60).toLowerCase();
  if (!/^[a-z0-9][a-z0-9.:_-]*$/.test(s)) return "";
  const words = s.split(/[-_]+/).filter((w) => w && w !== "latest");
  const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
  if (words[0] === "gpt" && words.length > 1) return [`GPT-${/^\d/.test(words[1]) ? words[1] : cap(words[1])}`, ...words.slice(2).map(cap)].join(" ");
  return /^o\d/.test(words[0]) ? words.join("-") : words.map(cap).join(" ");
}

const PLACES = { vscode: "VS Code", desktop: N("Aplikacja Codex"), cli: "Terminal", jetbrains: "JetBrains", sdk: N("Skrypty (SDK)"), other: N("Inne") };

function codexPlace(originator, source) {
  const s = `${originator || ""} ${typeof source === "string" ? source : ""}`.toLowerCase();
  if (/vscode|cursor|windsurf/.test(s)) return "vscode";
  if (/jetbrains|xcode/.test(s)) return "jetbrains";
  if (/desktop|chatgpt|codex_app|electron/.test(s)) return "desktop";
  if (/exec|sdk|mcp/.test(s)) return "sdk";
  if (/cli|tui|terminal/.test(s)) return "cli";
  return "other";
}

const codexWeight = (model, input, output, cacheWrite, cached) => input + 8 * output + cacheWrite + 0.1 * cached;

const PLAN_NAMES = { plus: "Plus", pro: "Pro", prolite: "Pro Lite", go: "Go", free: "Free", team: "Team", business: "Business", enterprise: "Enterprise", edu: "Edu" };
const planName = (p) => {
  const s = clean(p, 30).toLowerCase();
  if (!s || s === "unknown") return "";
  return PLAN_NAMES[s] || s.split(/[_\s-]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
};

function windowOf(w, at) {
  const pct = Number(w?.used_percent);
  const minutes = Number(w?.window_minutes);
  if (!w || !Number.isFinite(pct) || !(minutes > 0)) return null;
  const resets = Number(w.resets_at) > 0 ? Number(w.resets_at) * 1000 : Number(w.resets_in_seconds) > 0 ? at + Number(w.resets_in_seconds) * 1000 : 0;
  return { pct: Math.max(0, Math.min(100, Math.round(pct))), resets, span: Math.round(minutes * 60e3) };
}

function nowOf(w, now) {
  if (!w) return null;
  return w.resets && w.resets <= now ? { pct: 0, resets: 0, renewed: true, span: w.span } : w;
}

function approvalWait(name, input, st) {
  if (name === "request_user_input") return { why: "answer", after: 2000 };
  if (name === "request_permissions") return { why: "approval", after: 2000 };
  const asks = st.policy && st.policy !== "never" && (!st.reviewer || st.reviewer === "user");
  if (!asks) return null;
  if (name === "apply_patch") return { why: "approval", after: 5000 };
  if (!/^(exec|exec_command|shell|shell_command|local_shell|container\.exec)$/.test(name)) return null;
  const escalated = /require_escalated|with_escalated_permissions\\?"?\s*:\s*true/.test(input);
  if (!escalated && st.policy !== "untrusted") return null;
  const limit = Number(/(?:yield_time_ms|timeout_ms)\D{1,8}(\d{1,8})/.exec(input)?.[1]) || 0;
  return { why: "approval", after: Math.max(10e3, Math.min(limit, 10 * 60e3)) + 2000 };
}

const blank = (file) => ({ file, size: 0, off: 0, id: "", project: "", place: "other", sub: false, name: "", startedAt: 0, model: "", policy: "", reviewer: "", turn: 0, ask: false, last: 0, calls: {}, records: false });

class CodexLog {
  constructor({ root = codexDir, cacheFile = "", now = () => Date.now(), chunk = CHUNK } = {}) {
    this.root = typeof root === "function" ? root : () => root;
    this.cacheFile = cacheFile;
    this.now = now;
    this.chunk = chunk;
    this.forget();
  }

  forget() {
    this.files = new Map();
    this.msgs = new Map();
    this.limits = new Map();
    this.names = new Map();
    this.namesSig = "";
    this.loaded = false;
    this.walkedAt = 0;
    this.savedAt = 0;
    this.dirty = false;
    this.counted = null;
    this.countedAt = 0;
    this.keys = new Map();
    this.keySeq = 0;
    this.pending = null;
  }

  wipe() {
    this.forget();
    if (this.cacheFile) fs.rm(this.cacheFile, { force: true }, () => {});
  }

  load() {
    this.loaded = true;
    if (!this.cacheFile) return;
    try {
      const c = JSON.parse(fs.readFileSync(this.cacheFile, "utf8"));
      if (c?.v !== CACHE_V) return;
      for (const [k, st] of Object.entries(c.files || {})) if (FILE_RE.test(k)) this.files.set(k, { ...blank(""), ...st });
      for (const r of c.msgs || []) this.msgs.set(r[0], r.slice(1));
      for (const [k, v] of Object.entries(c.limits || {})) this.limits.set(k, v);
    } catch {
    }
  }

  save(force = false) {
    if (!this.cacheFile || !this.dirty || !this.loaded) return;
    if (!force && this.now() - this.savedAt < SAVE_MS) return;
    this.savedAt = this.now();
    this.dirty = false;
    try {
      const data = JSON.stringify({ v: CACHE_V, files: Object.fromEntries(this.files), msgs: [...this.msgs].map(([k, r]) => [k, ...r]), limits: Object.fromEntries(this.limits) });
      fs.writeFileSync(`${this.cacheFile}.tmp`, data, { mode: 0o600 });
      fs.renameSync(`${this.cacheFile}.tmp`, this.cacheFile);
    } catch {
    }
  }

  async listDir(dir, out) {
    let names;
    try {
      names = await fs.promises.readdir(dir);
    } catch {
      return;
    }
    for (const n of names) if (FILE_RE.test(n)) out.set(n, path.join(dir, n));
  }

  async walk() {
    const out = new Map();
    const sessions = path.join(this.root(), "sessions");
    const dirs = async (dir, re) => {
      try {
        return (await fs.promises.readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory() && re.test(e.name)).map((e) => path.join(dir, e.name));
      } catch {
        return [];
      }
    };
    await this.listDir(path.join(this.root(), "archived_sessions"), out);
    await this.listDir(sessions, out);
    for (const y of await dirs(sessions, /^\d{4}$/)) for (const m of await dirs(y, /^\d{2}$/)) for (const d of await dirs(m, /^\d{2}$/)) await this.listDir(d, out);
    return out;
  }

  async recent(now) {
    const out = new Map();
    for (const t of [now, now - 864e5]) {
      const d = new Date(t);
      const two = (n) => String(n).padStart(2, "0");
      await this.listDir(path.join(this.root(), "sessions", String(d.getFullYear()), two(d.getMonth() + 1), two(d.getDate())), out);
    }
    const locks = (await this.locks()) || new Set();
    for (const [k, st] of this.files) if (!out.has(k) && (now - st.last < 2 * 864e5 || locks.has(k.slice(-42, -6)))) out.set(k, st.file);
    return out;
  }

  refresh() {
    if (this.pending) return this.pending;
    const run = this.scan().finally(() => {
      if (this.pending === run) this.pending = null;
    });
    this.pending = run;
    return run;
  }

  async scan() {
    if (!this.loaded) this.load();
    const files = this.files;
    const now = this.now();
    const since = now - KEEP_MS;
    const full = now - this.walkedAt >= WALK_MS;
    const found = full ? await this.walk() : await this.recent(now);
    if (full) this.walkedAt = now;
    await this.readNames();
    for (const [key, file] of found) {
      let stat;
      try {
        stat = await fs.promises.stat(file);
      } catch {
        if (!full) this.walkedAt = 0;
        continue;
      }
      if (files !== this.files) return;
      let st = this.files.get(key);
      if (!st || stat.size < st.off) {
        st = blank(file);
        if (stat.mtimeMs < since) st.off = st.size = stat.size;
        this.files.set(key, st);
        this.dirty = true;
      }
      if (st.file !== file) {
        st.file = file;
        this.dirty = true;
      }
      if (stat.size === st.size) continue;
      try {
        if (!st.id && st.off > 0) await this.readHead(st);
        await this.read(st, stat.size);
        st.size = stat.size;
        this.dirty = true;
      } catch {
      }
    }
    if (files !== this.files) return;
    if (full) {
      for (const k of [...this.files.keys()]) if (!found.has(k)) (this.files.delete(k), (this.dirty = true));
      const cut = Math.round(since / 1000);
      for (const [k, r] of this.msgs) if (r[0] < cut) (this.msgs.delete(k), (this.dirty = true));
    }
    this.save();
  }

  async readNames() {
    const file = path.join(this.root(), "session_index.jsonl");
    try {
      const st = await fs.promises.stat(file);
      const sig = `${st.size}:${st.mtimeMs}`;
      if (sig === this.namesSig || st.size > 16 << 20) return;
      const text = await fs.promises.readFile(file, "utf8");
      const names = new Map();
      for (const line of text.split("\n")) {
        if (!line) continue;
        try {
          const r = JSON.parse(line);
          if (ID_RE.test(String(r.id)) && r.thread_name) names.set(r.id, clean(r.thread_name, 120));
        } catch {
        }
      }
      this.names = names;
      this.namesSig = sig;
    } catch {
    }
  }

  async readHead(st) {
    const fh = await fs.promises.open(st.file, "r");
    try {
      const buf = Buffer.allocUnsafe(256 << 10);
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      const e = buf.subarray(0, bytesRead).indexOf(NL);
      if (e > 0) this.line(st, buf.subarray(0, e), false);
    } finally {
      await fh.close();
    }
  }

  async read(st, size) {
    const fh = await fs.promises.open(st.file, "r");
    try {
      const buf = Buffer.allocUnsafe(Math.max(1, Math.min(this.chunk, size - st.off)));
      let pos = st.off;
      let parts = [];
      let len = 0;
      while (pos < size) {
        const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, size - pos), pos);
        if (!bytesRead) break;
        const data = buf.subarray(0, bytesRead);
        let s = 0;
        while (s < data.length) {
          const e = data.indexOf(NL, s);
          const piece = data.subarray(s, e < 0 ? data.length : e);
          if (e >= 0 && !len) this.line(st, piece, piece.length > MAX_LINE);
          else {
            if (len < MAX_LINE) parts.push(Buffer.from(piece.subarray(0, MAX_LINE - len)));
            len += piece.length;
            if (e >= 0) {
              this.line(st, Buffer.concat(parts), len > MAX_LINE);
              parts = [];
              len = 0;
            }
          }
          if (e < 0) break;
          s = e + 1;
          st.off = pos + s;
        }
        pos += bytesRead;
      }
    } finally {
      await fh.close();
    }
  }

  line(st, buf, long) {
    const head = buf.toString("latin1", 0, Math.min(buf.length, HEAD));
    const m = LINE_RE.exec(head);
    const at = m ? Date.parse(m[1]) : 0;
    if (!at) return;
    const read = () => {
      if (long) return null;
      try {
        return JSON.parse(buf.toString("utf8")).payload || null;
      } catch {
        return null;
      }
    };
    st.last = Math.max(st.last, at);
    switch (m[3] ? `${m[2]}/${m[3]}` : m[2]) {
      case "session_meta":
        return st.id ? undefined : this.meta(st, read(), at);
      case "turn_context":
        return this.context(st, read());
      case "token_usage_record":
        return this.usageRecord(st, read(), at);
      case "event_msg/token_count":
        return this.tokenCount(st, read(), at);
      case "event_msg/task_started":
      case "event_msg/turn_started":
        Object.assign(st, { turn: at, ask: false, calls: {} });
        return;
      case "event_msg/turn_aborted":
        Object.assign(st, { turn: 0, ask: false, calls: {} });
        return;
      case "event_msg/task_complete":
      case "event_msg/turn_complete":
        Object.assign(st, { turn: 0, calls: {} });
        return;
      case "event_msg/user_message":
        st.ask = false;
        return;
      case "response_item/function_call":
      case "response_item/custom_tool_call":
      case "response_item/local_shell_call":
        return this.call(st, read(), at);
      case "response_item/function_call_output":
      case "response_item/custom_tool_call_output": {
        const id = CALL_ID_RE.exec(head)?.[1];
        if (id) delete st.calls[id];
      }
    }
  }

  meta(st, p, at) {
    if (!p || !ID_RE.test(String(p.id))) return;
    st.id = String(p.id);
    st.project = clean(path.win32.basename(String(p.cwd || "")), 80);
    st.place = codexPlace(p.originator, p.source);
    st.sub = p.thread_source === "subagent" || Boolean(p.source && typeof p.source === "object" && "subagent" in p.source);
    st.startedAt = Date.parse(p.timestamp) || at;
  }

  context(st, p) {
    if (!p) return;
    if (p.model) st.model = clean(p.model, 60);
    st.policy = clean(typeof p.approval_policy === "string" ? p.approval_policy : p.approval_policy ? "custom" : "", 30);
    st.reviewer = clean(p.approvals_reviewer, 30);
    if (p.cwd) st.project = clean(path.win32.basename(String(p.cwd)), 80) || st.project;
  }

  call(st, p, at) {
    const id = p && clean(p.call_id, 120);
    if (!id) return;
    const name = clean(p.name || (p.type === "local_shell_call" ? "local_shell" : ""), 60);
    if (name === "request_user_input_async") st.ask = true;
    const input = typeof p.input === "string" ? p.input : typeof p.arguments === "string" ? p.arguments : "";
    const wait = approvalWait(name, input, st);
    st.calls[id] = { at, ...(wait && { why: wait.why, after: wait.after }) };
  }

  add(key, st, at, model, u) {
    if (!u || typeof u !== "object" || this.msgs.has(key)) return;
    const cached = Math.min(num(u.cached_input_tokens), num(u.input_tokens));
    const written = Math.min(num(u.cache_write_input_tokens), num(u.input_tokens) - cached);
    const row = [Math.round(at / 1000), clean(model, 60), num(u.input_tokens) - cached - written, num(u.output_tokens), written, cached, st.place];
    if (!(row[2] + row[3] + row[4] + row[5]) || at < this.now() - KEEP_MS) return;
    this.msgs.set(key, row);
    this.counted = null;
  }

  usageRecord(st, p, at) {
    if (!p?.usage || !p.response_id) return;
    st.records = true;
    if (p.model) st.model = clean(p.model, 60);
    this.add(`r:${clean(p.response_id, 80)}`, st, at, p.model || st.model, p.usage);
  }

  tokenCount(st, p, at) {
    if (!p) return;
    const last = p.info?.last_token_usage;
    if (last && !st.records) {
      const all = p.info.total_token_usage || {};
      this.add(`t:${num(all.total_tokens)}:${num(last.input_tokens)}:${num(last.cached_input_tokens)}:${num(last.output_tokens)}:${num(last.reasoning_output_tokens)}`, st, at, st.model, last);
    }
    const r = p.rate_limits;
    const wins = [windowOf(r?.primary, at), windowOf(r?.secondary, at)].filter(Boolean);
    if (!wins.length) return;
    const id = clean(r.limit_id || "codex", 60);
    if ((this.limits.get(id)?.at || 0) > at) return;
    const credits = r.credits?.has_credits && !r.credits.unlimited && Number.isFinite(Number(r.credits.balance)) ? Number(r.credits.balance) : null;
    this.limits.set(id, { at, name: clean(r.limit_name, 40), plan: planName(r.plan_type), wins, credits });
  }

  usage(now = this.now()) {
    const all = [...this.limits.entries()].sort((a, b) => b[1].at - a[1].at);
    const main = this.limits.get("codex") || all[0]?.[1];
    if (!main) return null;
    const pick = (wins, long) => wins.filter((w) => (w.span > 12 * 3600e3) === long).map((w) => nowOf(w, now)).sort((a, b) => b.pct - a.pct)[0] || null;
    const scoped = all
      .filter(([, l]) => l !== main && now - l.at < 7 * 864e5)
      .map(([id, l]) => ({ name: l.name || codexModelName(id) || id, ...(pick(l.wins, true) || pick(l.wins, false)) }))
      .filter((x) => x.pct > 0)
      .slice(0, 2);
    const model = [...this.files.values()].filter((st) => st.model && !st.sub).sort((a, b) => b.last - a.last)[0]?.model;
    return { source: "files", plan: main.plan, five: pick(main.wins, false), week: pick(main.wins, true), scoped, shares: [], at: main.at, model: codexModelName(model), context: null, credits: main.credits };
  }

  tokens(now = this.now()) {
    if (!this.counted || now - this.countedAt >= COUNT_MS) {
      this.counted = this.msgs.size ? aggregate(this.msgs, now, { nameOf: codexModelName, weigh: codexWeight, placeNames: PLACES }) : null;
      this.countedAt = now;
    }
    return this.counted;
  }

  keyOf(id) {
    if (!this.keys.has(id)) this.keys.set(id, ++this.keySeq);
    return this.keys.get(id);
  }

  async locks() {
    try {
      const names = await fs.promises.readdir(path.join(this.root(), "thread-writer-locks"));
      return new Set(names.filter((n) => n.endsWith(".lock")).map((n) => n.slice(0, -5)));
    } catch {
      return null;
    }
  }

  stateOf(st, now) {
    const quiet = now - st.last;
    if (!st.turn) return st.ask ? { status: "waiting", why: "answer" } : { status: "idle" };
    const calls = Object.values(st.calls);
    const wait = calls.find((c) => c.why && now - c.at >= c.after);
    if (wait) return { status: "waiting", why: wait.why };
    return { status: quiet > (calls.length ? STUCK_TOOL_MS : STUCK_MS) ? "idle" : "busy" };
  }

  sessions({ locks = null, now = this.now() } = {}) {
    const out = [];
    for (const st of this.files.values()) {
      if (!st.id || st.sub || /[\\/]archived_sessions[\\/]/.test(st.file)) continue;
      const quiet = now - st.last;
      if (quiet > (locks?.has(st.id) ? IDLE_OPEN_MS : locks ? FRESH_MS : IDLE_NO_LOCK_MS)) continue;
      const { status, why } = this.stateOf(st, now);
      out.push({
        key: this.keyOf(st.id),
        name: this.names.get(st.id) || st.project || tr("Sesja"),
        project: st.project,
        status,
        bg: 0,
        waiting: status !== "waiting" ? "" : why === "approval" ? tr("czeka na zgodę") : tr("czeka na odpowiedź"),
        kind: st.place === "sdk" ? "background" : "interactive",
        place: st.place,
        startedAt: st.startedAt,
        lastAt: st.last,
      });
    }
    const rank = { waiting: 0, busy: 1, idle: 2 };
    return out.sort((x, y) => rank[x.status] - rank[y.status] || y.lastAt - x.lastAt).slice(0, 20);
  }
}

module.exports = { CodexLog, codexDir, codexModelName, codexPlace, approvalWait };
