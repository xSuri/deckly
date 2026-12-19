"use strict";

const path = require("path");
const { anyAddress } = require("./posix");

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const NETWORK_FS = new Set(["smbfs", "nfs", "afpfs", "webdav", "ftp"]);

function parseVolume(text) {
  const level = /output volume:(\d+)/.exec(text);
  const input = /input volume:(\d+)/.exec(text);
  return { level: level ? Number(level[1]) : null, muted: /output muted:true/.test(text), input: input ? Number(input[1]) : null };
}

function cpuSeconds(text) {
  const [rest, days] = String(text).split("-").reverse();
  const parts = rest.split(":").map(num);
  return parts.reduce((a, v) => a * 60 + v, 0) + num(days) * 86400;
}

function parsePs(text) {
  const out = [];
  for (const line of String(text).split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(.+)$/.exec(line);
    if (!m) continue;
    const file = m[6].trim();
    out.push({ pid: num(m[1]), ppid: num(m[2]), uid: num(m[3]), cpu: cpuSeconds(m[4]), mem: num(m[5]) * 1024, name: path.posix.basename(file).replace(/^-/, ""), file });
  }
  return out;
}

function parseNetstatLinks(text) {
  const out = new Map();
  for (const line of String(text).split("\n")) {
    const p = line.trim().split(/\s+/);
    if (!/^<Link#\d+>$/.test(p[2] || "") || /^lo\d/.test(p[0])) continue;
    const n = p.length >= 11 ? p.slice(4) : p.slice(3);
    if (n.length < 6) continue;
    const name = p[0].replace(/\*$/, "");
    out.set(name, { n: name, d: "", rx: num(n[2]), tx: num(n[5]), sp: 0 });
  }
  return [...out.values()];
}

function parseVmStat(text, total) {
  const page = num(/page size of (\d+) bytes/.exec(text)?.[1]) || 16384;
  const get = (label) => num(new RegExp(`^"?${label}"?:\\s+(\\d+)\\.?`, "m").exec(text)?.[1]);
  const used = (get("Anonymous pages") - get("Pages purgeable") + get("Pages wired down") + get("Pages occupied by compressor")) * page;
  return used > 0 && used < total ? total - used : null;
}

function parseBlockStats(text) {
  const sum = (re) => [...String(text).matchAll(re)].reduce((a, m) => a + num(m[1]), 0);
  return { read: sum(/"Bytes \(Read\)"=(\d+)/g), write: sum(/"Bytes \(Write\)"=(\d+)/g) };
}

function parseMountList(text) {
  const out = [];
  for (const line of String(text).split("\n")) {
    const m = /^(.+?) on (\/.*) \((\w+)/.exec(line);
    if (!m || !(m[2] === "/" || m[2].startsWith("/Volumes/")) || /nobrowse/.test(line)) continue;
    out.push({ dir: m[2], fs: m[3], type: NETWORK_FS.has(m[3]) ? 4 : m[2] === "/" ? 3 : 2 });
  }
  return out;
}

function parseLsof(text) {
  const sockets = [];
  const names = new Map();
  let pid = 0;
  for (const line of String(text).split("\n")) {
    const v = line.slice(1);
    if (line[0] === "p") pid = num(v);
    else if (line[0] === "c") names.set(pid, /^python/i.test(v) ? "python" : v.toLowerCase());
    else if (line[0] === "n") {
      const at = v.lastIndexOf(":");
      const port = num(v.slice(at + 1));
      if (at >= 0 && port) sockets.push({ addr: anyAddress(v.slice(0, at)), port, pid });
    }
  }
  return { sockets, names };
}

function parsePsDetails(text) {
  return String(text)
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(.+)$/.exec(line))
    .filter(Boolean)
    .map((m) => ({ pid: num(m[1]), started: Date.parse(m[2]) || 0, cmd: m[3].trim() }));
}

const idleOf = (text) => {
  const m = /"HIDIdleTime"\s*=\s*(\d+)/.exec(text);
  return m ? Math.round(num(m[1]) / 1e6) : -1;
};

function parseGpuStats(text) {
  const util = [...String(text).matchAll(/"Device Utilization %"=(\d+)/g)].map((m) => num(m[1]));
  const mem = /"In use system memory"=(\d+)/.exec(text);
  return util.length ? { util: Math.max(...util), memUsed: mem ? +(num(mem[1]) / 1024 ** 3).toFixed(2) : null } : null;
}

const sizeOf = (text) => {
  const m = /([\d.,]+)\s*(TB|GB|MB)/i.exec(String(text || ""));
  return m ? Number(m[1].replace(",", ".")) * { TB: 1024 ** 4, GB: 1024 ** 3, MB: 1024 ** 2 }[m[2].toUpperCase()] : 0;
};

function parseProfiler(text, { name = "macOS", version = "" } = {}) {
  const d = JSON.parse(text);
  const hw = d.SPHardwareDataType?.[0] || {};
  const cores = /proc (\d+)(?::(\d+):(\d+))?/.exec(hw.number_processors || "");
  const gpus = d.SPDisplaysDataType || [];
  const volumes = (d.SPStorageDataType || []).map((v) => v.physical_drive).filter(Boolean);
  const disks = [...new Map(volumes.map((v) => [v.device_name, v])).values()];
  const sound = (d.SPAudioDataType || []).flatMap((a) => a._items || []);
  return {
    os: { name: `${name} ${version}`.trim(), version: "", build: "", arch: "" },
    computer: { maker: "Apple", model: hw.machine_name || hw.machine_model || "" },
    cpu: { name: hw.chip_type || hw.cpu_type || "", cores: cores ? Number(cores[1]) : num(hw.number_processors), threads: 0, mhz: 0, socket: "" },
    board: { maker: "Apple", model: hw.machine_model || "", bios: hw.boot_rom_version || "", biosDate: "" },
    gpus: gpus.map((g) => ({ name: g.sppci_model || g._name || "", vram: sizeOf(g.spdisplays_vram || g.spdisplays_vram_shared) })),
    ram: [],
    ramTotal: sizeOf(hw.physical_memory),
    ramSlots: 0,
    disks: disks.map((v) => ({ name: v.device_name || "", size: 0, media: /ssd/i.test(v.medium_type || "") ? "SSD" : "", bus: String(v.protocol || "").slice(0, 30), health: /verified/i.test(v.smart_status || "") ? "Healthy" : "" })),
    monitors: gpus.flatMap((g) => g.spdisplays_ndrvs || []).map((m) => ({ maker: "", name: m._name || "" })),
    audio: sound.filter((a) => a.coreaudio_device_output).map((a) => a._name),
  };
}

module.exports = { parseVolume, cpuSeconds, parsePs, parseNetstatLinks, parseVmStat, parseBlockStats, parseMountList, parseLsof, parsePsDetails, idleOf, parseGpuStats, parseProfiler, sizeOf };
