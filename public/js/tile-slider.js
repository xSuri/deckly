import { h, haptic, clamp, animate } from "./utils.js";
import { state, emit, isGuest, CLIENT_ID, DEVICE } from "./state.js";
import { setVolume } from "./media.js";
import { audioData, loadAudio, setAppLevel } from "./audio.js";
import { lampLevel, smartOptimistic } from "./live-tiles.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { tr } from "./i18n.js";

export function slideKind(b) {
  const a = b?.action;
  if (!a) return null;
  if (a.type === "volume") return "volume";
  if (isGuest()) return null;
  if (a.type === "audio" && a.op === "appvol" && a.app) return "app";
  if (a.type === "smart" && a.device && (a.op === "brightness" || a.op === "on" || a.op === "toggle")) return "bright";
  return null;
}

function currentLevel(kind, a) {
  if (kind === "volume") return state.live.volume?.level ?? 50;
  if (kind === "app") return audioData()?.apps?.find((x) => x.key === a.app)?.level ?? a.level ?? 50;
  return lampLevel(a.device) ?? a.level ?? 100;
}

let volT = 0;
let volLast = 0;
function sendVolume(v, final) {
  if (state.live.volume) {
    state.live.volume.level = v;
    emit("live:volume");
  }
  clearTimeout(volT);
  const go = () => {
    volLast = Date.now();
    setVolume(v, { quiet: !final });
  };
  if (final) return go();
  const wait = 110 - (Date.now() - volLast);
  if (wait <= 0) go();
  else volT = setTimeout(go, wait);
}

async function sendBrightness(b, level) {
  const action = { type: "smart", device: b.action.device, op: "brightness", level: Math.max(1, level), name: b.action.name || "" };
  smartOptimistic(action);
  try {
    await api("/action", {
      method: "POST",
      body: { action, label: b.label || tr("Jasność"), icon: "sun", color: b.color || "", client: CLIENT_ID, device: DEVICE },
    });
  } catch (err) {
    if (!err.pin) toast(tr`${b.label || tr("Jasność")}: nie udało się`, { type: "err", detail: err.message });
  }
}

function apply(kind, b, v, final) {
  if (kind === "volume") sendVolume(v, final);
  else if (kind === "app") setAppLevel(b.action.app, v, { name: b.action.name || "", final });
  else if (final) sendBrightness(b, v);
}

function overlay(tile, kind) {
  let el = tile.querySelector(".tile-level");
  if (!el) {
    el = h(
      "span",
      { class: "tile-level", "aria-hidden": "true", dataset: { kind } },
      h("i", { class: "tile-level-fill" }),
      h("b", { class: "tile-level-val" })
    );
    tile.append(el);
  }
  clearTimeout(tile._levelT);
  tile.classList.add("is-sliding");
  return el;
}

function render(el, v) {
  el.style.setProperty("--lv", String(v / 100));
  el.lastChild.textContent = `${Math.round(v)}%`;
}

function hide(tile, delay = 650) {
  clearTimeout(tile._levelT);
  tile._levelT = setTimeout(() => {
    tile.classList.remove("is-sliding");
    const el = tile.querySelector(".tile-level");
    if (!el) return;
    const a = animate(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: "ease-in" });
    Promise.resolve(a.finished).catch(() => {}).then(() => !tile.classList.contains("is-sliding") && el.remove());
  }, delay);
}

export function startSlide(tile, b, e) {
  const kind = slideKind(b);
  if (!kind) return null;
  const a = b.action;
  if (kind === "app" && !audioData()) loadAudio().catch(() => {});
  const el = overlay(tile, kind);
  let base = currentLevel(kind, a);
  let value = base;
  const y0 = e.clientY;
  const range = Math.max(170, tile.getBoundingClientRect().height * 2.2);
  let lastTick = Math.round(value / 10);
  let moved = false;
  render(el, value);
  haptic(14);
  animate(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 160 });

  return {
    move(ev) {
      const dy = ev.clientY - y0;
      if (!moved && Math.abs(dy) > 3) moved = true;
      if (!moved && kind === "app") base = currentLevel(kind, a);
      const next = clamp(Math.round(base - (dy / range) * 100), 0, 100);
      if (next === value) return;
      value = next;
      render(el, value);
      const tick = Math.round(value / 10);
      if (tick !== lastTick) {
        lastTick = tick;
        haptic(value === 0 || value === 100 ? 18 : 4);
      }
      apply(kind, b, value, false);
    },
    end() {
      if (moved) apply(kind, b, value, true);
      hide(tile);
      return moved;
    },
    cancel() {
      hide(tile, 0);
    },
  };
}

const wheel = new WeakMap();

export function wheelSlide(tile, b, e) {
  const kind = slideKind(b);
  if (!kind) return false;
  e.preventDefault();
  const a = b.action;
  const st = wheel.get(tile) || { value: currentLevel(kind, a), t: 0 };
  wheel.set(tile, st);
  const step = e.shiftKey ? 10 : kind === "bright" ? 5 : 2;
  const dir = (e.deltaY || e.deltaX) > 0 ? -1 : 1;
  st.value = clamp(st.value + dir * step, 0, 100);
  const el = overlay(tile, kind);
  render(el, st.value);
  if (kind !== "bright") apply(kind, b, st.value, false);
  clearTimeout(st.t);
  st.t = setTimeout(() => {
    apply(kind, b, st.value, true);
    wheel.delete(tile);
  }, 450);
  hide(tile, 900);
  return true;
}
