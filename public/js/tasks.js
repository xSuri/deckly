import { h, haptic, icon, pad2, sound } from "./utils.js";
import { state, on, emit, findButton, isGuest } from "./state.js";
import { actionIcon, describeAction, isDangerous } from "./action-types.js";
import { toast } from "./ui/toast.js";
import { openTaskWindow } from "./lazy.js";
import { tr, locale } from "./i18n.js";

const HOLD = "-hold";
const started = new Map();
const seen = new Set();

const stamp = (t) => `${t.id}:${t.startedAt}`;
export const taskOf = (id) => (id && state.live.tasks.find((t) => t.id === id)) || null;
export const markSeen = (t) => t && seen.add(stamp(t));
export const wasSeen = (t) => seen.has(stamp(t));
export const expectTask = (id, about) => started.set(id, about);
export const forgetTask = (id) => started.delete(id);

export function tookText(ms) {
  const s = ms / 1000;
  if (s < 10) return `${s.toLocaleString(locale(), { maximumFractionDigits: 1 })} s`;
  if (s < 59.5) return `${Math.round(s)} s`;
  const all = Math.round(s);
  return tr`${Math.floor(all / 60)} min ${all % 60} s`;
}

const clock = (s) => `${Math.floor(s / 60)}:${pad2(s % 60)}`;
export const taskClock = (t) => clock(Math.max(0, Math.floor((Date.now() + (state.live.clockOffset || 0) - t.startedAt) / 1000)));
const shortTook = (ms) => (ms < 59500 ? tookText(ms) : clock(Math.round(ms / 1000)));

export function taskText(t) {
  if (!t) return "";
  if (t.state === "run") return tr`Pracuje · ${taskClock(t)}`;
  if (t.state === "ok") return tr`Gotowe · ${shortTook(t.ms)}`;
  return t.state === "fail" ? tr`Błąd · ${shortTook(t.ms)}` : tr("Zatrzymane");
}

export function checksText(c) {
  if (!c) return tr("bez testów");
  if (c.state === "run") return tr`${c.done} z ${c.total} gotowe`;
  if (c.state === "ok") return tr("testy przeszły");
  return c.failed[0] ? tr`nie przeszło: ${c.failed[0]}` : tr("testy nie przeszły");
}

export function holdButton(b) {
  return { id: `${b.id}${HOLD}`, label: describeAction(b.hold), icon: actionIcon(b.hold), color: b.color, action: b.hold, confirm: b.confirm || isDangerous(b.hold) || undefined };
}

export function buttonOf(id) {
  if (!id?.endsWith(HOLD)) return findButton(id)?.button || null;
  const b = findButton(id.slice(0, -HOLD.length))?.button;
  return b?.hold ? holdButton(b) : null;
}

export const showResult = (id) => ({ label: tr("Pokaż wynik"), onClick: () => openTaskWindow({ id }) });

function finished(t) {
  const about = started.get(t.id);
  emit("live:task-done", t);
  if (!about || isGuest()) return;
  started.delete(t.id);
  if (t.state === "stop") return;
  const ok = t.state === "ok";
  if (ok) sound.ok();
  else sound.err();
  haptic(ok ? [14, 40, 14] : [30, 50, 30]);
  if (about.quiet || (ok && document.querySelector(`.grid .tile[data-id="${CSS.escape(t.id)}"]`))) return;
  toast(about.label, { type: ok ? "ok" : "err", icon: ok ? "circle-check" : "circle-x", detail: taskText(t), duration: 6000, action: showResult(t.id) });
}

export function mountTasks() {
  on("ws:hello", (msg) => {
    state.live.tasks = Array.isArray(msg.tasks) ? msg.tasks : [];
    emit("live:tasks");
  });
  on("ws:task", ({ task }) => {
    if (!task?.id) return;
    const was = taskOf(task.id);
    state.live.tasks = [...state.live.tasks.filter((t) => t.id !== task.id), task];
    emit("live:tasks", task);
    if (task.state !== "run" && (!was || was.state === "run")) finished(task);
  });
}

export function stateMark(t) {
  const name = { run: "loader-circle", ok: "circle-check", fail: "circle-x", stop: "square" }[t?.state] || "circle-dot";
  return h("span", { class: "tk-mark", dataset: { s: t?.state || "" }, "aria-hidden": "true" }, icon(name));
}
