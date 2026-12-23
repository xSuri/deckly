import { h, icon, haptic, sound, animate, EASE } from "./utils.js";
import { state, emit, CLIENT_ID, DEVICE, isGuest } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { confirmDialog } from "./ui/dialog.js";
import { sparks } from "./ui/effects.js";
import { playIcon } from "./ui/icon-fx.js";
import { ACTION_TYPES, ASK_FIELD, describeAction, isDangerous } from "./action-types.js";
import { buttonIconName } from "./glyphs.js";
import { presetActive, presetRestoreDialog } from "./presets.js";
import { askValues, loadWindow, openFocus, openTaskWindow } from "./lazy.js";
import { focusSession } from "./focus-mode.js";
import { expectTask, forgetTask, showResult, taskOf, wasSeen } from "./tasks.js";
import { morphOpen } from "./morph.js";
import { tr } from "./i18n.js";

export const SERVER_TYPES = ["open", "media", "volume", "hotkey", "text", "ps", "terminal", "system", "macro", "smart", "audio", "timer", "fans", "service", "task", "layout", "focus"];
const inFlight = new Set();

const LIGHT_TYPES = ["volume"];
const BIG_TYPES = ["macro", "fans", "service"];

export function flashTile(tile, ok, type = "") {
  if (!tile) return;
  tile.classList.remove("is-running", "is-ok", "is-err");
  if (ok && LIGHT_TYPES.includes(type)) {
    playIcon(tile);
    return;
  }
  void tile.offsetWidth;
  tile.classList.add(ok ? "is-ok" : "is-err");
  tile.querySelector(".tile-status")?.remove();
  const badge = h("span", { class: `tile-status ${ok ? "ok" : "err"}`, "aria-hidden": "true" }, icon(ok ? "check" : "x"));
  tile.append(badge);
  animate(badge, [{ opacity: 0, transform: "scale(0.5)" }, { opacity: 1, transform: "scale(1)" }], { duration: 300, easing: EASE.spring });
  if (ok) {
    if (BIG_TYPES.includes(type)) sparks(tile, { count: 9 });
    playIcon(tile);
  }
  clearTimeout(tile._flashT);
  tile._flashT = setTimeout(() => {
    tile.classList.remove("is-ok", "is-err");
    const a = animate(badge, [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.7)" }], { duration: 200, easing: "ease-in" });
    Promise.resolve(a.finished).catch(() => {}).then(() => badge.remove());
  }, ok ? 1000 : 1700);
}

function shortResult(result) {
  const s = String(result ?? "").trim();
  if (!s) return "";
  const lines = s.split(/\r?\n/).filter(Boolean);
  const head = lines.slice(0, 3).join("\n");
  return head.length > 220 ? `${head.slice(0, 220)}…` : head + (lines.length > 3 ? "\n…" : "");
}

async function showTask(button, tile) {
  const open = await loadWindow("tasks", "openTaskWindow");
  if (open) morphOpen(tile, "tile-morph", (how) => open({ id: button.id, button, ...how }), (ctrl) => ctrl.panel);
  return true;
}

export async function runButton(button, opts = {}) {
  const { tile = null, source = "tile", skipConfirm = false } = opts;
  const a = button.action;
  if (!a) return false;

  if (a.type === "page") {
    emit("goto-page", { id: a.page, from: tile });
    haptic(8);
    return true;
  }
  if (a.type === "tool") {
    haptic(10);
    emit("open-tool", { tool: a.tool, from: tile });
    return true;
  }
  if (a.type === "widget") return false;
  if (!SERVER_TYPES.includes(a.type)) return false;
  if (a.type === "macro" && !opts.test && presetActive(button.id)) return presetRestoreDialog(button, { tile });

  if (a.type === "focus" && focusSession() && !isGuest()) {
    haptic(10);
    openFocus();
    return true;
  }

  if (a.type === "task" && !opts.test && !opts.again && !isGuest()) {
    const task = taskOf(button.id);
    if (task?.state === "run" || (task?.state === "fail" && !wasSeen(task))) return showTask(button, tile);
  }
  const asks = Boolean(a.ask && ASK_FIELD[a.type]);

  if (button.confirm && !skipConfirm && !asks) {
    const ok = await confirmDialog({
      title: button.label ? `${button.label}?` : tr("Na pewno?"),
      message: describeAction(a),
      confirmText: tr("Wykonaj"),
      danger: a.type === "system" || button.confirm,
      iconName: (button.icon || button.emoji) ? buttonIconName(button) : a.type === "system" ? "power" : undefined,
    });
    if (!ok) return false;
  }

  let action = a;
  if (a.type === "timer" && a.ask && !isGuest()) {
    const { askTimerMinutes } = await import("./timers.js");
    const m = await askTimerMinutes({ minutes: a.minutes, label: button.label || a.label, then: a.then });
    if (!m) return false;
    action = { ...a, minutes: m };
  }

  let values = null;
  if (asks) {
    values = await askValues({ id: button.id, label: button.label, iconName: buttonIconName(button), action: a });
    if (!values) return false;
  }

  const key = button.id || button.label;
  if (inFlight.has(key) && a.type !== "media" && a.type !== "volume") return false;
  inFlight.add(key);
  haptic(14);
  sound.tap();

  const taskId = a.type === "task" ? button.id || "test" : "";
  if (taskId) expectTask(taskId, { label: button.label || describeAction(a), quiet: Boolean(a.notify || opts.test || source === "result") });

  const runT = tile ? setTimeout(() => tile.classList.add("is-running"), 140) : 0;

  try {
    const body = {
      action,
      label: button.label || describeAction(action),
      icon: buttonIconName(button),
      color: button.color || "",
      buttonId: button.id || "",
      test: Boolean(opts.test),
      client: CLIENT_ID,
      device: DEVICE,
      ...(values ? { values } : {}),
    };
    const res = await api("/action", { method: "POST", body });
    clearTimeout(runT);
    if (taskId) {
      if (opts.test && source !== "result") openTaskWindow({ id: "test", button });
      else if ((!tile || source !== "tile") && source !== "result") toast(button.label || describeAction(a), { type: "info", icon: buttonIconName(button), detail: tr("Polecenie pracuje"), ...(isGuest() ? {} : { action: showResult(taskId) }) });
      return true;
    }
    flashTile(tile, true, a.type);
    sound.ok();
    emit("action-done", { button, result: res.result });
    const out = shortResult(res.result);
    if (a.type === "ps" && out && !isGuest()) toast(button.label || ACTION_TYPES.ps.label, { type: "info", icon: "square-terminal", detail: out, duration: 6000 });
    else if ((a.type === "terminal" || a.type === "open") && a.admin) toast(button.label || "Terminal", { type: "info", icon: "shield", detail: tr("Kliknij Tak w oknie zgody na komputerze.") });
    else if (!tile || source !== "tile") toast(button.label || describeAction(action), { type: "ok", icon: buttonIconName(button), detail: out || undefined });
    return true;
  } catch (err) {
    clearTimeout(runT);
    if (taskId) forgetTask(taskId);
    flashTile(tile, false, a.type);
    sound.err();
    haptic([30, 50, 30]);
    if (err.status === 429 && !err.pin) toast(tr("Za dużo kliknięć naraz"), { type: "err", detail: tr("Odczekaj chwilę i spróbuj ponownie.") });
    else if (!err.pin) toast(button.label ? tr`${button.label}: nie udało się` : tr("Nie udało się"), { type: "err", detail: err.message });
    return false;
  } finally {
    inFlight.delete(key);
    state.running.delete(button.id);
  }
}

export function testAction(action, label = "Test") {
  return runButton({ id: "", label, action, confirm: isDangerous(action) }, { source: "test", test: true });
}
