"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFile } = require("child_process");
const { tr } = require("./i18n");
const { createFinder } = require("./platform/exec");

const MAX = 8;
const LIST_MS = 10_000;
const GIT_MS = 15_000;
const GIT_TIMEOUT = 5000;
const UNTRACKED_MS = 60_000;
const UNTRACKED_TIMEOUT = 12_000;
const OPEN_WITH = ["code", "terminal", "claude", "explorer"];

const WINDOWS = process.platform === "win32";

function folderFromUri(uri, windows = WINDOWS) {
  const u = String(uri || "");
  if (!windows) {
    if (!u.startsWith("file:///")) return null;
    try {
      const dir = decodeURIComponent(u.slice(7));
      return dir.includes("\0") ? null : path.posix.normalize(dir).replace(/(.)\/+$/, "$1");
    } catch {
      return null;
    }
  }
  if (!/^file:\/\/\/[a-z](%3a|:)\//i.test(u)) return null;
  let p;
  try {
    p = decodeURIComponent(u.slice(8));
  } catch {
    return null;
  }
  if (!/^[a-z]:\//i.test(p) || p.includes("\0")) return null;
  return path.win32.normalize(p[0].toUpperCase() + p.slice(1)).replace(/\\+$/, "");
}

const projectId = (dir) => crypto.createHash("sha1").update(dir.toLowerCase()).digest("hex").slice(0, 12);

function parseGitStatus(text) {
  const out = { branch: "", changes: 0, ahead: 0, behind: 0 };
  for (const line of String(text || "").split(/\r?\n/)) {
    if (line.startsWith("# branch.head ")) {
      const b = line.slice(14).trim();
      out.branch = b === "(detached)" ? "" : b;
    } else if (line.startsWith("# branch.ab ")) {
      const m = /\+(\d+) -(\d+)/.exec(line);
      if (m) {
        out.ahead = Number(m[1]);
        out.behind = Number(m[2]);
      }
    } else if (/^[12u?] /.test(line)) out.changes += 1;
  }
  out.branch = out.branch.slice(0, 80);
  return out;
}

function git(dir, args, timeout) {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["-C", dir, ...args],
      { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } },
      (err, stdout) => resolve(err ? { err } : { out: stdout })
    );
  });
}

async function gitStatus(dir) {
  const r = await git(dir, ["status", "--porcelain=v2", "--branch", "--untracked-files=no"], GIT_TIMEOUT);
  if (r.err) return r.err.killed ? { branch: "", changes: null, ahead: 0, behind: 0 } : null;
  return parseGitStatus(r.out);
}

async function gitUntracked(dir) {
  const r = await git(dir, ["status", "--porcelain=v2", "--untracked-files=normal"], UNTRACKED_TIMEOUT);
  if (r.err) return null;
  return String(r.out).split(/\r?\n/).filter((l) => l.startsWith("? ")).length;
}

function storageRoots(env = process.env) {
  const home = env.HOME || require("os").homedir();
  const base = WINDOWS ? env.APPDATA || "" : process.platform === "darwin" ? path.join(home, "Library", "Application Support") : env.XDG_CONFIG_HOME || path.join(home, ".config");
  const names = WINDOWS ? ["Code", "Code - Insiders"] : ["Code", "Code - Insiders", "Code - OSS", "VSCodium"];
  return names.map((n) => path.join(base, n, "User", "workspaceStorage"));
}

const quoteArg = (dir) => (WINDOWS ? `"${dir}"` : `"${dir.replace(/(["\\$`])/g, "\\$1")}"`);

function codeExe() {
  if (!WINDOWS) {
    const which = createFinder();
    return which("code") || which("code-insiders") || which("codium") || which("/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code") || null;
  }
  const c = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "Microsoft VS Code", "Code.exe"),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Microsoft VS Code", "Code.exe"),
    process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "Microsoft VS Code", "Code.exe"),
  ].filter(Boolean);
  return c.find((p) => fs.existsSync(p)) || null;
}

class Projects {
  constructor({ storageDirs } = {}) {
    this.storageDirs = storageDirs || storageRoots();
    this.cache = null;
    this.cacheAt = 0;
    this.pending = null;
    this.git = new Map();
    this.untracked = new Map();
    this.untrackedBusy = false;
    this.byId = new Map();
  }

  async recent() {
    const found = new Map();
    for (const root of this.storageDirs) {
      let names = [];
      try {
        names = await fs.promises.readdir(root);
      } catch {
        continue;
      }
      await Promise.all(
        names.map(async (n) => {
          const d = path.join(root, n);
          try {
            const raw = await fs.promises.readFile(path.join(d, "workspace.json"), "utf8");
            const dir = folderFromUri(JSON.parse(raw).folder);
            if (!dir) return;
            const st = await fs.promises.stat(path.join(d, "state.vscdb")).catch(() => fs.promises.stat(d));
            const key = dir.toLowerCase();
            const at = st.mtimeMs;
            if (!found.has(key) || found.get(key).at < at) found.set(key, { dir, at });
          } catch {
          }
        })
      );
    }
    const list = [...found.values()].sort((a, b) => b.at - a.at);
    const out = [];
    for (const p of list) {
      if (out.length >= MAX) break;
      const ok = await fs.promises.stat(p.dir).then((s) => s.isDirectory(), () => false);
      if (ok) out.push(p);
    }
    return out;
  }

  async gitFor(dir) {
    const c = this.git.get(dir);
    let value;
    if (c && Date.now() - c.at < GIT_MS) value = c.value;
    else {
      value = await gitStatus(dir);
      this.git.set(dir, { at: Date.now(), value });
    }
    if (!value) return null;
    const u = this.untracked.get(dir);
    return { ...value, changes: value.changes === null ? null : value.changes + (u?.n ?? 0), fresh: u?.n != null };
  }

  async countUntracked(dirs) {
    if (this.untrackedBusy) return;
    this.untrackedBusy = true;
    try {
      for (const dir of dirs) {
        const u = this.untracked.get(dir);
        if (u && Date.now() - u.at < UNTRACKED_MS) continue;
        const n = await gitUntracked(dir);
        this.untracked.set(dir, { at: Date.now(), n });
        this.cache = null;
      }
    } finally {
      this.untrackedBusy = false;
    }
  }

  async build() {
    const recent = await this.recent();
    this.byId = new Map(recent.map((p) => [projectId(p.dir), p.dir]));
    const out = new Array(recent.length);
    let next = 0;
    const worker = async () => {
      while (next < recent.length) {
        const i = next++;
        const p = recent[i];
        const git = await this.gitFor(p.dir);
        out[i] = { id: projectId(p.dir), name: path.win32.basename(p.dir) || p.dir, at: Math.round(p.at), git };
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    for (const m of [this.git, this.untracked]) for (const d of [...m.keys()]) if (!recent.some((p) => p.dir === d)) m.delete(d);
    this.countUntracked(out.filter((p) => p.git).map((p) => p.dir)).catch(() => {});
    return out;
  }

  async list({ fresh = false } = {}) {
    if (!fresh && this.cache && Date.now() - this.cacheAt < LIST_MS) return this.cache;
    if (!this.pending) {
      this.pending = this.build()
        .then((list) => {
          this.cache = list;
          this.cacheAt = Date.now();
          return list;
        })
        .finally(() => (this.pending = null));
    }
    return this.pending;
  }

  async actionFor(id, how = "code") {
    if (!OPEN_WITH.includes(how)) throw Object.assign(new Error(tr("Nieznany sposób otwarcia")), { status: 400 });
    if (!this.byId.size) await this.list();
    const dir = this.byId.get(String(id || ""));
    if (!dir) throw Object.assign(new Error(tr("Tego projektu nie ma już na liście")), { status: 404 });
    const name = path.win32.basename(dir) || dir;
    if (how === "code") {
      const exe = codeExe();
      if (!exe) throw Object.assign(new Error(tr("Nie znaleziono VS Code na tym komputerze")), { status: 404 });
      return { name, label: `VS Code: ${name}`, icon: "code", action: { type: "open", target: exe, args: quoteArg(dir), focus: false } };
    }
    if (how === "terminal") return { name, label: `Terminal: ${name}`, icon: "terminal", action: { type: "terminal", shell: "auto", window: "tab", dir } };
    if (how === "claude") return { name, label: `Claude Code: ${name}`, icon: "bot", action: { type: "terminal", shell: "auto", window: "tab", dir, command: "claude", run: true } };
    return { name, label: tr`Folder: ${name}`, icon: "folder", action: { type: "open", target: dir } };
  }
}

module.exports = { Projects, folderFromUri, parseGitStatus, projectId, OPEN_WITH };
