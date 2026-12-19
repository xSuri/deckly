"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { tr } = require("./i18n");

const EXE = path.join(__dirname, "..", "audio", "deck-audio.exe");
const BANDS = 48;
const FPS = 30;
const LINGER_MS = 4000;
const LINE_RE = new RegExp(`^b ([0-9a-f]{${BANDS * 2}})$`);
const MAX_BUFFERED = 64 * 1024;

class AudioViz {
  constructor({ exe = EXE, spawnImpl = spawn, log = () => {} } = {}) {
    this.exe = exe;
    this.spawnImpl = spawnImpl;
    this.log = log;
    this.subs = new Set();
    this.proc = null;
    this.stopTimer = null;
    this.starts = [];
    this.silent = true;
  }

  get available() {
    return fs.existsSync(this.exe);
  }

  want(ws, on) {
    if (on) {
      this.subs.add(ws);
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
      this.start();
      if (this.silent) this.sendTo(ws, '{"type":"viz","z":true}');
    } else {
      this.drop(ws);
    }
  }

  drop(ws) {
    if (!this.subs.delete(ws) || this.subs.size) return;
    clearTimeout(this.stopTimer);
    this.stopTimer = setTimeout(() => this.stop(), LINGER_MS);
  }

  start() {
    if (this.proc || !this.available) return;
    const now = Date.now();
    this.starts = this.starts.filter((t) => now - t < 60_000);
    if (this.starts.length >= 3) return;
    this.starts.push(now);
    let proc;
    try {
      proc = this.spawnImpl(this.exe, ["--bands", String(BANDS), "--fps", String(FPS)], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    } catch (err) {
      this.log(tr`Paski dźwięku: ${err.message}`);
      return;
    }
    this.proc = proc;
    this.silent = true;
    let buf = "";
    proc.stdout.setEncoding("ascii");
    proc.stdout.on("data", (chunk) => {
      buf += chunk;
      if (buf.length > 64 * 1024) buf = buf.slice(-1024);
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        this.onLine(buf.slice(0, nl).trim());
        buf = buf.slice(nl + 1);
      }
    });
    proc.stdin.on("error", () => {});
    proc.on("error", (err) => this.log(tr`Paski dźwięku: ${err.message}`));
    proc.on("exit", () => {
      if (this.proc !== proc) return;
      this.proc = null;
      if (this.subs.size) setTimeout(() => this.subs.size && this.start(), 1000);
    });
  }

  stop() {
    clearTimeout(this.stopTimer);
    this.stopTimer = null;
    const proc = this.proc;
    this.proc = null;
    if (!proc) return;
    try {
      proc.stdin.end();
    } catch {}
    setTimeout(() => {
      try {
        if (proc.exitCode === null) proc.kill();
      } catch {}
    }, 1500).unref?.();
  }

  onLine(line) {
    const m = LINE_RE.exec(line);
    if (m) {
      this.silent = false;
      this.broadcast(`{"type":"viz","b":"${m[1]}"}`);
    } else if (line === "z") {
      this.silent = true;
      this.broadcast('{"type":"viz","z":true}');
    } else if (line.startsWith("e ")) {
      this.log(tr`Paski dźwięku: ${line.slice(2, 160)}`);
    }
  }

  broadcast(text) {
    for (const ws of this.subs) this.sendTo(ws, text);
  }

  sendTo(ws, text) {
    if (ws.readyState !== 1) {
      if (ws.readyState > 1) this.drop(ws);
      return;
    }
    if (ws.bufferedAmount > MAX_BUFFERED) return;
    ws.send(text);
  }
}

module.exports = { AudioViz, BANDS, LINE_RE };
