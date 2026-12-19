"use strict";

const { readLine, readText, listDir } = require("./exec");

const num = (file, div = 1) => {
  const raw = readLine(file);
  const n = raw === "" ? NaN : Number(raw);
  return Number.isFinite(n) ? n / div : null;
};

function findCard(root = "") {
  for (const c of listDir(`${root}/sys/class/drm`).filter((x) => /^card\d+$/.test(x)).sort()) {
    const dir = `${root}/sys/class/drm/${c}/device`;
    if (num(`${dir}/gpu_busy_percent`) !== null) return dir;
  }
  return "";
}

const currentClock = (text) => Number(/(\d+)\s*Mhz\s*\*/i.exec(text)?.[1]) || null;
const topClock = (text) => Math.max(0, ...[...String(text).matchAll(/(\d+)\s*Mhz/gi)].map((m) => Number(m[1]))) || null;

class AmdGpu {
  constructor({ root = "", name = "AMD Radeon", dir = findCard(root), now = Date.now } = {}) {
    this.dir = dir;
    this.name = name;
    this.now = now;
    this.hwmon = dir ? listDir(`${dir}/hwmon`).map((d) => `${dir}/hwmon/${d}`)[0] || "" : "";
  }

  get available() {
    return Boolean(this.dir);
  }

  start() {}

  stop() {}

  setInterval() {}

  read() {
    if (!this.dir) return null;
    const d = this.dir;
    const h = this.hwmon;
    const gib = (file) => {
      const v = num(file);
      return v === null ? null : +(v / 1024 ** 3).toFixed(2);
    };
    const round = (v) => (v === null ? null : Math.round(v));
    const pwm = num(`${h}/pwm1`);
    return {
      name: readLine(`${d}/product_name`) || this.name,
      util: num(`${d}/gpu_busy_percent`),
      memUtil: num(`${d}/mem_busy_percent`),
      memUsed: gib(`${d}/mem_info_vram_used`),
      memTotal: gib(`${d}/mem_info_vram_total`),
      temp: round(num(`${h}/temp1_input`, 1000)),
      power: round(num(`${h}/power1_average`, 1e6) ?? num(`${h}/power1_input`, 1e6)),
      powerLimit: round(num(`${h}/power1_cap`, 1e6)),
      fan: pwm === null ? null : Math.round((pwm / 255) * 100),
      clock: currentClock(readText(`${d}/pp_dpm_sclk`)),
      memClock: currentClock(readText(`${d}/pp_dpm_mclk`)),
      clockMax: topClock(readText(`${d}/pp_dpm_sclk`)),
    };
  }
}

module.exports = { AmdGpu, findCard };
