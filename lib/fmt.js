"use strict";

const { tr, comma, locale, plural } = require("./i18n");

function tokText(n) {
  const v = Math.max(0, Number(n) || 0);
  const f = (x, d) => (Math.round(x * 10 ** d) / 10 ** d).toFixed(d).replace(".", comma());
  if (v < 1000) return String(Math.round(v));
  if (v < 1e6) return tr`${f(v / 1e3, v < 1e4 ? 1 : 0)} tys.`;
  if (v < 1e9) return tr`${f(v / 1e6, v < 1e7 ? 1 : 0)} mln`;
  return tr`${f(v / 1e9, 1)} mld`;
}

function resetWhen(ms, now = Date.now()) {
  const d = new Date(ms);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const day = (x) => new Date(x).toDateString();
  if (day(ms) === day(now)) return tr`dziś ${hm}`;
  if (day(ms) === day(now + 864e5)) return tr`jutro ${hm}`;
  const wd = d.toLocaleDateString(locale(), { weekday: "short" });
  const mon = d.toLocaleDateString(locale(), { month: "short" }).replace(/\.$/, "");
  return `${wd} ${d.getDate()} ${mon} ${hm}`;
}

function dayTime(ms, now = Date.now()) {
  const d = new Date(ms);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const day = (x) => new Date(x).toDateString();
  if (day(ms) === day(now)) return tr`dziś ${hm}`;
  const near = day(ms) === day(now + 864e5) ? tr`jutro ${hm}` : day(ms) === day(now - 864e5) ? tr`wczoraj ${hm}` : "";
  if (near && near.length <= 13) return near;
  if (Math.abs(ms - now) < 6 * 864e5) return `${d.toLocaleDateString(locale(), { weekday: "short" })} ${hm}`;
  return `${d.getDate()} ${d.toLocaleDateString(locale(), { month: "short" }).replace(/\.$/, "")} ${hm}`;
}

const hhmmOf = (ms) => {
  const d = new Date(ms);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

function duration(ms) {
  const s = Math.max(0, Number(ms) || 0) / 1000;
  if (s < 10) return `${s.toFixed(1).replace(".", comma())} s`;
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.floor(Math.round(s) / 60);
  if (m < 60) return tr`${m} min ${Math.round(s) % 60} s`;
  return tr`${Math.floor(m / 60)} h ${m % 60} min`;
}

function minutes(n) {
  return n < 60 ? tr`${n} min` : tr`${Math.floor(n / 60)} h ${n % 60} min`;
}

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
  if (gb < 99.95) return `${gb.toFixed(1).replace(".", comma())} GB`;
  if (gb < 999.5) return `${Math.round(gb)} GB`;
  return `${(gb / 1024).toFixed(1).replace(".", comma())} TB`;
}

function rateText(b) {
  const kb = Math.max(0, Number(b) || 0) / 1024;
  if (kb < 999.5) return `${Math.round(kb)}K`;
  const mb = kb / 1024;
  if (mb < 999.5) return `${(mb < 99.95 ? mb.toFixed(1) : String(Math.round(mb))).replace(".", comma())}M`;
  return `${(mb / 1024).toFixed(1).replace(".", comma())}G`;
}

function rateLong(b) {
  const kb = Math.max(0, Number(b) || 0) / 1024;
  if (kb < 999.5) return `${Math.round(kb)} kB/s`;
  const mb = kb / 1024;
  if (mb < 999.5) return `${(mb < 99.95 ? mb.toFixed(1) : String(Math.round(mb))).replace(".", comma())} MB/s`;
  return `${(mb / 1024).toFixed(1).replace(".", comma())} GB/s`;
}

function uptimeText(sec) {
  const m = Math.floor(Math.max(0, Number(sec) || 0) / 60);
  const d = Math.floor(m / 1440);
  const hh = Math.floor((m % 1440) / 60);
  if (d) return [`${d} ${plural(d, "dzień", "dni", "dni")}`, hh && tr`${hh} godz.`].filter(Boolean).join(" ");
  if (hh) return m % 60 ? tr`${hh} godz. ${m % 60} min` : tr`${hh} godz.`;
  return tr`${m % 60} min`;
}

const HOUR = 3600e3;
const hoursOf = (span, long) => Math.round((Number(span) || (long ? 168 : 5) * HOUR) / HOUR);

function limitShort(span, long) {
  const h = hoursOf(span, long);
  if (h === 5) return tr("5H");
  if (h === 168) return tr("TYDZ");
  if (h >= 480) return tr("MIES");
  return h >= 48 ? `${Math.round(h / 24)}D` : `${h}H`;
}

function limitTitle(span, long) {
  const h = hoursOf(span, long);
  if (h === 5) return tr("5 GODZIN");
  if (h === 168) return tr("TYDZIEŃ");
  if (h < 48) return tr`${h} godz.`.toUpperCase();
  const d = Math.round(h / 24);
  return `${d} ${plural(d, "dzień", "dni", "dni")}`.toUpperCase();
}

function limitName(span, long) {
  const h = hoursOf(span, long);
  if (h === 5) return tr("Limit 5 godzin");
  if (h === 168) return tr("Limit tygodnia");
  return h >= 480 ? tr("Limit miesiąca") : tr("Limit");
}

module.exports = {
  duration,
  clip,
  hhmmOf,
  limitName,
  limitShort,
  limitTitle,
  minutes,
  plural,
  rateLong,
  rateText,
  resetWhen,
  sizeText,
  tokText,
  dayTime,
  uptimeText,
};
