"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { readText, readLine, listDir } = require("./exec");

const REAL_DISK = /^(sd[a-z]+|nvme\d+n\d+|vd[a-z]+|xvd[a-z]+|hd[a-z]+|mmcblk\d+)$/;
const REAL_FS = new Set(["ext2", "ext3", "ext4", "btrfs", "xfs", "zfs", "f2fs", "bcachefs", "jfs", "reiserfs", "vfat", "exfat", "ntfs", "ntfs3", "fuseblk", "hfsplus", "apfs"]);
const NET_FS = new Set(["nfs", "nfs4", "cifs", "smb3", "fuse.sshfs", "fuse.rclone", "davfs", "fuse.davfs2"]);
const SYSTEM_MOUNT = /^\/(boot|efi|snap|var\/(lib\/(docker|containers|snapd)|snap)|run\/(?!media\/)|proc|sys|dev|mnt\/wslg?)(\/|$)/;
const CPU_SENSORS = [["coretemp", /^Package id 0$/i], ["k10temp", /^(Tctl|Tdie)$/i], ["zenpower", /^(Tctl|Tdie)$/i], ["cpu_thermal", null], ["cpu-thermal", null], ["soc_thermal", null], ["fam15h_power", null]];

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function parseStat(text) {
  const open = text.indexOf("(");
  const close = text.lastIndexOf(")");
  if (open < 0 || close < open) return null;
  const rest = text.slice(close + 2).split(" ");
  return { pid: num(text.slice(0, open)), comm: text.slice(open + 1, close), ppid: num(rest[1]), ticks: num(rest[11]) + num(rest[12]), start: num(rest[19]), pages: num(rest[21]) };
}

function parseNetDev(text, speedOf = () => 0) {
  const out = [];
  for (const line of String(text).split("\n").slice(2)) {
    const m = /^\s*([^:\s]+):\s*(.+)$/.exec(line);
    if (!m || m[1] === "lo") continue;
    const p = m[2].trim().split(/\s+/);
    out.push({ n: m[1], d: "", rx: num(p[0]), tx: num(p[8]), sp: speedOf(m[1]) });
  }
  return out;
}

function parseDiskStats(text) {
  let read = 0;
  let write = 0;
  const busy = {};
  for (const line of String(text).split("\n")) {
    const p = line.trim().split(/\s+/);
    if (p.length < 13 || !REAL_DISK.test(p[2])) continue;
    read += num(p[5]) * 512;
    write += num(p[9]) * 512;
    busy[p[2]] = num(p[12]);
  }
  return { read, write, busy };
}

function parseMounts(text) {
  const seen = new Set();
  const out = [];
  for (const line of String(text).split("\n")) {
    const [dev, rawDir, fsType, opts = ""] = line.split(" ");
    if (!rawDir || !(REAL_FS.has(fsType) || NET_FS.has(fsType))) continue;
    const dir = rawDir.replace(/\\([0-7]{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
    if (SYSTEM_MOUNT.test(dir) || seen.has(dev) || /(^|,)ro(,|$)/.test(opts)) continue;
    seen.add(dev);
    out.push({ dev, dir, fs: fsType, type: NET_FS.has(fsType) ? 4 : /^\/(media|run\/media)\//.test(dir) ? 2 : 3 });
  }
  return out;
}

class ProcFs {
  constructor({ root = "", uid = process.getuid?.() ?? -1, now = Date.now } = {}) {
    this.root = root;
    this.uid = uid;
    this.now = now;
    this.tick = 100;
    this.page = 4096;
    this.names = new Map();
    this.disk = null;
    this.cpuTempFile = undefined;
  }

  at(p) {
    return `${this.root}${p}`;
  }

  name(pid, comm, start) {
    const key = `${pid}:${start}`;
    const hit = this.names.get(key);
    if (hit) return hit;
    let name = comm;
    if (comm.length >= 15) {
      const exe = path.posix.basename(readText(this.at(`/proc/${pid}/cmdline`)).split("\0")[0] || "");
      if (exe.startsWith(comm)) name = exe;
    }
    if (this.names.size > 4000) this.names.clear();
    this.names.set(key, name);
    return name;
  }

  processes() {
    const out = [];
    for (const d of listDir(this.at("/proc"))) {
      if (!/^\d+$/.test(d)) continue;
      const st = parseStat(readText(this.at(`/proc/${d}/stat`)));
      if (!st || st.pid === 2 || st.ppid === 2) continue;
      out.push({ pid: st.pid, ppid: st.ppid, name: this.name(st.pid, st.comm, st.start), cpu: st.ticks / this.tick, mem: st.pages * this.page, start: st.start });
    }
    return out;
  }

  mine(pid) {
    try {
      return fs.statSync(this.at(`/proc/${pid}`)).uid === this.uid;
    } catch {
      return false;
    }
  }

  bootAt() {
    return num(/^btime (\d+)/m.exec(readText(this.at("/proc/stat")))?.[1]) * 1000;
  }

  command(pid) {
    return readText(this.at(`/proc/${Number(pid)}/cmdline`)).split("\0").filter(Boolean);
  }

  parents(pid, max = 12) {
    const out = [];
    let cur = Number(pid);
    while (cur > 1 && out.length < max) {
      out.push(cur);
      cur = parseStat(readText(this.at(`/proc/${cur}/stat`)))?.ppid || 0;
    }
    return out;
  }

  net() {
    return parseNetDev(readText(this.at("/proc/net/dev")), (n) => Math.max(0, num(readLine(this.at(`/sys/class/net/${n}/speed`)))) * 1e6).filter((n) => readLine(this.at(`/sys/class/net/${n.n}/operstate`)) !== "down");
  }

  stats() {
    const at = this.now();
    const cur = { at, ...parseDiskStats(readText(this.at("/proc/diskstats"))) };
    const prev = this.disk;
    this.disk = cur;
    const sec = prev ? (at - prev.at) / 1000 : 0;
    const live = sec > 0.1 && sec < 60;
    const busy = live ? Math.max(0, ...Object.entries(cur.busy).map(([d, v]) => v - (prev.busy[d] ?? v))) : 0;
    return {
      procs: this.processes(),
      net: this.net(),
      diskR: live ? Math.max(0, (cur.read - prev.read) / sec) : 0,
      diskW: live ? Math.max(0, (cur.write - prev.write) / sec) : 0,
      diskIdle: live && Object.keys(cur.busy).length ? Math.max(0, 100 - busy / (sec * 10)) : null,
      cpuPerf: this.clock(),
    };
  }

  clock() {
    const dir = "/sys/devices/system/cpu/cpu0/cpufreq";
    const cur = num(readLine(this.at(`${dir}/scaling_cur_freq`))) / 1000 || num(/^cpu MHz\s*:\s*([\d.]+)/m.exec(readText(this.at("/proc/cpuinfo")))?.[1]);
    const base = os.cpus()[0]?.speed || 0;
    return cur && base ? (100 * cur) / base : null;
  }

  async volumes() {
    const out = [];
    for (const m of parseMounts(readText(this.at("/proc/self/mounts")))) {
      try {
        const s = await fs.promises.statfs(m.dir);
        const size = Number(s.blocks) * Number(s.bsize);
        if (size > 0) out.push({ id: m.dir, label: m.dir === "/" ? "" : path.posix.basename(m.dir), fs: m.fs, size, free: Number(s.bavail) * Number(s.bsize), type: m.type });
      } catch {
      }
    }
    return out;
  }

  findCpuTemp() {
    const dirs = listDir(this.at("/sys/class/hwmon")).map((d) => this.at(`/sys/class/hwmon/${d}`));
    for (const [driver, label] of CPU_SENSORS) {
      const dir = dirs.find((d) => readLine(`${d}/name`) === driver);
      if (!dir) continue;
      const inputs = listDir(dir).filter((f) => /^temp\d+_input$/.test(f)).sort();
      const named = label && inputs.find((f) => label.test(readLine(`${dir}/${f.replace("_input", "_label")}`)));
      if (named || inputs[0]) return `${dir}/${named || inputs[0]}`;
    }
    for (const d of listDir(this.at("/sys/class/thermal")).filter((x) => x.startsWith("thermal_zone"))) {
      const dir = this.at(`/sys/class/thermal/${d}`);
      if (/x86_pkg_temp|cpu|soc/i.test(readLine(`${dir}/type`))) return `${dir}/temp`;
    }
    return "";
  }

  cpuTemp() {
    this.cpuTempFile ??= this.findCpuTemp();
    const v = this.cpuTempFile ? num(readLine(this.cpuTempFile)) / 1000 : 0;
    return v > 0 && v < 130 ? Math.round(v * 10) / 10 : "none";
  }
}

module.exports = { ProcFs, parseStat, parseNetDev, parseDiskStats, parseMounts };
