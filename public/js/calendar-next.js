import { pad2, timeUntil } from "./utils.js";
import { state } from "./state.js";
import { tr } from "./i18n.js";

export const calNow = () => Date.now() + (state.live.clockOffset || 0);
export const hourOf = (ms) => {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

export const isNow = (e, now = calNow()) => !e.allDay && e.start <= now && e.end > now;

export function nextMeeting(now = calNow()) {
  const cal = state.live.calendar;
  if (!cal?.on) return null;
  const list = cal.events.filter((e) => !e.allDay && e.end > now);
  return list.find((e) => e.start > now - 10 * 60e3) || list[0] || null;
}

export function whenText(e, now = calNow()) {
  if (isNow(e, now)) return tr`trwa do ${hourOf(e.end)}`;
  const left = e.start - now;
  return left < 3600e3 ? timeUntil(e.start - (state.live.clockOffset || 0)) : hourOf(e.start);
}
