"use strict";

const os = require("os");
const { computer } = require("./platform");

const CACHE_MS = 800;
const VOLUMES_MS = 15000;
const VIRTUAL_NIC = /vmware|virtualbox|vethernet|hyper-v|wsl|loopback|tap-|tunnel|vpn|wireguard|openvpn|zerotier|tailscale|bluetooth|npcap|teredo|isatap|pseudo|^(docker|veth|br-|virbr|vnet|lxc|lxd|cni|flannel|podman|wg|tun|utun|awdl|llw|anpi|ap\d|gif|stf|bridge|vmenet)/i;
const HIDDEN_PROCS = new Set(["Idle", "System", "Registry", "Memory Compression", "Secure System", "smss", "csrss", "wininit", "services", "lsass", "fontdrvhost", "dwm", "(sd-pam)", "kernel_task"]);

function parseProcLines(text) {
  const out = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const p = line.split("|");
    if (p.length < 4) continue;
    const pid = Number(p[0]);
    if (!Number.isFinite(pid)) continue;
    out.push({ pid, name: p[1], cpu: Number(p[2]) || 0, mem: Number(p[3]) || 0 });
  }
  return out;
}

function groupProcesses(prev, cur, elapsedSec, threads) {
  const prevMap = new Map((prev || []).map((p) => [p.pid, p.cpu]));
  const groups = new Map();
  for (const p of cur) {
    if (HIDDEN_PROCS.has(p.name)) continue;
    const before = prevMap.get(p.pid);
    const delta = before === undefined ? 0 : Math.max(0, p.cpu - before);
    const pct = elapsedSec > 0 ? (100 * delta) / (elapsedSec * Math.max(1, threads)) : 0;
    const g = groups.get(p.name) || { name: p.name, count: 0, cpu: 0, mem: 0 };
    g.count += 1;
    g.cpu += pct;
    g.mem += p.mem;
    groups.set(p.name, g);
  }
  return [...groups.values()].map((g) => ({ ...g, cpu: Math.min(100, +g.cpu.toFixed(1)) }));
}

function pickNetwork(list) {
  const real = (list || []).filter((n) => !VIRTUAL_NIC.test(`${n.n} ${n.d}`));
  const use = real.length ? real : list || [];
  let rx = 0;
  let tx = 0;
  let main = null;
  for (const n of use) {
    rx += Number(n.rx) || 0;
    tx += Number(n.tx) || 0;
    if (!main || (Number(n.rx) || 0) > (Number(main.rx) || 0)) main = n;
  }
  return { rx, tx, name: main?.n || "", desc: main?.d || "", speed: Number(main?.sp) || 0 };
}

class NetRate {
  constructor({ readNet, now = Date.now }) {
    this.readNet = readNet;
    this.now = now;
    this.prev = null;
    this.rate = null;
    this.busy = false;
  }

  poll() {
    if (this.busy) return;
    this.busy = true;
    Promise.resolve()
      .then(() => this.readNet())
      .then((list) => {
        const cur = { at: this.now(), ...pickNetwork(list) };
        const prev = this.prev;
        this.prev = cur;
        if (!prev) return;
        const sec = (cur.at - prev.at) / 1000;
        if (sec <= 0.2 || sec > 15) return;
        this.rate = { rx: Math.max(0, (cur.rx - prev.rx) / sec), tx: Math.max(0, (cur.tx - prev.tx) / sec), at: cur.at };
      })
      .catch(() => {})
      .finally(() => {
        this.busy = false;
      });
  }

  read(maxAge = 7000) {
    return this.rate && this.now() - this.rate.at <= maxAge ? this.rate : null;
  }
}

class SysMonitor {
  constructor({ source, live, gpu }) {
    this.source = source;
    this.live = live;
    this.gpu = gpu;
    this.prev = null;
    this.cache = null;
    this.cacheAt = 0;
    this.inflight = null;
    this.volumes = [];
    this.volumesAt = 0;
    this.descs = new Map();
    this.descRetryAt = 0;
    this.vramUsed = null;
  }

  async sample() {
    const raw = await this.source.stats();
    return { at: Date.now(), procs: Array.isArray(raw.procs) ? raw.procs : parseProcLines(raw.procs), net: pickNetwork(raw.net), raw };
  }

  get() {
    if (this.cache && Date.now() - this.cacheAt < CACHE_MS) return Promise.resolve(this.cache);
    if (!this.inflight) {
      this.inflight = this.compute()
        .then((r) => {
          this.cache = r;
          this.cacheAt = Date.now();
          return r;
        })
        .finally(() => (this.inflight = null));
    }
    return this.inflight;
  }

  async compute() {
    let cur = await this.sample();
    if (!this.prev || cur.at - this.prev.at > 30000) {
      this.prev = cur;
      await new Promise((r) => setTimeout(r, 400));
      cur = await this.sample();
    }
    const prev = this.prev;
    this.prev = cur;
    const sec = Math.max(0.2, (cur.at - prev.at) / 1000);
    const threads = os.cpus().length;
    const groups = groupProcesses(prev.procs, cur.procs, sec, threads);

    const top = new Set([...groups].sort((a, b) => b.cpu - a.cpu).slice(0, 20).map((g) => g.name));
    for (const g of [...groups].sort((a, b) => b.mem - a.mem).slice(0, 20)) top.add(g.name);
    const missing = Date.now() < this.descRetryAt ? [] : [...top].filter((n) => !this.descs.has(n)).slice(0, 25);
    if (missing.length) {
      try {
        const map = await this.source.describe(missing);
        for (const n of missing) this.descs.set(n, map[n] || { d: "", p: "" });
      } catch {
        this.descRetryAt = Date.now() + 60_000;
      }
    }
    const withDesc = (g) => ({ ...g, desc: this.descs.get(g.name)?.d || "", icon: Boolean(this.descs.get(g.name)?.p) });
    const byCpu = [...groups].sort((a, b) => b.cpu - a.cpu || b.mem - a.mem).slice(0, 15);
    const byMem = [...groups].sort((a, b) => b.mem - a.mem).slice(0, 15);
    const procs = [...new Map([...byCpu, ...byMem].map((g) => [g.name, withDesc(g)])).values()];

    if (Date.now() - this.volumesAt > VOLUMES_MS) {
      try {
        this.volumes = await this.source.volumes();
        this.volumesAt = Date.now();
      } catch {
      }
    }

    const gpu = this.gpu?.read() || null;
    if (!gpu && Date.now() - (this.vramAt || 0) > 5000) {
      try {
        this.vramUsed = (await this.source.gpuMemory()) / 1024 ** 3;
        this.vramAt = Date.now();
      } catch {
        this.vramUsed = null;
      }
    }

    const stats = this.live.stats || {};
    const rate = (a, b) => Math.max(0, Math.round((a - b) / sec));
    return {
      at: cur.at,
      cpu: {
        usage: stats.cpu ?? null,
        cores: this.live.cores || [],
        perf: cur.raw.cpuPerf ?? null,
        mhz: os.cpus()[0]?.speed || null,
        threads,
        model: (os.cpus()[0]?.model || "").trim(),
      },
      ram: { used: stats.ramUsed ?? null, total: stats.ramTotal ?? null, pct: stats.ram ?? null },
      gpu: gpu || (this.vramUsed !== null ? { name: "", util: null, memUsed: +this.vramUsed.toFixed(2), memTotal: null } : null),
      disk: {
        read: Math.round(cur.raw.diskR || 0),
        write: Math.round(cur.raw.diskW || 0),
        active: cur.raw.diskIdle === null || cur.raw.diskIdle === undefined ? null : Math.max(0, Math.min(100, Math.round(100 - cur.raw.diskIdle))),
        volumes: this.volumes,
      },
      net: { name: cur.net.name, desc: cur.net.desc, speed: cur.net.speed, rx: rate(cur.net.rx, prev.net.rx), tx: rate(cur.net.tx, prev.net.tx) },
      procs,
      procCount: cur.procs.length,
      uptime: Math.round(os.uptime()),
    };
  }

  procPath(name) {
    return this.descs.get(name)?.p || "";
  }

  remember(name, path, desc = "") {
    if (!name || !path || this.descs.size > 2000) return;
    const cur = this.descs.get(name);
    if (!cur?.p) this.descs.set(name, { d: cur?.d || desc, p: path });
  }
}

const RAM_TYPES = { 20: "DDR", 21: "DDR2", 24: "DDR3", 26: "DDR4", 30: "LPDDR4", 34: "DDR5", 35: "LPDDR5" };

let hwCache = null;
let hwAt = 0;
let hwInflight = null;

async function hardwareInfo({ refresh = false } = {}) {
  if (hwCache && !refresh && Date.now() - hwAt < 10 * 60000) return hwCache;
  if (!hwInflight) {
    hwInflight = Promise.resolve(computer.sys.hardware())
      .then((hw) => {
        const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
        for (const k of ["gpus", "ram", "disks", "volumes", "nics", "monitors", "audio"]) hw[k] = arr(hw[k]);
        for (const m of hw.ram) m.typeName = m.typeName || RAM_TYPES[m.type] || "";
        hw.hostname = os.hostname();
        hw.uptime = Math.round(os.uptime());
        hwCache = hw;
        hwAt = Date.now();
        return hw;
      })
      .finally(() => (hwInflight = null));
  }
  return hwInflight;
}

function lanAddresses({ withVirtual = true, nets = os.networkInterfaces() } = {}) {
  const real = [];
  const virtual = [];
  for (const [name, list] of Object.entries(nets)) {
    for (const iface of list || []) {
      if (iface.family !== "IPv4" || iface.internal || iface.address.startsWith("169.254.")) continue;
      (VIRTUAL_NIC.test(name) ? virtual : real).push(iface.address);
    }
  }
  const rank = (a) => (a.startsWith("192.168.") ? 0 : a.startsWith("10.") ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a) ? 2 : 3);
  real.sort((a, b) => rank(a) - rank(b));
  return withVirtual || !real.length ? [...real, ...virtual] : real;
}

module.exports = { SysMonitor, NetRate, hardwareInfo, parseProcLines, groupProcesses, pickNetwork, lanAddresses };
