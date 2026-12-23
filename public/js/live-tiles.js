import { h, icon, animate, EASE, reduceMotion, finePointer } from "./utils.js";
import { state, on, pages, currentPage, findButton, CLIENT_ID } from "./state.js";
import { flashTile } from "./run.js";
import { loadSmartDevices } from "./smarthome.js";
import { isCover, isScene } from "./action-types.js";
import { mediaView } from "./media.js";
import { presetActive } from "./presets.js";
import { timerList, remaining, clockText } from "./timers.js";
import { focusSession } from "./focus-mode.js";
import { onTick } from "./widget-kit.js";
import { waitingOn, waitingText } from "./page-marks.js";
import { showStep, clearSteps } from "./tile-steps.js";
import { taskOf, taskText } from "./tasks.js";
import { tr } from "./i18n.js";

let grid = null;
const smart = new Map();
let smartT = 0;
let smartRefreshT = 0;

const DEVICE_ICON = { phone: "smartphone", tablet: "tablet", desktop: "laptop" };
const DEVICE_NAME = { phone: tr("telefonie"), tablet: tr("tablecie"), desktop: tr("komputerze") };
const WARM = "#ffd29a";

const tileOf = (id) => (id && grid ? grid.querySelector(`.tile[data-id="${CSS.escape(id)}"]`) : null);

export function decorateTile(tile, b) {
  const a = b.action || {};
  if (a.type === "open") {
    tile.dataset.live = "app";
    tile.append(h("span", { class: "tile-dot", "aria-hidden": "true" }));
  } else if (a.type === "audio" && a.op === "mic") {
    tile.dataset.live = "mic";
    tile.append(h("span", { class: "tile-mic", "aria-hidden": "true" }, icon("mic-off")));
  } else if (a.type === "smart" && isCover(a.device)) {
    tile.dataset.live = "cover";
    tile.dataset.device = a.device;
  } else if (a.type === "smart" && a.device && !isScene(a.device)) {
    tile.dataset.live = "lamp";
    tile.dataset.device = a.device;
    tile.prepend(h("span", { class: "tile-glow", "aria-hidden": "true" }));
  } else if (a.type === "media" && a.key === "playpause") {
    tile.dataset.live = "media";
  } else if (a.type === "volume" && a.key === "mute") {
    tile.dataset.live = "mute";
  } else if (a.type === "timer") {
    tile.dataset.live = "timer";
  } else if (a.type === "focus") {
    tile.dataset.live = "focus";
  } else if (a.type === "task") {
    tile.dataset.live = "task";
    tile.append(h("span", { class: "tile-dot", "aria-hidden": "true" }));
  } else if (a.type === "page") {
    tile.dataset.live = "page";
    tile.dataset.to = a.page;
  } else if (a.type === "macro" && a.restore !== false) {
    tile.dataset.live = "preset";
  } else if (a.type === "service") {
    tile.dataset.live = "service";
    tile.dataset.service = a.name;
    tile.dataset.op = a.op || "toggle";
    tile.append(h("span", { class: "tile-dot", "aria-hidden": "true" }));
  }
  paintTile(tile);
}

function setSub(tile, text, tone = "") {
  const sub = tile.querySelector(".tile-sub");
  if (!sub) return;
  if (sub.dataset.live === undefined) sub.dataset.static = sub.textContent;
  const next = text || sub.dataset.static || "";
  if (sub.textContent !== next) sub.textContent = next;
  if ((sub.dataset.live || "") !== tone) sub.dataset.live = tone;
}

function paintTile(tile) {
  const kind = tile.dataset.live;
  if (kind === "app") {
    tile.classList.toggle("is-live", state.live.liveApps.has(tile.dataset.id));
  } else if (kind === "mic") {
    const m = state.live.mic;
    tile.classList.toggle("is-mic-off", m === 1);
    tile.classList.toggle("is-on", m === 1);
    tile.classList.toggle("is-dim", m === -1);
    setSub(tile, m === 1 ? tr("Wyciszony") : m === 0 ? tr("Włączony") : "", m === 1 ? "alert" : m === 0 ? "ok" : "");
  } else if (kind === "cover") {
    const s = smart.get(tile.dataset.device);
    setSub(tile, typeof s?.on === "boolean" ? (s.on ? tr("Otwarte") : tr("Zamknięte")) : "", "");
  } else if (kind === "lamp") {
    const s = smart.get(tile.dataset.device);
    const lit = Boolean(s?.on);
    tile.classList.toggle("is-lamp-on", lit);
    tile.classList.toggle("is-lamp-off", Boolean(s) && !lit);
    setSub(tile, s ? (lit ? tr`Włączona · ${Math.round(s.level ?? 100)}%` : tr("Wyłączona")) : "", lit ? "lamp" : "");
    if (lit) {
      const color = s.mode === "colour" && s.color ? s.color : WARM;
      if (tile.style.getPropertyValue("--lamp") !== color) tile.style.setProperty("--lamp", color);
      tile.style.setProperty("--lamp-a", String(Math.max(0.25, Math.min(1, (s.level ?? 100) / 100))));
    }
  } else if (kind === "media") {
    const v = mediaView();
    const playing = Boolean(v?.active && v.playing);
    tile.classList.toggle("is-on", playing);
    setSub(tile, playing ? v.title || tr("Gra") : "", playing ? "accent" : "");
  } else if (kind === "mute") {
    const muted = Boolean(state.live.volume?.muted);
    tile.classList.toggle("is-on", muted);
    setSub(tile, muted ? tr("Wyciszony") : "", muted ? "alert" : "");
  } else if (kind === "timer") {
    const t = timerList().find((x) => x.from === tile.dataset.id);
    tile.classList.toggle("is-on", Boolean(t));
    setSub(tile, t ? clockText(remaining(t)) : "", t ? "accent" : "");
  } else if (kind === "focus") {
    const s = focusSession();
    tile.classList.toggle("is-on", Boolean(s));
    setSub(tile, s ? clockText(remaining(s)) : "", s ? "accent" : "");
  } else if (kind === "task") {
    const t = taskOf(tile.dataset.id);
    tile.classList.toggle("is-running", t?.state === "run");
    tile.classList.toggle("is-on", t?.state === "run");
    tile.classList.toggle("is-live", t?.state === "ok" || t?.state === "fail");
    tile.classList.toggle("is-bad", t?.state === "fail");
    setSub(tile, taskText(t), { run: "accent", ok: "ok", fail: "alert" }[t?.state] || "");
  } else if (kind === "page") {
    const n = waitingOn(pages().find((p) => p.id === tile.dataset.to));
    setSub(tile, waitingText(n), n ? "alert" : "");
  } else if (kind === "service") {
    const s = state.live.services?.[tile.dataset.service];
    const on = s === "running";
    const verb = finePointer() ? tr("kliknij") : tr("dotknij");
    tile.classList.toggle("is-on", on);
    tile.classList.toggle("is-live", on);
    tile.classList.toggle("is-pending", s === "pending");
    tile.classList.toggle("is-dim", s === "missing");
    const toggle = tile.dataset.op === "toggle";
    const text =
      s === "running" ? (toggle ? tr`Działa · ${verb}, by zatrzymać` : tr("Działa"))
      : s === "stopped" ? (toggle ? tr`Zatrzymany · ${verb}, by włączyć` : tr("Zatrzymany"))
      : s === "pending" ? tr("Chwileczkę…")
      : s === "missing" ? tr("Nie zainstalowano")
      : "";
    setSub(tile, text, on ? "ok" : s === "pending" ? "accent" : "");
  } else if (kind === "preset") {
    const active = presetActive(tile.dataset.id);
    if (tile.classList.contains("is-on") !== active) {
      tile.classList.toggle("is-on", active);
      if (active) tile.dataset.tipWas ??= tile.dataset.tip || "";
      tile.dataset.tip = active ? tr("Działa. Kliknij, aby wrócić do stanu sprzed presetu") : tile.dataset.tipWas || tile.dataset.tip;
    }
    setSub(tile, active ? tr`Działa · ${finePointer() ? tr("kliknij") : tr("dotknij")}, by wrócić` : "", active ? "accent" : "");
  }
}

function stopProgress(tile) {
  tile.classList.remove("is-running");
}

export function paintLiveTiles() {
  if (!grid) return;
  for (const t of grid.querySelectorAll(".tile[data-live]")) paintTile(t);
}

function paintKind(kind) {
  grid?.querySelectorAll(`.tile[data-live="${kind}"]`).forEach(paintTile);
}

function onProgress({ buttonId, step, total, failed }) {
  const tile = tileOf(buttonId);
  if (!tile || total < 2) return;
  tile.classList.toggle("is-running", !failed && step < total);
  showStep(tile, findButton(buttonId)?.button?.action?.steps || [], { step, total, failed });
}

const pageHasLamps = () => (currentPage()?.buttons || []).some((b) => b.action?.type === "smart" && b.action.device);

async function pollSmart({ refresh = false } = {}) {
  clearTimeout(smartT);
  if (!pageHasLamps() || document.visibilityState !== "visible") return;
  try {
    const list = await loadSmartDevices({ refresh });
    for (const d of list) if (d.state) smart.set(d.id, { ...d.state, online: d.online });
    paintLiveTiles();
  } catch {
  } finally {
    smartT = setTimeout(() => pollSmart(), 30000);
  }
}

export function smartOptimistic(action) {
  if (action?.type !== "smart" || !action.device || isScene(action.device)) return;
  if (isCover(action.device)) {
    clearTimeout(smartRefreshT);
    smartRefreshT = setTimeout(() => pollSmart({ refresh: true }), 8000);
    return;
  }
  const cur = { ...(smart.get(action.device) || { on: false, level: 100, color: null, mode: "white" }) };
  if (action.op === "on") cur.on = true;
  else if (action.op === "off") cur.on = false;
  else if (action.op === "toggle") cur.on = !cur.on;
  else if (action.op === "brightness") Object.assign(cur, { on: true, level: action.level });
  else if (action.op === "brighter") Object.assign(cur, { on: true, level: cur.on ? Math.min(100, (cur.level ?? 50) + (action.step ?? 20)) : cur.level });
  else if (action.op === "dimmer") cur.level = cur.on ? Math.max(1, (cur.level ?? 50) - (action.step ?? 20)) : cur.level;
  else if (action.op === "color") Object.assign(cur, { on: true, color: action.color, mode: "colour" }, action.level ? { level: action.level } : {});
  else if (action.op === "white") Object.assign(cur, { on: true, mode: "white" });
  else if (action.op === "scene") Object.assign(cur, { on: true, mode: "scene" });
  smart.set(action.device, cur);
  paintLiveTiles();
  clearTimeout(smartRefreshT);
  smartRefreshT = setTimeout(() => pollSmart({ refresh: true }), 2500);
}

export const lampLevel = (device) => smart.get(device)?.level ?? null;

function echo(tile, entry) {
  tile.querySelector(".tile-echo")?.remove();
  const badge = h(
    "span",
    { class: `tile-echo${entry.ok === false ? " is-err" : ""}`, "aria-hidden": "true" },
    h("i", { class: "tile-echo-ring" }),
    h("b", {}, icon(DEVICE_ICON[entry.device] || "smartphone"))
  );
  tile.append(badge);
  tile.setAttribute("data-echo", tr`Kliknięto na ${DEVICE_NAME[entry.device] || tr("innym urządzeniu")}`);
  const ring = badge.firstChild;
  const chip = badge.lastChild;
  if (!reduceMotion()) {
    animate(ring, [{ opacity: 1, transform: "scale(0.86)" }, { opacity: 0.9, transform: "scale(1)", offset: 0.55 }, { opacity: 0, transform: "scale(1)" }], { duration: 1000, easing: EASE.out, fill: "forwards" });
    animate(chip, [{ opacity: 0, transform: "scale(0.4)" }, { opacity: 1, transform: "scale(1)" }], { duration: 380, easing: EASE.spring });
    animate(tile, [{ transform: "scale(1)" }, { transform: "scale(0.97)" }, { transform: "scale(1)" }], { duration: 360, easing: EASE.out });
  }
  clearTimeout(tile._echoT);
  tile._echoT = setTimeout(() => {
    tile.removeAttribute("data-echo");
    const a = animate(chip, [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.6)" }], { duration: 220, easing: "ease-in" });
    Promise.resolve(a.finished).catch(() => {}).then(() => badge.remove());
  }, 1800);
}

export function mountLiveTiles(gridEl) {
  grid = gridEl;
  on("live:running", paintLiveTiles);
  on("live:services", () => paintKind("service"));
  on("live:mic", paintLiveTiles);
  on("live:presets", () => paintKind("preset"));
  on("live:media", () => paintKind("media"));
  on("live:volume", () => paintKind("mute"));
  on("live:timers", () => paintKind("timer"));
  on("live:focus-mode", () => paintKind("focus"));
  on("live:claude", () => paintKind("page"));
  on("live:codex", () => paintKind("page"));
  onTick(() => {
    paintKind("timer");
    if (focusSession()) paintKind("focus");
    if (state.live.tasks.some((t) => t.state === "run")) paintKind("task");
  });
  on("live:tasks", () => paintKind("task"));
  on("live:task-done", (t) => t.state !== "stop" && flashTile(tileOf(t.id), t.state === "ok", "task"));
  on("ws:progress", onProgress);
  on("grid-rendered", () => {
    paintLiveTiles();
    if (pageHasLamps()) pollSmart();
    else clearTimeout(smartT);
  });
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && pageHasLamps() && pollSmart());

  on("action-done", ({ button }) => smartOptimistic(button?.action));
  on("ws:hello", () =>
    grid?.querySelectorAll(".tile.has-steps").forEach((tile) => {
      stopProgress(tile);
      clearSteps(tile);
    })
  );
  on("ws:executed", ({ entry }) => {
    if (!entry?.buttonId) return;
    const tile = tileOf(entry.buttonId);
    if (!tile || entry.type === "task") return;
    stopProgress(tile);
    if (!entry.client && entry.source !== "panel") {
      flashTile(tile, entry.ok, entry.type);
      return;
    }
    if (entry.client && entry.client !== CLIENT_ID) {
      echo(tile, entry);
      if (entry.ok) smartOptimistic(findButton(entry.buttonId)?.button?.action);
    }
  });
}
