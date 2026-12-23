"use strict";

const DAY = 864e5;
const MAX_LIST = 62;
const MAX_EVENTS = 20000;
const MAX_LINE = 20000;
const COUNT_DAYS = 40000;
const MAX_TIMES = 100000;
const MAX_ZONES = 100;
const MAX_ZONE_NAME = 100;
const MAX_WORK = 3e6;
const MAX_FOUND = 20000;
const MATCH_WORK = 20;
const MAX_FROM_ONE = 1000;
const MAX_REPEATED = 366 * DAY;
const MAX_LENGTH = 3660 * DAY;
const MAX_KEPT = 50000;
const SLOT = 15 * 60e3;
const DOW = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const LINE = /^([A-Za-z0-9-]+)((?:;[A-Za-z0-9-]+=(?:"[^"]*"|[^":;]*))*):(.*)$/;
const PARAM = /;([A-Za-z0-9-]+)=(?:"([^"]*)"|([^":;]*))/g;
const LINK = /https:\/\/(?:[\w-]+\.)*(?:meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|zoom\.us|zoom\.com|webex\.com|whereby\.com|meet\.jit\.si|discord\.gg|gather\.town)\/[^\s<>"'\\)\]]+/i;
const WINDOWS_ZONES = {
  "Central European Standard Time": "Europe/Warsaw", "Central Europe Standard Time": "Europe/Budapest", "W. Europe Standard Time": "Europe/Berlin", "Romance Standard Time": "Europe/Paris",
  "GMT Standard Time": "Europe/London", "Greenwich Standard Time": "Atlantic/Reykjavik", "E. Europe Standard Time": "Europe/Chisinau", "FLE Standard Time": "Europe/Kyiv", "GTB Standard Time": "Europe/Bucharest",
  "Turkey Standard Time": "Europe/Istanbul", "Russian Standard Time": "Europe/Moscow", "Israel Standard Time": "Asia/Jerusalem", "Arabian Standard Time": "Asia/Dubai", "India Standard Time": "Asia/Kolkata",
  "China Standard Time": "Asia/Shanghai", "Singapore Standard Time": "Asia/Singapore", "Tokyo Standard Time": "Asia/Tokyo", "Korea Standard Time": "Asia/Seoul", "AUS Eastern Standard Time": "Australia/Sydney",
  "New Zealand Standard Time": "Pacific/Auckland", "Eastern Standard Time": "America/New_York", "Central Standard Time": "America/Chicago", "Mountain Standard Time": "America/Denver",
  "US Mountain Standard Time": "America/Phoenix", "Pacific Standard Time": "America/Los_Angeles", "Alaskan Standard Time": "America/Anchorage", "Hawaiian Standard Time": "Pacific/Honolulu",
  "Atlantic Standard Time": "America/Halifax", "E. South America Standard Time": "America/Sao_Paulo", "Argentina Standard Time": "America/Buenos_Aires", "South Africa Standard Time": "Africa/Johannesburg", "Egypt Standard Time": "Africa/Cairo",
};

const formats = new Map();
function keep(map, key, value) {
  if (map.size >= MAX_KEPT) map.clear();
  map.set(key, value);
  return value;
}

function formatOf(zone) {
  if (formats.size > 2 * MAX_ZONES) formats.clear();
  if (!formats.has(zone)) formats.set(zone, new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }));
  return formats.get(zone);
}

const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function zoneName(raw, local = localZone()) {
  if (String(raw || "").length > MAX_ZONE_NAME) return local;
  const name = String(raw || "").replace(/^\/?(?:[^/]+\.[^/]+\/)?(?:Tzfile\/)?/, "");
  const zone = WINDOWS_ZONES[name] || name;
  if (!zone) return local;
  try {
    formatOf(zone);
    return zone;
  } catch {
    return local;
  }
}

const offsets = new Map();
function offsetAt(ms, zone) {
  const key = `${Math.floor(ms / SLOT)}|${zone}`;
  return offsets.get(key) ?? keep(offsets, key, readOffset(ms, zone));
}

function readOffset(ms, zone) {
  const p = Object.fromEntries(formatOf(zone).formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

function toUtc(wall, zone) {
  if (zone === "UTC") return wall;
  const first = wall - offsetAt(wall, zone);
  return wall - offsetAt(first, zone);
}

function readTime(value, params, local, zoneOf = zoneName) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(String(value).trim());
  if (!m) return null;
  const allDay = m[4] === undefined;
  const wall = Date.UTC(m[1], m[2] - 1, m[3], m[4] || 0, m[5] || 0, m[6] || 0);
  const zone = allDay ? local : m[7] ? "UTC" : zoneOf(params.TZID, local);
  return { wall, zone, allDay, at: toUtc(wall, zone) };
}

function readDuration(value) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(value).trim());
  if (!m || m[1] === "-") return 0;
  return ((Number(m[2] || 0) * 7 + Number(m[3] || 0)) * 24 * 3600 + Number(m[4] || 0) * 3600 + Number(m[5] || 0) * 60 + Number(m[6] || 0)) * 1000;
}

const plain = (value) => String(value || "").replace(/\\([nN,;\\])/g, (all, c) => (c === "n" || c === "N" ? "\n" : c));
const oneLine = (value, max) => plain(value).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);

function readRule(value) {
  const parts = Object.fromEntries(String(value).toUpperCase().split(";").map((x) => x.split("=")).filter((x) => x.length === 2));
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(parts.FREQ)) return null;
  const numbers = (v) => String(v || "").split(",").map(Number).filter((n) => Number.isInteger(n) && n).slice(0, MAX_LIST);
  return {
    freq: parts.FREQ,
    interval: Math.max(1, Math.min(1000, Number(parts.INTERVAL) || 1)),
    count: Math.max(0, Number(parts.COUNT) || 0),
    until: parts.UNTIL || "",
    wkst: Math.max(0, DOW.indexOf(parts.WKST || "MO")),
    days: String(parts.BYDAY || "").split(",").map((x) => /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x)).filter(Boolean).map((m) => ({ nth: Number(m[1]) || 0, dow: DOW.indexOf(m[2]) })).slice(0, MAX_LIST),
    monthDays: numbers(parts.BYMONTHDAY),
    months: numbers(parts.BYMONTH),
    pick: numbers(parts.BYSETPOS),
  };
}

const dowOf = (day) => (((day + 4) % 7) + 7) % 7;

const parts = new Map();
const dayParts = (day) => parts.get(day) || keep(parts, day, readDay(day));

function readDay(day) {
  const d = new Date(day * DAY);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  return { y, m, d: d.getUTCDate(), last: new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), dow: d.getUTCDay() };
}

function fitsMonth(rule, first, p) {
  if (rule.monthDays.length && !rule.monthDays.some((n) => (n > 0 ? n : p.last + n + 1) === p.d)) return false;
  if (rule.days.length) {
    const nth = Math.ceil(p.d / 7);
    const back = -Math.ceil((p.last - p.d + 1) / 7);
    if (!rule.days.some((x) => x.dow === p.dow && (!x.nth || x.nth === nth || x.nth === back))) return false;
  }
  return Boolean(rule.monthDays.length || rule.days.length) || p.d === first.d;
}

function picked(rule, first, p, day, work) {
  if (!rule.pick.length) return true;
  const start = day - p.d + 1;
  if (work.month !== start || work.rule !== rule) {
    const all = [];
    for (let i = 0; i < p.last; i++) if (fitsMonth(rule, first, dayParts(start + i))) all.push(start + i);
    work.left -= p.last;
    Object.assign(work, { month: start, rule, days: new Set(rule.pick.map((n) => all.at(n > 0 ? n - 1 : n))) });
  }
  return work.days.has(day);
}

function onDay(rule, startDay, day, work) {
  work.left -= 1;
  if (day === startDay) return true;
  if (day < startDay) return false;
  if (rule.freq === "DAILY" && (day - startDay) % rule.interval) return false;
  if (rule.freq === "WEEKLY") {
    const week = (d) => d - ((dowOf(d) - rule.wkst + 7) % 7);
    if (((week(day) - week(startDay)) / 7) % rule.interval) return false;
    const dow = dowOf(day);
    if (rule.days.length ? !rule.days.some((x) => x.dow === dow) : dow !== dowOf(startDay)) return false;
    return !rule.months.length || rule.months.includes(dayParts(day).m + 1);
  }
  const p = dayParts(day);
  const first = dayParts(startDay);
  if (rule.months.length && !rule.months.includes(p.m + 1)) return false;
  if (rule.freq === "DAILY") {
    return (!rule.days.length || rule.days.some((x) => x.dow === p.dow)) && (!rule.monthDays.length || fitsMonth({ ...rule, days: [] }, first, p));
  }
  if (rule.freq === "MONTHLY") {
    if (((p.y - first.y) * 12 + p.m - first.m) % rule.interval) return false;
  } else {
    if ((p.y - first.y) % rule.interval) return false;
    if (!rule.months.length && p.m !== first.m) return false;
  }
  return fitsMonth(rule, first, p) && picked(rule, first, p, day, work);
}

function parseCalendar(text, { zone = localZone() } = {}) {
  const src = String(text || "");
  if (!/^\uFEFF?\s*BEGIN:VCALENDAR/i.test(src)) return null;
  const events = [];
  let name = "";
  let e = null;
  let inner = 0;
  let times = 0;
  const zones = new Map();
  const zoneOf = (raw) => {
    if (!zones.has(raw)) {
      if (zones.size >= MAX_ZONES) return zone;
      zones.set(raw, zoneName(raw, zone));
    }
    return zones.get(raw);
  };
  const time = (value, params) => (++times > MAX_TIMES ? null : readTime(value, params, zone, zoneOf));
  for (const line of src.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    const m = line.length <= MAX_LINE && LINE.exec(line);
    if (!m) continue;
    const key = m[1].toUpperCase();
    const value = m[3];
    if (key === "BEGIN") {
      if (e) inner += 1;
      else if (value.toUpperCase() === "VEVENT") e = { ex: [], extra: [], texts: [] };
      continue;
    }
    if (key === "END") {
      if (inner) inner -= 1;
      else if (e) {
        if (e.start && events.length < MAX_EVENTS) events.push(finishEvent(e));
        e = null;
      }
      continue;
    }
    if (inner) continue;
    if (!e) {
      if (key === "X-WR-CALNAME") name = oneLine(value, 60);
      continue;
    }
    const params = Object.fromEntries([...m[2].matchAll(PARAM)].map((x) => [x[1].toUpperCase(), x[2] ?? x[3]]));
    const many = () => value.split(",").map((v) => time(v.split("/")[0], params)).filter(Boolean);
    if (key === "UID") e.uid = oneLine(value, 300);
    else if (key === "SUMMARY") e.title = oneLine(value, 200);
    else if (key === "LOCATION") e.where = oneLine(value, 200);
    else if (key === "STATUS") e.off = value.trim().toUpperCase() === "CANCELLED";
    else if (key === "DTSTART") e.start = time(value, params);
    else if (key === "DTEND") e.end = time(value, params);
    else if (key === "DURATION") e.length = readDuration(value);
    else if (key === "RRULE") e.rule = readRule(value);
    else if (key === "EXDATE") e.ex.push(...many());
    else if (key === "RDATE") e.extra.push(...many());
    else if (key === "RECURRENCE-ID") e.instead = time(value, params);
    if (["URL", "LOCATION", "DESCRIPTION", "X-GOOGLE-CONFERENCE", "X-MICROSOFT-SKYPETEAMSMEETINGURL", "X-ALT-DESC"].includes(key)) e.texts.push(value);
  }
  return { name, events };
}

function finishEvent({ texts, end, ...e }) {
  const order = texts.map((t) => LINK.exec(plain(t))?.[0]).filter(Boolean);
  const long = end ? (e.start.allDay ? end.wall - e.start.wall : end.at - e.start.at) : (e.length ?? (e.start.allDay ? DAY : 0));
  return { ...e, uid: e.uid || `${e.start.at}:${e.title}`, title: e.title || "", where: e.where || "", length: Math.max(0, Math.min(long || 0, e.rule ? MAX_REPEATED : MAX_LENGTH)), link: (order[0] || "").slice(0, 1000) };
}

function occurrences(e, from, to, work) {
  const { start, rule } = e;
  const out = [];
  let times;
  let days;
  const skipped = (at) => {
    if (!e.ex.length) return false;
    const wholeDays = (x) => x.allDay && !start.allDay;
    times ||= new Set(e.ex.filter((x) => !wholeDays(x)).map((x) => x.at));
    days ||= new Set(e.ex.filter(wholeDays).map((x) => x.wall / DAY));
    return times.has(at) || (days.size > 0 && days.has(Math.floor((at + offsetAt(at, start.zone)) / DAY)));
  };
  const push = (x) => {
    if (work.found >= MAX_FOUND || out.length >= MAX_FROM_ONE || skipped(x.at)) return;
    work.found += 1;
    out.push(x);
  };
  if (!rule && !e.extra.length && (start.at >= to || start.at + e.length + DAY < from)) return out;
  const add = (wall) => {
    work.left -= MATCH_WORK;
    const at = toUtc(wall, start.zone);
    const end = start.allDay ? toUtc(wall + e.length, start.zone) : at + e.length;
    if (at < to && (end > from || at >= from)) push({ at, end });
  };
  const startDay = Math.floor(start.wall / DAY);
  const clock = start.wall - startDay * DAY;
  if (!rule) add(start.wall);
  else {
    const until = rule.until ? readTime(rule.until, {}, start.zone) : null;
    const over = (day) => until && (until.allDay ? day * DAY > until.wall : toUtc(day * DAY + clock, start.zone) > until.at);
    const last = Math.floor(to / DAY) + 1;
    let day = Math.max(startDay, Math.floor((from - e.length) / DAY) - 1);
    let left = Infinity;
    if (rule.count) {
      left = rule.count;
      const stop = Math.min(day, startDay + COUNT_DAYS);
      for (let d = startDay; d < stop && left > 0 && work.left > 0; d++) if (onDay(rule, startDay, d, work)) left -= 1;
    }
    for (; day <= last && left > 0 && work.left > 0 && work.found < MAX_FOUND && out.length < MAX_FROM_ONE; day++) {
      if (!onDay(rule, startDay, day, work)) continue;
      if (over(day)) break;
      left -= 1;
      add(day * DAY + clock);
    }
  }
  for (const x of e.extra) if (x.at < to && x.at + e.length > from) push({ at: x.at, end: x.at + e.length });
  return out;
}

function expand(events, from, to) {
  const moved = new Map();
  for (const e of events) if (e.instead) moved.set(e.uid, (moved.get(e.uid) || new Set()).add(e.instead.at));
  const out = [];
  const seen = new Set();
  const work = { left: MAX_WORK, found: 0 };
  for (const e of events) {
    if (e.off) continue;
    for (const x of occurrences(e.instead ? { ...e, rule: null, ex: [], extra: [] } : e, from, to, work)) {
      if (!e.instead && moved.get(e.uid)?.has(x.at)) continue;
      const id = `${e.uid}@${x.at}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, title: e.title, where: e.where, link: e.link, start: x.at, end: x.end, allDay: e.start.allDay });
    }
  }
  return out.sort((a, b) => a.start - b.start || b.allDay - a.allDay || a.title.localeCompare(b.title));
}

module.exports = { parseCalendar, expand, zoneName, toUtc };
