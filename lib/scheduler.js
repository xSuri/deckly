"use strict";

const { tr } = require("./i18n");
const GRACE_MS = 10 * 60 * 1000;
const TICK_MS = 5000;

const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isoDay = (d) => (d.getDay() === 0 ? 7 : d.getDay());

function parseLocal(at) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(at || ""));
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0, 0);
}

function dueKey(s, now = new Date()) {
  if (!s || !s.enabled || !s.when) return null;
  if (!["once", "daily", "weekly"].includes(s.when.mode)) return null;
  const since = Number.isFinite(s.since) ? s.since : 0;
  const w = s.when;
  let target;
  let key;
  if (w.mode === "once") {
    target = parseLocal(w.at);
    key = `once:${w.at}`;
  } else {
    if (w.mode === "weekly" && !(w.days || []).includes(isoDay(now))) return null;
    const [hh, mm] = String(w.time).split(":").map(Number);
    target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
    key = `${dayKey(now)}T${w.time}`;
  }
  if (!target || Number.isNaN(target.getTime())) return null;
  const diff = now.getTime() - target.getTime();
  if (diff < 0 || diff >= GRACE_MS) return null;
  if (target.getTime() < since) return null;
  if (s.lastKey === key) return null;
  return key;
}

function createScheduler({ getConfig, onUpdate, runSchedule, log = () => {} }) {
  let timer = null;

  function tick() {
    const cfg = getConfig();
    const now = new Date();
    const due = [];
    for (const s of cfg.schedules || []) {
      const key = dueKey(s, now);
      if (!key) continue;
      s.lastKey = key;
      s.lastRun = now.getTime();
      if (s.when.mode === "once") s.enabled = false;
      due.push(s);
    }
    if (!due.length) return;
    try {
      onUpdate();
    } catch (err) {
      log(tr`Nie udało się zapisać ustawień: ${err.message}`);
    }
    for (const s of due) {
      Promise.resolve(runSchedule(s)).catch((err) => log(tr`Harmonogram "${s.name}": ${err.message}`));
    }
  }

  return {
    start() {
      if (!timer) timer = setInterval(tick, TICK_MS);
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
    tick,
  };
}

module.exports = { createScheduler, dueKey };
