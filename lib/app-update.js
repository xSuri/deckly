"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { VERSION_RE, compareVersions } = require("./release-info");
const { stableNode, stableRoot } = require("./login");
const { tr } = require("./i18n");

const FIRST_CHECK_MS = 60e3;
const HOUR_MS = 3600e3;

class AppUpdate {
  constructor({ version, find = null, install, onChange = () => {}, everyHours = 6, firstMs = FIRST_CHECK_MS }) {
    Object.assign(this, { version, find, install, onChange, firstMs, everyMs: Math.max(1, everyHours) * HOUR_MS });
    this.item = null;
    this.timer = null;
  }

  snapshot() {
    return this.item && { ...this.item };
  }

  set(item) {
    this.item = item;
    this.onChange(this.snapshot());
  }

  offer(version) {
    const v = String(version);
    if (!VERSION_RE.test(v) || compareVersions(v, this.version) <= 0) return false;
    if (this.item?.state === "installing" || (this.item?.version === v && this.item.state === "ready")) return false;
    this.set({ version: v, state: "ready" });
    return true;
  }

  start() {
    if (this.find) this.later(this.firstMs);
  }

  later(ms) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.check(), ms);
    this.timer.unref?.();
  }

  async check() {
    try {
      const found = await this.find();
      if (found?.newer && found.unix) this.offer(found.version);
    } catch {
    }
    this.later(this.everyMs);
  }

  run() {
    if (!this.item) return false;
    if (this.item.state === "installing") return true;
    const { version } = this.item;
    this.set({ version, state: "installing" });
    Promise.resolve()
      .then(() => this.install(version))
      .catch((err) => this.set({ version, state: "failed", error: String(err?.message || "").slice(0, 240) || tr("Nie udało się zainstalować nowej wersji") }));
    return true;
  }

  stop() {
    clearTimeout(this.timer);
  }
}

const lastLine = (file) => {
  try {
    return fs.readFileSync(file, "utf8").trim().split("\n").pop().trim();
  } catch {
    return "";
  }
};

function runUpdateCommand({ dir, root = path.join(__dirname, ".."), env = process.env, node = stableNode(env), command = [path.join(stableRoot(root, env), "bin", "deckly.js"), "update"] }) {
  const log = path.join(dir, "logs", "update.log");
  fs.mkdirSync(path.dirname(log), { recursive: true });
  const out = fs.openSync(log, "w");
  const { DECKLY_SERVICE, ...rest } = env;
  return new Promise((resolve, reject) => {
    const child = spawn(node, command, { cwd: dir, detached: true, stdio: ["ignore", out, out], env: rest });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(lastLine(log)))));
    fs.closeSync(out);
  });
}

module.exports = { AppUpdate, runUpdateCommand };
