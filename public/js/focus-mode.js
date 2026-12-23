import { haptic, plural, sound, toYMD, pad2 } from "./utils.js";
import { state, on, emit, isGuest } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { minutesText } from "./action-types.js";
import { addHeld, openNotices } from "./notices.js";
import { startTimer } from "./timers.js";
import { tr } from "./i18n.js";

const DAY = 24 * 3600e3;

export const focusSession = () => state.live.focusMode?.session || null;
export const focusTotal = (s) => (s.ends - s.started) / 1000;
export const heldText = (n) => (n ? `${n} ${plural(n, "powiadomienie", "powiadomienia", "powiadomień")}` : "");
export const minutesOf = (ms) => minutesText(ms / 60e3);

export function endsAt(s) {
  const d = new Date(s.ends - (state.live.clockOffset || 0));
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function focusWeek(now = new Date()) {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const day = (i) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
  const byDay = new Map();
  for (const { at, ms } of state.live.focusMode?.log || []) {
    const key = toYMD(new Date(at));
    byDay.set(key, (byDay.get(key) || 0) + ms);
  }
  const of = (i) => byDay.get(toYMD(day(i))) || 0;
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ date: day(i), ms: of(i), today: toYMD(day(i)) === toYMD(now), future: day(i) - now > 0 && day(i) - now < 8 * DAY }));
  const sum = (from) => [0, 1, 2, 3, 4, 5, 6].reduce((all, i) => all + of(from + i), 0);
  return { days, total: sum(0), before: sum(-7), today: byDay.get(toYMD(now)) || 0 };
}

function setMode({ session = null, log = [] } = {}) {
  state.live.focusMode = { session, log };
  emit("live:focus-mode");
}

async function send(method, body, failed) {
  try {
    setMode(await api("/focus", { method, body }));
    return true;
  } catch (err) {
    if (!err.pin) toast(failed, { type: "err", detail: err.message });
    return false;
  }
}

export async function startFocus(choice) {
  if (!(await send("POST", choice, tr("Nie udało się zacząć skupienia")))) return false;
  haptic([8, 30, 8]);
  const s = focusSession();
  if (s) toast(tr`Skupienie do ${endsAt(s)}`, { type: "ok", icon: "focus", detail: tr("Powiadomienia poczekają do końca"), duration: 2600 });
  return true;
}

export const extendFocus = (seconds = 300) => send("PATCH", { seconds }, tr("Nie udało się przedłużyć"));
export const endFocus = () => send("DELETE", undefined, tr("Nie udało się zakończyć"));

function ended({ done, minutes, held = [] }) {
  if (isGuest()) return;
  addHeld(held);
  const waited = heldText(held.length);
  haptic(done ? [30, 60, 30, 60, 60] : 12);
  if (done) sound.ok();
  toast(done ? tr`Koniec skupienia: ${minutesText(minutes)}` : minutes ? tr`Skupienie przerwane po ${minutesText(minutes)}` : tr("Skupienie przerwane"), {
    type: done ? "ok" : "info",
    icon: "focus",
    detail: waited ? tr`W tym czasie: ${waited}` : done ? tr("W tym czasie nic nie przyszło") : undefined,
    duration: done ? 9000 : 4000,
    ...(waited ? { action: { label: tr("Pokaż"), onClick: () => openNotices() } } : done ? { action: { label: tr("Przerwa 5 min"), onClick: () => startTimer({ minutes: 5, label: tr("Przerwa") }) } } : {}),
  });
  if (done) emit("focus-end");
}

export function mountFocus() {
  on("ws:hello", (msg) => setMode(msg.focusMode || {}));
  on("ws:focus-mode", setMode);
  on("ws:focus-done", ended);
}
