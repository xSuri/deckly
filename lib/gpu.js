"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { tr } = require("./i18n");

const FIELDS = [
  ["name", "name"],
  ["util", "utilization.gpu"],
  ["memUtil", "utilization.memory"],
  ["memUsed", "memory.used"],
  ["memTotal", "memory.total"],
  ["temp", "temperature.gpu"],
  ["power", "power.draw"],
  ["powerLimit", "power.limit"],
  ["fan", "fan.speed"],
  ["clock", "clocks.gr"],
  ["memClock", "clocks.mem"],
  ["clockMax", "clocks.max.gr"],
];

function findSmi() {
  const candidates =
    process.platform === "win32"
      ? [
          path.join(process.env.SystemRoot || "C:\\Windows", "System32", "nvidia-smi.exe"),
          path.join(process.env.ProgramFiles || "C:\\Program Files", "NVIDIA Corporation", "NVSMI", "nvidia-smi.exe"),
        ]
      : ["/usr/bin/nvidia-smi", "/usr/local/bin/nvidia-smi", "/usr/lib/wsl/lib/nvidia-smi"];
  return candidates.find((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
}

function parseSmiLine(line) {
  const parts = String(line).split(",").map((s) => s.trim());
  if (parts.length < FIELDS.length) return null;
  const out = {};
  FIELDS.forEach(([key], i) => {
    const raw = parts[i];
    if (key === "name") out.name = raw;
    else {
      const n = Number(raw);
      out[key] = raw === "" || /N\/A|Not Supported|Unknown/i.test(raw) || !Number.isFinite(n) ? null : n;
    }
  });
  if (out.memUsed !== null) out.memUsed = +(out.memUsed / 1024).toFixed(2);
  if (out.memTotal !== null) out.memTotal = +(out.memTotal / 1024).toFixed(2);
  return out.name ? out : null;
}

const QUICK_FAILS = 5;
const RETRY_MS = [30_000, 60_000, 120_000, 300_000];
const SILENT_MS = 20_000;

const hasReading = (g) => g.util !== null || g.temp !== null || g.memUsed !== null;

class GpuMonitor {
  constructor({ log = () => {}, intervalMs = 2000, find = findSmi, run = spawn, now = Date.now } = {}) {
    this.log = log;
    this.intervalMs = intervalMs;
    this.find = find;
    this.run = run;
    this.now = now;
    this.exe = find();
    this.child = null;
    this.data = null;
    this.at = 0;
    this.startedAt = 0;
    this.retryAt = 0;
    this.buffer = "";
    this.fails = 0;
  }

  get available() {
    return Boolean(this.exe) && this.fails < QUICK_FAILS;
  }

  failed() {
    this.fails += 1;
    if (this.fails < QUICK_FAILS) return;
    this.retryAt = this.now() + RETRY_MS[Math.min(this.fails - QUICK_FAILS, RETRY_MS.length - 1)];
    if (this.fails === QUICK_FAILS) this.log(tr("Karta graficzna nie odpowiada. Deckly spróbuje ponownie za chwilę."));
  }

  start() {
    const now = this.now();
    if (this.child) {
      if (now - Math.max(this.at, this.startedAt) <= SILENT_MS) return;
      this.stop();
      this.failed();
    }
    if (!this.exe || now < this.retryAt) return;
    if (this.fails >= QUICK_FAILS) this.exe = this.find() || this.exe;
    const args = [`--query-gpu=${FIELDS.map((f) => f[1]).join(",")}`, "--format=csv,noheader,nounits", `-lms`, String(this.intervalMs)];
    let child;
    try {
      child = this.run(this.exe, args, { windowsHide: true });
    } catch {
      this.failed();
      return;
    }
    this.child = child;
    this.startedAt = now;
    this.buffer = "";
    child.stdout.on("data", (d) => {
      if (this.child !== child) return;
      this.buffer += d.toString("utf8");
      let nl;
      while ((nl = this.buffer.indexOf("\n")) > -1) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1);
        const g = parseSmiLine(line);
        if (g && hasReading(g) && (!this.data || this.now() - this.at > this.intervalMs / 2 || g.name === this.data.name)) {
          this.data = g;
          this.at = this.now();
          this.fails = 0;
        }
      }
    });
    child.stderr.on("data", () => {});
    const ended = () => {
      if (this.child !== child) return;
      this.child = null;
      this.failed();
    };
    child.on("error", ended);
    child.on("exit", ended);
  }

  stop() {
    const child = this.child;
    this.child = null;
    child?.kill();
  }

  setInterval(ms) {
    const next = Math.max(500, Math.round(Number(ms) || 2000));
    if (next === this.intervalMs) return;
    this.intervalMs = next;
    if (this.child) {
      this.stop();
      this.start();
    }
  }

  read() {
    if (!this.data || this.now() - this.at > this.intervalMs * 3) return null;
    return this.data;
  }
}

module.exports = { GpuMonitor, parseSmiLine };
