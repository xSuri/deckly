"use strict";

function tokText(n) {
  const v = Math.max(0, Number(n) || 0);
  const f = (x, d) => (Math.round(x * 10 ** d) / 10 ** d).toFixed(d).replace(".", ",");
  if (v < 1000) return String(Math.round(v));
  if (v < 1e6) return `${f(v / 1e3, v < 1e4 ? 1 : 0)} tys.`;
  if (v < 1e9) return `${f(v / 1e6, v < 1e7 ? 1 : 0)} mln`;
  return `${f(v / 1e9, 1)} mld`;
}

function resetWhen(ms, now = Date.now()) {
  const d = new Date(ms);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const day = (x) => new Date(x).toDateString();
  if (day(ms) === day(now)) return `dziś ${hm}`;
  if (day(ms) === day(now + 864e5)) return `jutro ${hm}`;
  const wd = d.toLocaleDateString("pl-PL", { weekday: "short" });
  const mon = d.toLocaleDateString("pl-PL", { month: "short" }).replace(/\.$/, "");
  return `${wd} ${d.getDate()} ${mon} ${hm}`;
}

function dayTime(ms, now = Date.now()) {
  const d = new Date(ms);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const day = (x) => new Date(x).toDateString();
  if (day(ms) === day(now)) return `dziś ${hm}`;
  if (day(ms) === day(now + 864e5)) return `jutro ${hm}`;
  if (day(ms) === day(now - 864e5)) return `wczoraj ${hm}`;
  if (Math.abs(ms - now) < 6 * 864e5) return `${d.toLocaleDateString("pl-PL", { weekday: "short" })} ${hm}`;
  return `${d.getDate()} ${d.toLocaleDateString("pl-PL", { month: "short" }).replace(/\.$/, "")} ${hm}`;
}

const hhmmOf = (ms) => {
  const d = new Date(ms);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

function clip(text, max) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const head = s.slice(0, max - 1);
  const sp = head.lastIndexOf(" ");
  return `${(sp >= max / 2 ? head.slice(0, sp) : head).trim()}…`;
}

function sizeText(bytes) {
  const mb = Math.max(0, Number(bytes) || 0) / 1024 ** 2;
  if (mb < 999.5) return `${Math.round(mb)} MB`;
  const gb = mb / 1024;
  if (gb < 99.95) return `${gb.toFixed(1).replace(".", ",")} GB`;
  if (gb < 999.5) return `${Math.round(gb)} GB`;
  return `${(gb / 1024).toFixed(1).replace(".", ",")} TB`;
}

function rateText(b) {
  const kb = Math.max(0, Number(b) || 0) / 1024;
  if (kb < 999.5) return `${Math.round(kb)}K`;
  const mb = kb / 1024;
  if (mb < 999.5) return `${(mb < 99.95 ? mb.toFixed(1) : String(Math.round(mb))).replace(".", ",")}M`;
  return `${(mb / 1024).toFixed(1).replace(".", ",")}G`;
}

function rateLong(b) {
  const kb = Math.max(0, Number(b) || 0) / 1024;
  if (kb < 999.5) return `${Math.round(kb)} kB/s`;
  const mb = kb / 1024;
  if (mb < 999.5) return `${(mb < 99.95 ? mb.toFixed(1) : String(Math.round(mb))).replace(".", ",")} MB/s`;
  return `${(mb / 1024).toFixed(1).replace(".", ",")} GB/s`;
}

function uptimeText(sec) {
  const m = Math.floor(Math.max(0, Number(sec) || 0) / 60);
  const d = Math.floor(m / 1440);
  const hh = Math.floor((m % 1440) / 60);
  if (d) return `${d} ${d === 1 ? "dzień" : "dni"}${hh ? ` ${hh} godz.` : ""}`;
  if (hh) return `${hh} godz.${m % 60 ? ` ${m % 60} min` : ""}`;
  return `${m % 60} min`;
}

function plural(n, one, few, many) {
  if (n === 1) return one;
  const d = n % 10;
  const t = n % 100;
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many;
}

module.exports = {
  clip,
  hhmmOf,
  plural,
  rateLong,
  rateText,
  resetWhen,
  sizeText,
  tokText,
  dayTime,
  uptimeText,
};
