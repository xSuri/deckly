"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
const { tr } = require("./i18n");

const ROOT_FILES = new Set(["server.js", "actions.js", "package.json"]);
const CODE_DIRS = ["lib", path.join("lib", "platform")];
const LIB_RE = /^[\w.-]+\.(js|ps1)$/i;
const LANG_RE = /^[a-z]{2}\.json$/;

function buildId(dir) {
  const hash = crypto.createHash("sha1");
  const walk = (d) => {
    let list;
    try {
      list = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of list) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        try {
          const st = fs.statSync(p);
          hash.update(`${path.relative(dir, p)}:${st.size}:${Math.round(st.mtimeMs)}\n`);
        } catch {
        }
      }
    }
  };
  walk(dir);
  return hash.digest("hex").slice(0, 12);
}

function isServerFile(name, inLib = false) {
  if (!name) return false;
  const base = path.basename(String(name));
  return inLib ? LIB_RE.test(base) : ROOT_FILES.has(base);
}

function fileSig(file) {
  try {
    const st = fs.statSync(file);
    return st.isFile() ? `${st.size}:${Math.round(st.mtimeMs)}` : "-";
  } catch {
    return "-";
  }
}

function syntaxError(file) {
  if (LANG_RE.test(path.basename(file)) && fs.existsSync(file)) {
    try {
      JSON.parse(fs.readFileSync(file, "utf8"));
      return null;
    } catch (err) {
      return err.message;
    }
  }
  if (!/\.js$/i.test(file) || !fs.existsSync(file)) return null;
  const r = spawnSync(process.execPath, ["--check", file], { encoding: "utf8", timeout: 15000, windowsHide: true });
  if (r.status === 0) return null;
  const line = String(r.stderr || r.error?.message || tr("błąd składni")).split(/\r?\n/).find((l) => /Error/.test(l));
  return line || tr("błąd składni");
}

class Updater {
  constructor({ root, publicDir = path.join(root, "public"), onClient = () => {}, onServer = () => {}, log = console.log, clientDelay = 900, serverDelay = 2500 }) {
    Object.assign(this, { root, publicDir, onClient, onServer, log, clientDelay, serverDelay });
    this.build = buildId(publicDir);
    this.watchers = [];
    this.changed = new Set();
    this.clientTimer = null;
    this.serverTimer = null;
    this.lastError = "";
    this.sigs = new Map();
    for (const f of ROOT_FILES) this.sigs.set(path.join(root, f), fileSig(path.join(root, f)));
    try {
      for (const dir of CODE_DIRS) {
        const full = path.join(root, dir);
        for (const f of fs.readdirSync(full)) if (isServerFile(f, true)) this.sigs.set(path.join(full, f), fileSig(path.join(full, f)));
      }
      for (const f of fs.readdirSync(path.join(root, "lib", "lang"))) if (LANG_RE.test(f)) this.sigs.set(path.join(root, "lib", "lang", f), fileSig(path.join(root, "lib", "lang", f)));
    } catch {
    }
  }

  start() {
    const watch = (dir, opts, fn) => {
      try {
        const w = fs.watch(dir, opts, fn);
        w.on("error", () => {});
        this.watchers.push(w);
      } catch {
      }
    };
    watch(this.publicDir, { recursive: true }, () => this.clientChanged());
    watch(this.root, {}, (_ev, f) => isServerFile(f) && this.serverChanged(path.join(this.root, String(f))));
    for (const dir of CODE_DIRS) {
      const full = path.join(this.root, dir);
      watch(full, {}, (_ev, f) => isServerFile(f, true) && this.serverChanged(path.join(full, String(f))));
    }
    const lib = path.join(this.root, "lib");
    watch(path.join(lib, "lang"), {}, (_ev, f) => LANG_RE.test(String(f)) && this.serverChanged(path.join(lib, "lang", String(f))));
    return this;
  }

  stop() {
    for (const w of this.watchers) w.close();
    this.watchers = [];
    clearTimeout(this.clientTimer);
    clearTimeout(this.serverTimer);
  }

  clientChanged() {
    clearTimeout(this.clientTimer);
    this.clientTimer = setTimeout(() => {
      const next = buildId(this.publicDir);
      if (next === this.build) return;
      this.build = next;
      this.onClient(next);
    }, this.clientDelay);
  }

  serverChanged(file) {
    const sig = fileSig(file);
    if (this.sigs.get(file) === sig) return;
    this.sigs.set(file, sig);
    this.changed.add(file);
    clearTimeout(this.serverTimer);
    this.serverTimer = setTimeout(() => this.checkServer(), this.serverDelay);
  }

  checkServer() {
    const files = [...this.changed];
    this.changed.clear();
    const all = [path.join(this.root, "server.js"), path.join(this.root, "actions.js"), ...files];
    for (const f of new Set(all)) {
      const err = syntaxError(f);
      if (err) {
        const msg = `   ${tr`Nowa wersja ma błąd w ${path.relative(this.root, f)}: ${err}. Działam dalej na starej.`}`;
        if (msg !== this.lastError) this.log(msg);
        this.lastError = msg;
        for (const x of files) this.changed.add(x);
        return;
      }
    }
    this.lastError = "";
    this.onServer(files.map((f) => path.relative(this.root, f)));
  }
}

module.exports = { Updater, buildId, isServerFile, syntaxError };
