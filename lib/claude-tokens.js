const fs = require("fs");
const os = require("os");
const path = require("path");
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");
const { tr, N } = require("./i18n");

const KEEP_MS = 35 * 864e5;
const CACHE_V = 3;
const EVERY_MS = 3 * 60_000;
const SOON_MS = 60_000;
const IDLE_MS = 5 * 60_000;
const SAVE_MS = 10 * 60_000;
const CHUNK = 8 * 1024 * 1024;

const projectsDir = () => path.join(process.env.USERPROFILE || os.homedir(), ".claude", "projects");

function modelName(id) {
  const s = String(id || "").toLowerCase();
  const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
  let m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(s);
  if (m) return `${cap(m[1])} ${m[2]}${m[3] ? `.${m[3]}` : ""}`;
  m = /^claude-(\d{1,2})(?:-(\d{1,2}))?-([a-z]+)/.exec(s);
  if (m) return `${cap(m[3])} ${m[1]}${m[2] ? `.${m[2]}` : ""}`;
  return "";
}

function placeOf(entrypoint) {
  const s = String(entrypoint || "").toLowerCase();
  if (s.includes("vscode")) return "vscode";
  if (s.includes("desktop")) return "desktop";
  if (s === "cli") return "cli";
  if (s.includes("jetbrains")) return "jetbrains";
  if (s.startsWith("sdk")) return "sdk";
  if (s.includes("github")) return "github";
  if (s.includes("web") || s.includes("remote")) return "web";
  return "other";
}
const PLACE_NAMES = { vscode: "VS Code", desktop: N("Aplikacja Claude"), cli: "Terminal", jetbrains: "JetBrains", sdk: N("Skrypty (SDK)"), github: "GitHub", web: N("Przeglądarka"), other: N("Inne") };

function limitWeight(model, a, b, c, d) {
  const m = String(model || "").toLowerCase();
  const f = /opus|fable/.test(m) ? 1.67 : /haiku/.test(m) ? 0.33 : 1;
  return (a + 5 * b + 1.25 * c + 0.1 * d) * f;
}

function aggregate(msgs, now = Date.now(), { nameOf = modelName, weigh = limitWeight, placeNames = PLACE_NAMES } = {}) {
  const mid = new Date(now);
  mid.setHours(0, 0, 0, 0);
  const first = new Date(mid);
  first.setDate(1);
  const t = { today: mid.getTime() / 1000, five: (now - 5 * 3600e3) / 1000, week: (now - 7 * 864e5) / 1000, day: (now - 864e5) / 1000, month: first.getTime() / 1000 };
  const out = { today: { total: 0, out: 0 }, five: { total: 0, out: 0 }, week: { total: 0, out: 0 }, month: { total: 0, out: 0, days: 0, start: first.getTime() }, models: [], hours: new Array(24).fill(0), at: now };
  const models = new Map();
  const places = new Map();
  const days = new Set();
  const hourNow = Math.floor(now / 3600e3);
  const from = Math.min(t.week, t.month);
  for (const [ts, model, a, b, c, d, place] of msgs.values()) {
    if (ts < from) continue;
    const total = a + b + c + d;
    if (ts >= t.month) {
      out.month.total += total;
      out.month.out += b;
      days.add(new Date(ts * 1000).getDate());
    }
    if (ts < t.week) continue;
    out.week.total += total;
    out.week.out += b;
    if (ts >= t.today) {
      out.today.total += total;
      out.today.out += b;
    }
    if (ts >= t.five) {
      out.five.total += total;
      out.five.out += b;
    }
    if (ts >= t.day) {
      const i = 23 - (hourNow - Math.floor(ts / 3600));
      if (i >= 0 && i < 24) out.hours[i] += total;
    }
    if (model) models.set(model, (models.get(model) || 0) + b);
    const p = place || "other";
    places.set(p, (places.get(p) || 0) + weigh(model, a, b, c, d));
  }
  const named = new Map();
  for (const [id, n] of models) {
    const name = nameOf(id);
    if (name && n > 0) named.set(name, (named.get(name) || 0) + n);
  }
  out.month.days = days.size;
  const sum = [...named.values()].reduce((s, n) => s + n, 0);
  out.models = [...named]
    .sort((x, y) => y[1] - x[1])
    .slice(0, 4)
    .map(([name, n]) => ({ name, pct: sum ? Math.round((100 * n) / sum) : 0 }));
  const pw = [...places.values()].reduce((s, n) => s + n, 0);
  out.places = [...places]
    .filter(([, n]) => n > 0)
    .sort((x, y) => y[1] - x[1])
    .slice(0, 4)
    .map(([key, n]) => ({ key, name: placeNames[key] || placeNames.other, pct: pw ? Math.round((100 * n) / pw) : 0 }))
    .filter((p) => p.pct > 0);
  return out;
}

function whereWent(shares, places) {
  const sh = Array.isArray(shares) ? shares.filter((x) => x && Number.isFinite(x.pct)) : [];
  const pl = Array.isArray(places) ? places.filter((x) => x && x.pct > 0) : [];
  const cc = sh.find((x) => x.key === "claude_code");
  if (sh.length) {
    const rows = [];
    if (cc && pl.length) {
      const sum = pl.reduce((n, p) => n + p.pct, 0) || 100;
      let left = cc.pct;
      pl.forEach((p, i) => {
        const v = i === pl.length - 1 ? left : Math.min(left, Math.round((cc.pct * p.pct) / sum));
        left -= v;
        rows.push({ key: `cc-${p.key}`, name: tr(p.name), pct: Math.max(0, v), code: true });
      });
    } else if (cc) rows.push({ key: "claude_code", name: "Claude Code", pct: cc.pct, code: true });
    for (const x of sh) if (x.key !== "claude_code") rows.push({ key: x.key, name: tr(x.name), pct: x.pct, code: false });
    return { basis: "account", cc: cc ? cc.pct : null, rows: rows.filter((r) => r.pct > 0).sort((a, b) => b.pct - a.pct) };
  }
  if (pl.length) return { basis: "tokens", cc: null, rows: pl.map((p) => ({ key: `cc-${p.key}`, name: tr(p.name), pct: p.pct, code: true })) };
  return null;
}

function workerMain() {
  const { cacheFile } = workerData;
  let files = new Map();
  let msgs = new Map();
  let loaded = false;
  let idle = null;
  let dirty = false;
  let savedAt = 0;

  const load = () => {
    loaded = true;
    try {
      const c = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
      if (c && c.v === CACHE_V) {
        files = new Map(Object.entries(c.files || {}));
        msgs = new Map((c.msgs || []).map((r) => [r[0], r.slice(1)]));
      }
    } catch {
    }
  };
  const save = () => {
    if (!dirty) return;
    dirty = false;
    savedAt = Date.now();
    try {
      const data = JSON.stringify({ v: CACHE_V, files: Object.fromEntries(files), msgs: [...msgs].map(([k, r]) => [k, ...r]) });
      fs.writeFileSync(`${cacheFile}.tmp`, data);
      fs.renameSync(`${cacheFile}.tmp`, cacheFile);
    } catch {
    }
  };

  const MARK = Buffer.from('"output_tokens"');
  const take = (buf, s, e) => {
    let o;
    try {
      o = JSON.parse(buf.toString("utf8", s, e));
    } catch {
      return false;
    }
    const m = o && o.type === "assistant" ? o.message : null;
    const u = m && m.usage;
    if (!u || typeof u !== "object") return false;
    const ts = Date.parse(o.timestamp);
    if (!Number.isFinite(ts)) return false;
    const key = `${String(m.id || "").slice(0, 60)}:${String(o.requestId || "").slice(0, 60)}`;
    if (key === ":" || msgs.has(key)) return false;
    const n = (v) => (Number.isFinite(Number(v)) && v > 0 ? Math.round(Number(v)) : 0);
    msgs.set(key, [Math.round(ts / 1000), String(m.model || "").slice(0, 60), n(u.input_tokens), n(u.output_tokens), n(u.cache_creation_input_tokens), n(u.cache_read_input_tokens), placeOf(o.entrypoint)]);
    return true;
  };

  const readFrom = (file, from, size) => {
    let fd;
    try {
      fd = fs.openSync(file, "r");
    } catch {
      return from;
    }
    const buf = Buffer.allocUnsafe(CHUNK);
    let carry = null;
    let pos = from;
    let done = from;
    try {
      while (pos < size) {
        const n = fs.readSync(fd, buf, 0, Math.min(CHUNK, size - pos), pos);
        if (n <= 0) break;
        pos += n;
        const data = carry ? Buffer.concat([carry, buf.subarray(0, n)]) : buf.subarray(0, n);
        const last = data.lastIndexOf(10);
        if (last < 0) {
          carry = Buffer.from(data);
          continue;
        }
        let i = 0;
        while (i <= last) {
          const hit = data.indexOf(MARK, i);
          if (hit < 0 || hit > last) break;
          const s = data.lastIndexOf(10, hit) + 1;
          const e = data.indexOf(10, hit);
          take(data, s, e);
          i = e + 1;
        }
        done = pos - (data.length - last - 1);
        carry = last + 1 < data.length ? Buffer.from(data.subarray(last + 1)) : null;
      }
    } finally {
      fs.closeSync(fd);
    }
    return done;
  };

  const scan = (root, now) => {
    if (!loaded) load();
    const since = now - KEEP_MS;
    const seen = new Map();
    const walk = (dir, depth) => {
      let list;
      try {
        list = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of list) {
        const p = path.join(dir, e.name);
        if (e.isDirectory() && !e.isSymbolicLink() && depth < 4) walk(p, depth + 1);
        else if (e.isFile() && e.name.endsWith(".jsonl")) {
          try {
            const st = fs.statSync(p);
            if (st.mtimeMs >= since) seen.set(p, st.size);
          } catch {
          }
        }
      }
    };
    walk(root, 0);
    let changed = false;
    for (const [p, size] of seen) {
      const was = files.get(p);
      const from = was && was.size <= size && was.off <= size ? was.off : 0;
      if (was && was.size === size && from === was.off) continue;
      const off = readFrom(p, from, size);
      files.set(p, { size, off });
      changed = true;
    }
    for (const p of [...files.keys()]) if (!seen.has(p)) (files.delete(p), (changed = true));
    const cut = Math.round(since / 1000);
    for (const [k, r] of msgs) if (r[0] < cut) (msgs.delete(k), (changed = true));
    dirty = dirty || changed;
    if (Date.now() - savedAt >= SAVE_MS) save();
    return aggregate(msgs, now);
  };

  parentPort.on("message", (m) => {
    clearTimeout(idle);
    if (m && m.cmd === "scan") {
      let res;
      try {
        res = { ok: true, data: scan(String(m.root), Number(m.now) || Date.now()) };
      } catch (err) {
        res = { ok: false, error: String(err && err.message).slice(0, 200) };
      }
      parentPort.postMessage(res);
    }
    idle = setTimeout(() => {
      save();
      process.exit(0);
    }, IDLE_MS);
  });
}

if (!isMainThread && workerData && workerData.claudeTokens) workerMain();

class ClaudeTokens {
  constructor({ root = projectsDir, cacheFile = "", now = () => Date.now() } = {}) {
    this.root = root;
    this.cacheFile = cacheFile;
    this.now = now;
    this.data = null;
    this.at = 0;
    this.busy = false;
    this.worker = null;
    this.waiters = [];
  }

  spawn() {
    if (this.worker) return this.worker;
    const w = new Worker(__filename, { workerData: { claudeTokens: true, cacheFile: this.cacheFile }, resourceLimits: { maxOldGenerationSizeMb: 384 } });
    w.unref();
    w.on("message", (m) => this.waiters.shift()?.(m));
    const gone = () => {
      if (this.worker === w) this.worker = null;
      for (const f of this.waiters.splice(0)) f({ ok: false, error: tr("wątek zakończony") });
    };
    w.on("exit", gone);
    w.on("error", gone);
    this.worker = w;
    return w;
  }

  async refresh({ soon = false } = {}) {
    const now = this.now();
    if (!this.cacheFile || this.busy) return false;
    if (this.at && now - this.at < (soon ? SOON_MS : EVERY_MS)) return false;
    this.busy = true;
    this.at = now;
    try {
      const w = this.spawn();
      const res = await new Promise((resolve) => {
        this.waiters.push(resolve);
        w.postMessage({ cmd: "scan", root: typeof this.root === "function" ? this.root() : this.root, now });
      });
      if (!res.ok || !res.data) return false;
      const before = JSON.stringify(this.data && { ...this.data, at: 0 });
      this.data = res.data;
      return JSON.stringify({ ...res.data, at: 0 }) !== before;
    } finally {
      this.busy = false;
    }
  }

  stop() {
    this.worker?.terminate().catch(() => {});
    this.worker = null;
  }
}

module.exports = { ClaudeTokens, aggregate, modelName, placeOf, whereWent };
