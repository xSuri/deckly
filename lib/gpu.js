"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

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

class GpuMonitor {
  constructor({ log = () => {}, intervalMs = 2000 } = {}) {
    this.log = log;
    this.intervalMs = intervalMs;
    this.exe = findSmi();
    this.child = null;
    this.data = null;
    this.at = 0;
    this.buffer = "";
    this.fails = 0;
  }

  get available() {
    return Boolean(this.exe) && this.fails < 5;
  }

  start() {
    if (this.child || !this.available) return;
    const args = [`--query-gpu=${FIELDS.map((f) => f[1]).join(",")}`, "--format=csv,noheader,nounits", `-lms`, String(this.intervalMs)];
    let child;
    try {
      child = spawn(this.exe, args, { windowsHide: true });
    } catch {
      this.fails += 1;
      return;
    }
    this.child = child;
    this.buffer = "";
    child.stdout.on("data", (d) => {
      this.buffer += d.toString("utf8");
      let nl;
      while ((nl = this.buffer.indexOf("\n")) > -1) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1);
        const g = parseSmiLine(line);
        if (g && (!this.data || Date.now() - this.at > this.intervalMs / 2 || g.name === this.data.name)) {
          this.data = g;
          this.at = Date.now();
          this.fails = 0;
        }
      }
    });
    child.stderr.on("data", () => {});
    child.on("error", () => {
      this.fails += 1;
      this.child = null;
    });
    child.on("exit", (code) => {
      if (this.child === child) this.child = null;
      if (!child.stoppedByUs && code !== 0) this.fails += 1;
    });
  }

  stop() {
    if (this.child) {
      this.child.stoppedByUs = true;
      this.child.kill();
    }
    this.child = null;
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
    if (!this.data || Date.now() - this.at > this.intervalMs * 3) return null;
    return this.data;
  }
}

module.exports = { GpuMonitor, parseSmiLine };
