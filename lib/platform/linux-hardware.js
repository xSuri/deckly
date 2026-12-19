"use strict";

const fs = require("fs");
const os = require("os");
const { readText, readLine, listDir } = require("./exec");
const { parseIni } = require("./xdg");

const CHASSIS = "/sys/class/dmi/id";
const DRIVER_NAMES = { wl: "Wi-Fi", ww: "LTE", en: "Ethernet", et: "Ethernet" };

const sane = (v) => (/^(to be filled|default string|system (product name|manufacturer|version)|not specified|none|n\/a|o\.e\.m\.?)/i.test(v) ? "" : v);
const dmi = (name) => sane(readLine(`${CHASSIS}/${name}`));

function isoDate(v) {
  const m = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(v);
  return m ? `${m[3]}-${m[1]}-${m[2]}` : "";
}

function parseCpuInfo(text) {
  const blocks = String(text).split(/\n\s*\n/).filter((b) => /^processor/m.test(b));
  const field = (b, k) => new RegExp(`^${k}\\s*:\\s*(.*)$`, "m").exec(b)?.[1]?.trim() || "";
  const cores = new Set(blocks.map((b) => `${field(b, "physical id")}:${field(b, "core id")}`));
  const first = blocks[0] || "";
  return { name: field(first, "model name") || field(text, "Model") || field(text, "Hardware"), maker: field(first, "vendor_id"), cores: field(first, "core id") ? cores.size : blocks.length, threads: blocks.length };
}

function cacheSizes() {
  const out = {};
  for (const d of listDir("/sys/devices/system/cpu/cpu0/cache")) {
    const dir = `/sys/devices/system/cpu/cpu0/cache/${d}`;
    const m = /^(\d+)([KM])$/.exec(readLine(`${dir}/size`));
    if (m && readLine(`${dir}/type`) !== "Instruction") out[`l${readLine(`${dir}/level`)}`] = Number(m[1]) * (m[2] === "M" ? 1024 : 1);
  }
  return out;
}

function parseEdid(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 128 || buf.readUInt32BE(0) !== 0x00ffffff) return null;
  const code = buf.readUInt16BE(8);
  const letter = (n) => String.fromCharCode(64 + (n & 31));
  let name = "";
  for (let at = 54; at <= 108; at += 18) {
    if (buf.readUInt16BE(at) === 0 && buf[at + 3] === 0xfc) name = buf.toString("latin1", at + 5, at + 18).replace(/\n[\s\S]*$/, "").trim();
  }
  return { maker: letter(code >> 10) + letter(code >> 5) + letter(code), name };
}

function monitors() {
  return listDir("/sys/class/drm").map((d) => {
    try {
      return parseEdid(fs.readFileSync(`/sys/class/drm/${d}/edid`));
    } catch {
      return null;
    }
  }).filter(Boolean);
}

function parseLspci(text) {
  return String(text).split("\n").map((line) => /^\S+\s+"([^"]*)"\s+"([^"]*)"\s+"([^"]*)"/.exec(line)).filter((m) => m && /VGA|3D|Display/i.test(m[1])).map((m) => {
    const model = /\[([^\]]+)\]/.exec(m[3])?.[1] || m[3];
    const maker = /NVIDIA/i.test(m[2]) ? "NVIDIA" : /AMD|ATI/i.test(m[2]) ? "AMD" : /Intel/i.test(m[2]) ? "Intel" : m[2];
    return { name: model.startsWith(maker) ? model : `${maker} ${model}` };
  });
}

function parseLsblk(text) {
  const bus = { nvme: "NVMe", sata: "SATA", usb: "USB", mmc: "SD" };
  return (JSON.parse(text).blockdevices || [])
    .filter((d) => d.type === "disk" && !/^(loop|ram|zram)/.test(d.name) && Number(d.size) > 0)
    .map((d) => ({ name: String(d.model || d.name).trim(), size: Number(d.size), media: d.rota === true || d.rota === "1" ? "HDD" : "SSD", bus: bus[d.tran] || "", health: "" }));
}

function battery() {
  const dir = listDir("/sys/class/power_supply").find((d) => /^BAT/.test(d));
  if (!dir) return null;
  const charge = Number(readLine(`/sys/class/power_supply/${dir}/capacity`));
  return { charge: Number.isFinite(charge) ? charge : null, status: "" };
}

function nics() {
  return Object.entries(os.networkInterfaces())
    .filter(([name, list]) => list.some((i) => !i.internal) && fs.existsSync(`/sys/class/net/${name}/device`))
    .map(([name]) => {
      const speed = Number(readLine(`/sys/class/net/${name}/speed`));
      return { name, desc: DRIVER_NAMES[name.slice(0, 2)] || "", speed: speed > 0 ? `${speed >= 1000 ? speed / 1000 : speed} ${speed >= 1000 ? "Gb/s" : "Mb/s"}` : "" };
    });
}

async function hardware({ tool, volumes, sinks, gpuName }) {
  const rel = parseIni(`[r]\n${readText("/etc/os-release")}`).r || {};
  const unquote = (v) => String(v || "").replace(/^"|"$/g, "");
  const cpu = parseCpuInfo(readText("/proc/cpuinfo"));
  const safe = (p, fallback) => Promise.resolve(p).catch(() => fallback);
  const [pci, disks, vols, audio] = await Promise.all([
    safe(tool("lspci")?.(["-mm"]), ""),
    safe(tool("lsblk")?.(["-J", "-b", "-d", "-o", "NAME,MODEL,SIZE,ROTA,TRAN,TYPE"]).then(parseLsblk), []),
    safe(volumes(), []),
    safe(sinks(), []),
  ]);
  const gpus = parseLspci(pci);
  const total = os.totalmem();
  return {
    os: { name: unquote(rel.PRETTY_NAME) || "Linux", version: os.release(), build: "", arch: os.arch(), boot: new Date(Date.now() - os.uptime() * 1000).toISOString() },
    computer: { maker: dmi("sys_vendor"), model: dmi("product_name") },
    cpu: { ...cpu, name: cpu.name || os.cpus()[0]?.model || "", mhz: os.cpus()[0]?.speed || 0, ...cacheSizes(), socket: "" },
    board: { maker: dmi("board_vendor"), model: dmi("board_name"), bios: dmi("bios_version"), biosDate: isoDate(readLine(`${CHASSIS}/bios_date`)) },
    gpus: gpus.length ? gpus : gpuName() ? [{ name: gpuName() }] : [],
    ram: [],
    ramTotal: total,
    ramSlots: 0,
    disks: disks || [],
    volumes: vols,
    nics: nics(),
    monitors: monitors(),
    audio,
    battery: battery(),
  };
}

module.exports = { hardware, parseCpuInfo, parseEdid, parseLspci, parseLsblk, isoDate };
