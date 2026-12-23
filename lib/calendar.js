"use strict";

const path = require("path");
const crypto = require("crypto");
const { tr } = require("./i18n");
const { parseCalendar, expand } = require("./ical");
const { readPrivate, writePrivate } = require("./private-file");
const { fetchSecure, readText } = require("./outside");

const MIN = 60e3;
const DAY = 24 * 3600e3;
const TICK_MS = 15e3;
const READ_MS = 10 * MIN;
const PLAN_MS = 30 * MIN;
const TIMEOUT_MS = 20e3;
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_CALENDARS = 5;
const MAX_SHOWN = 60;
const AHEAD = 8 * DAY;
const COLORS = ["cyan", "violet", "green", "orange", "pink"];
const LEADS = [0, 5, 10, 15];

const refuse = (text, status = 400, problem = "") => Object.assign(new Error(text), { status, problem });

function calendarUrl(value) {
  let url;
  try {
    url = new URL(String(value ?? "").trim().replace(/^webcals?:\/\//i, "https://"));
  } catch {
    throw refuse(tr("Wklej cały adres kalendarza w formacie iCal, zaczyna się od https://"));
  }
  if (url.protocol !== "https:" || url.href.length > 2000) throw refuse(tr("Wklej cały adres kalendarza w formacie iCal, zaczyna się od https://"));
  return url.href;
}

class Calendar {
  constructor({ dir = "", prefs = () => ({}), wanted = () => true, broadcast = () => {}, onEvent = () => {}, fetchImpl, now = Date.now } = {}) {
    Object.assign(this, { prefs, wanted, broadcast, onEvent, now });
    this.fetch = fetchImpl || fetchSecure;
    this.file = dir ? path.join(dir, "calendars.json") : "";
    this.list = [];
    this.data = new Map();
    this.told = new Map();
    this.plans = new Map();
    this.pending = null;
    this.sent = "";
    this.load();
  }

  get on() {
    return this.prefs().on === true;
  }

  get lead() {
    const n = Number(this.prefs().lead);
    return LEADS.includes(n) ? n : 5;
  }

  load() {
    const saved = this.file ? readPrivate(this.file) : null;
    for (const c of Array.isArray(saved?.calendars) ? saved.calendars : []) {
      try {
        if (/^c[a-f0-9]{8}$/.test(c?.id) && this.list.length < MAX_CALENDARS) this.list.push({ id: c.id, url: calendarUrl(c.url), name: String(c.name || "").slice(0, 60), color: COLORS.includes(c.color) ? c.color : COLORS[0] });
      } catch {
        continue;
      }
    }
  }

  save() {
    if (this.file) writePrivate(this.file, { v: 1, calendars: this.list });
  }

  start() {
    this.timer = setInterval(() => this.tick().catch(() => {}), TICK_MS);
    this.timer.unref?.();
    this.tick().catch(() => {});
  }

  stop() {
    clearInterval(this.timer);
  }

  async download(cal, known = {}) {
    let res;
    let text;
    try {
      res = await this.fetch(cal.url, { headers: { accept: "text/calendar,*/*;q=0.5", "accept-encoding": "identity", "user-agent": "Deckly", ...(known.etag && { "if-none-match": known.etag }) }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 304) return { ...known, at: this.now(), problem: "" };
      if ([401, 403, 404, 410].includes(res.status)) throw refuse(tr("Ten adres kalendarza nie działa. Skopiuj go jeszcze raz"), 400, "gone");
      if (!res.ok) throw refuse(tr`Kalendarz odpowiedział błędem ${res.status}. Spróbuj za chwilę`, 502, "offline");
      text = await readText(res, MAX_BYTES);
    } catch (err) {
      if (err.problem) throw err;
      if (err.code === "ETOOBIG") throw refuse(tr("Ten kalendarz jest za duży"), 413, "bad");
      throw refuse(tr("Nie udało się pobrać kalendarza. Sprawdź internet na komputerze"), 502, "offline");
    }
    const etag = res.headers.get("etag") || "";
    const print = crypto.createHash("sha256").update(text).digest("hex");
    if (known.at && known.print === print) return { ...known, etag, at: this.now(), problem: "" };
    const parsed = parseCalendar(text);
    if (!parsed) throw refuse(tr("Pod tym adresem nie ma kalendarza iCal. Skopiuj adres, który kończy się na .ics"), 400, "bad");
    return { ...parsed, etag, print, at: this.now(), problem: "" };
  }

  async add({ url, name }) {
    if (this.list.length >= MAX_CALENDARS) throw refuse(tr`Możesz mieć najwyżej ${MAX_CALENDARS} kalendarzy`, 409);
    const href = calendarUrl(url);
    if (this.list.some((c) => c.url === href)) throw refuse(tr("Ten kalendarz jest już dodany"), 409);
    const got = await this.download({ url: href });
    if (this.list.length >= MAX_CALENDARS || this.list.some((c) => c.url === href)) throw refuse(tr("Ten kalendarz jest już dodany"), 409);
    const color = COLORS.find((c) => !this.list.some((x) => x.color === c)) || COLORS[0];
    const cal = { id: `c${crypto.randomBytes(4).toString("hex")}`, url: href, name: String(name || "").trim().slice(0, 60) || got.name || tr("Kalendarz"), color };
    this.list.push(cal);
    try {
      this.save();
    } catch {
      this.list.pop();
      throw refuse(tr("Nie udało się zapisać na dysku"), 500);
    }
    this.data.set(cal.id, got);
    this.send();
  }

  remove(id) {
    const left = this.list.filter((c) => c.id !== id);
    if (left.length === this.list.length) throw refuse(tr("Nie ma takiego kalendarza"), 404);
    this.list = left;
    this.data.delete(id);
    this.plans.delete(id);
    this.save();
    this.send();
  }

  toggled() {
    if (!this.on) {
      this.data.clear();
      this.plans.clear();
      this.told.clear();
    }
    this.send();
    return this.on ? this.read() : Promise.resolve();
  }

  read({ force = false } = {}) {
    if (this.pending) return this.pending;
    const due = this.list.filter((c) => force || this.now() - (this.data.get(c.id)?.tried || 0) >= READ_MS);
    if (!due.length) return Promise.resolve();
    this.pending = Promise.all(
      due.map(async (c) => {
        const known = this.data.get(c.id);
        const tried = this.now();
        try {
          const got = await this.download(c, known);
          if (this.on && this.list.includes(c)) this.data.set(c.id, { ...got, tried });
        } catch (err) {
          if (this.on && this.list.includes(c)) this.data.set(c.id, { events: [], at: 0, ...known, tried, problem: err.problem || "offline" });
        }
      })
    ).finally(() => {
      this.pending = null;
      this.send();
    });
    return this.pending;
  }

  async tick() {
    if (!this.on) return;
    if (this.wanted() || this.lead) await this.read();
    this.remind();
    this.send();
  }

  planned(c, now) {
    const { events } = this.data.get(c.id) || {};
    if (!events) return [];
    const was = this.plans.get(c.id);
    if (was?.events === events && now >= was.at && now - was.at < PLAN_MS) return was.list;
    let list = [];
    let bad = false;
    try {
      list = expand(events, now, now + AHEAD + PLAN_MS);
    } catch {
      bad = true;
    }
    this.plans.set(c.id, { events, at: now, list, bad });
    return list;
  }

  upcoming() {
    const now = this.now();
    const all = this.list.flatMap((c) =>
      this.planned(c, now)
        .filter((e) => e.start < now + AHEAD && (e.end > now || e.start >= now))
        .map((e) => ({ ...e, id: `${c.id}:${e.id}`, calendar: c.id, color: c.color }))
    );
    const seen = new Set();
    return all
      .sort((a, b) => a.start - b.start || b.allDay - a.allDay)
      .filter((e) => {
        const key = `${e.title}|${e.start}|${e.end}`;
        return !seen.has(key) && seen.add(key);
      })
      .slice(0, MAX_SHOWN);
  }

  remind() {
    const now = this.now();
    for (const [id, start] of this.told) if (start < now - DAY) this.told.delete(id);
    if (!this.lead) return;
    for (const e of this.upcoming()) {
      if (e.allDay || e.start <= now || e.start - now > this.lead * MIN || this.told.has(e.id)) continue;
      this.told.set(e.id, e.start);
      this.onEvent({ minutes: Math.max(1, Math.round((e.start - now) / MIN)), event: e });
    }
  }

  snapshot() {
    const on = this.on;
    const soon = on ? this.upcoming() : [];
    const calendars = this.list.map((c) => {
      const d = this.data.get(c.id);
      const problem = d?.problem || (this.plans.get(c.id)?.bad ? "bad" : "");
      return { id: c.id, name: c.name, color: c.color, host: new URL(c.url).hostname, ready: Boolean(d?.at), problem: on ? problem : "" };
    });
    const events = soon.map(({ id, calendar, color, title, where, link, start, end, allDay }) => ({ id: crypto.createHash("sha256").update(id).digest("hex").slice(0, 12), calendar, color, title: title || tr("Bez tytułu"), where: /^https?:\/\//.test(where) ? "" : where, link, start, end, allDay }));
    return { on, lead: this.lead, max: MAX_CALENDARS, calendars, events };
  }

  send() {
    const snap = this.snapshot();
    const sign = JSON.stringify(snap);
    if (sign === this.sent) return;
    this.sent = sign;
    this.broadcast({ type: "calendar", ...snap });
  }
}

module.exports = { Calendar, calendarUrl, LEADS };
