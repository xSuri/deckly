"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFile } = require("child_process");
const { tr, N } = require("./i18n");
const { createFinder } = require("./platform/exec");

const MAX = 8;
const LIST_MS = 10_000;
const GIT_MS = 15_000;
const GIT_TIMEOUT = 5000;
const UNTRACKED_MS = 60_000;
const UNTRACKED_TIMEOUT = 12_000;
const OPEN_WITH = ["code", "terminal", "claude", "explorer"];
const GIT_OPS = ["fetch", "pull", "push", "switch"];
const GIT_SLOW_MS = 180_000;
const MAX_BRANCHES = 60;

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
  const out = { branch: "", changes: 0, ahead: 0, behind: 0, upstream: false };
  for (const line of String(text || "").split(/\r?\n/)) {
    if (line.startsWith("# branch.head ")) {
      const b = line.slice(14).trim();
      out.branch = b === "(detached)" ? "" : b;
    } else if (line.startsWith("# branch.upstream ")) out.upstream = true;
    else if (line.startsWith("# branch.ab ")) {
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

const QUIET = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_MERGE_AUTOEDIT: "no", GIT_EDITOR: "true", LC_ALL: "C" };
const GIT_WORDS = [
  [/non-fast-forward|fetch first/, N("Na serwerze są nowsze zmiany. Najpierw je pobierz")],
  [/fast-forward/, N("Twoje zmiany i te z serwera się rozeszły. Połącz je w terminalu albo w VS Code")],
  [/would be overwritten/, N("Masz niezapisane zmiany w tych samych plikach. Zapisz je w Git albo cofnij i spróbuj jeszcze raz")],
  [/could not read (Username|Password)|Authentication failed|Permission denied|terminal prompts disabled/i, N("Git prosi o logowanie. Zaloguj się raz w terminalu na komputerze")],
  [/Could not resolve host|unable to access|Could not read from remote/i, N("Nie ma połączenia ze zdalnym repozytorium")],
  [/no tracking information/, N("Ta gałąź nie ma odpowiednika na serwerze. Najpierw wyślij zmiany")],
  [/already used by worktree|already checked out/, N("Ta gałąź jest otwarta w innym folderze")],
];

function gitError(err, stderr) {
  if (err.killed) return tr("Git nie odpowiedział na czas. Spróbuj w terminalu");
  if (err.code === "ENOENT") return tr("Nie ma programu Git na tym komputerze");
  const known = GIT_WORDS.find(([re]) => re.test(stderr));
  if (known) return tr(known[1]);
  const lines = String(stderr || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const text = lines.find((l) => /^(fatal|error):|\[(remote )?rejected\]/.test(l)) || lines.at(-1) || "";
  return text.replace(/^(fatal|error):\s*/, "").replace(/\/\/[^/@\s]+@/g, "//").slice(0, 240) || tr("Git zakończył się błędem");
}

function gitRun(dir, args) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "git",
      ["-C", dir, ...args],
      { timeout: GIT_SLOW_MS, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, ...QUIET } },
      (err, stdout, stderr) => (err ? reject(Object.assign(new Error(gitError(err, stderr)), { status: 409 })) : resolve(stdout))
    );
    child.stdin?.end();
  });
}

function parseBranches(text) {
  const local = [];
  const remote = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const [ref, head] = line.split("\t");
    if (ref?.startsWith("refs/heads/")) local.push({ name: ref.slice(11), here: head === "*", remote: false });
    else if (ref?.startsWith("refs/remotes/")) {
      const name = ref.slice(13).split("/").slice(1).join("/");
      if (name && name !== "HEAD") remote.push({ name, here: false, remote: true });
    }
  }
  const seen = new Set();
  return [...local, ...remote].filter((b) => !b.name.startsWith("-") && !seen.has(b.name) && seen.add(b.name)).slice(0, MAX_BRANCHES);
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
    this.gitBusy = new Set();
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

  async folder(id) {
    if (!this.byId.size) await this.list();
    const dir = this.byId.get(String(id || ""));
    if (!dir) throw Object.assign(new Error(tr("Tego projektu nie ma już na liście")), { status: 404 });
    return { dir, name: path.win32.basename(dir) || dir };
  }

  async branches(id) {
    const { dir } = await this.folder(id);
    return parseBranches(await gitRun(dir, ["for-each-ref", "--sort=-committerdate", "--format=%(refname)%09%(HEAD)", "refs/heads", "refs/remotes"]));
  }

  async gitDo(id, op, branch = "") {
    if (!GIT_OPS.includes(op)) throw Object.assign(new Error(tr("Nieznane polecenie")), { status: 400 });
    const { dir, name } = await this.folder(id);
    if (this.gitBusy.has(dir)) throw Object.assign(new Error(tr("Git już pracuje w tym projekcie")), { status: 409 });
    this.gitBusy.add(dir);
    try {
      let result = "";
      if (op === "fetch") await gitRun(dir, ["fetch", "--prune"]);
      else if (op === "pull") await gitRun(dir, ["pull", "--ff-only"]);
      else if (op === "push") {
        const now = await gitStatus(dir);
        if (!now?.branch) throw Object.assign(new Error(tr("Projekt nie stoi na żadnej gałęzi")), { status: 409 });
        const remote = now.upstream ? "" : (await gitRun(dir, ["remote"])).split(/\r?\n/).find(Boolean);
        if (!now.upstream && !remote) throw Object.assign(new Error(tr("Ten projekt nie ma zdalnego repozytorium")), { status: 409 });
        await gitRun(dir, now.upstream ? ["push"] : ["push", "--set-upstream", remote, now.branch]);
        result = now.branch;
      } else {
        if (!(await this.branches(id)).some((b) => b.name === branch)) throw Object.assign(new Error(tr("Tej gałęzi już nie ma")), { status: 404 });
        await gitRun(dir, ["switch", branch]);
        result = branch;
      }
      this.git.delete(dir);
      this.untracked.delete(dir);
      this.cache = null;
      return { name, result, git: await this.gitFor(dir) };
    } finally {
      this.gitBusy.delete(dir);
    }
  }

  async actionFor(id, how = "code") {
    if (!OPEN_WITH.includes(how)) throw Object.assign(new Error(tr("Nieznany sposób otwarcia")), { status: 400 });
    const { dir, name } = await this.folder(id);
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

module.exports = { Projects, folderFromUri, parseGitStatus, parseBranches, projectId, OPEN_WITH };
