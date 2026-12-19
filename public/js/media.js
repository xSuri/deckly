import { h, icon, clamp } from "./utils.js";
import { state, emit } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { openMenu } from "./ui/popover.js";
import { appIconEl } from "./app-icons.js";
import { onWindows } from "./platform.js";
import { tr } from "./i18n.js";

const LABELS = {
  playpause: tr("Odtwórz / pauza"),
  next: tr("Następny utwór"),
  prev: tr("Poprzedni utwór"),
  stop: tr("Zatrzymaj"),
  shuffle: tr("Losowo"),
  repeat: tr("Powtarzanie"),
  seek: tr("Przewijanie"),
};
const ICONS = { playpause: "play", next: "skip-forward", prev: "skip-back", stop: "square", shuffle: "shuffle", repeat: "repeat", seek: "fast-forward" };
const REPEAT_NEXT = { none: "list", list: "track", track: "none" };

export const statusOf = (m) => String(m?.status || "").toLowerCase();

let optimistic = null;
let optTimer = 0;

function setOptimistic(patch) {
  optimistic = { ...(optimistic || {}), ...patch };
  clearTimeout(optTimer);
  optTimer = setTimeout(() => {
    optimistic = null;
    emit("live:media");
  }, 3500);
  emit("live:media");
}

export function reconcileMedia(m) {
  if (!optimistic) return;
  for (const k of Object.keys(optimistic)) {
    const server = k === "status" ? statusOf(m) : m?.[k];
    if (server === optimistic[k]) delete optimistic[k];
  }
  if (!Object.keys(optimistic).length) {
    optimistic = null;
    clearTimeout(optTimer);
  }
}

export function mediaView() {
  const m = state.live.media;
  if (!m) return null;
  const status = optimistic?.status || statusOf(m);
  return {
    ...m,
    status,
    playing: status === "playing",
    shuffle: optimistic?.shuffle ?? m.shuffle,
    repeat: optimistic?.repeat ?? m.repeat,
    name: m.appName || m.app || tr("Odtwarzacz"),
  };
}

export async function artIsLogo(src) {
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = src;
    await img.decode();
    const n = 24;
    const c = document.createElement("canvas");
    c.width = n;
    c.height = n;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, n, n);
    const px = ctx.getImageData(0, 0, n, n).data;
    const alpha = (x, y) => px[(y * n + x) * 4 + 3];
    const corners = [alpha(0, 0), alpha(n - 1, 0), alpha(0, n - 1), alpha(n - 1, n - 1)].filter((a) => a < 128).length;
    let clear = 0;
    for (let i = 3; i < px.length; i += 4) if (px[i] < 200) clear += 1;
    return corners >= 3 || clear / (n * n) > 0.18;
  } catch {
    return false;
  }
}

export function currentArt() {
  const a = state.live.art;
  return a?.data && mediaView()?.active ? a : null;
}

export function mediaPosition(v = mediaView()) {
  if (!v?.duration) return 0;
  let p = v.position || 0;
  if (v.playing && v.updatedAt) p += (Date.now() + (state.live.clockOffset || 0) - v.updatedAt) / 1000;
  return clamp(p, 0, v.duration);
}

export async function mediaCmd(key, extra = {}) {
  const v = mediaView();
  if (key === "playpause") setOptimistic({ status: v?.playing ? "paused" : "playing" });
  if (key === "shuffle" && v) setOptimistic({ shuffle: !v.shuffle });
  if (key === "repeat" && v) setOptimistic({ repeat: REPEAT_NEXT[v.repeat || "none"] || "none" });
  if (key === "seek" && state.live.media) {
    Object.assign(state.live.media, { position: extra.position, updatedAt: Date.now() + (state.live.clockOffset || 0) });
    emit("live:media");
  }
  try {
    await api("/action", {
      method: "POST",
      body: { action: { type: "media", key, ...extra }, label: LABELS[key], icon: ICONS[key], quiet: key === "seek" },
    });
    return true;
  } catch (err) {
    optimistic = null;
    emit("live:media");
    if (!err.pin) toast(tr`${LABELS[key]}: nie udało się`, { type: "err", detail: err.message });
    return false;
  }
}

export async function setVolume(level, { quiet = false } = {}) {
  try {
    await api("/action", { method: "POST", body: { action: { type: "volume", key: "set", level }, label: tr("Głośność"), icon: "volume-2", quiet } });
  } catch (err) {
    if (!err.pin && !quiet) toast(tr("Głośność: nie udało się"), { type: "err", detail: err.message });
  }
}

export async function toggleMute() {
  const v = state.live.volume;
  if (v) {
    v.muted = !v.muted;
    emit("live:volume");
  }
  try {
    await api("/action", { method: "POST", body: { action: { type: "volume", key: "mute" }, label: tr("Wyciszenie"), icon: "volume-x" } });
  } catch (err) {
    if (!err.pin) toast(tr("Wyciszenie: nie udało się"), { type: "err", detail: err.message });
  }
}

export const canChooseSource = () => (state.live.media?.sessions?.length || 0) > 1;

export function chooseSource(anchor) {
  const m = state.live.media;
  const list = m?.sessions || [];
  if (!list.length) return;
  const pick = async (id) => {
    try {
      await api("/media/source", { method: "POST", body: { id } });
    } catch (err) {
      if (!err.pin) toast(tr("Nie udało się zmienić źródła"), { type: "err", detail: err.message });
    }
  };
  openMenu(
    anchor,
    [
      { head: h("span", { class: "menu-title" }, icon("speaker"), h("span", { text: tr("Steruj aplikacją") })) },
      ...list.map((s) => ({
        label: s.name,
        checked: s.id === m.app,
        iconNode: appIconEl({ app: s.id }, { size: 48, fallback: statusOf(s) === "playing" ? "audio-lines" : "pause", className: "menu-app-ico" }),
        onClick: () => pick(s.id),
      })),
      "sep",
      { label: onWindows ? tr("Automatycznie (jak Windows)") : tr("Automatycznie"), iconNode: icon("circle-dot"), onClick: () => pick("") },
    ],
    { title: tr("Źródło dźwięku") }
  );
}

export function repeatIcon(mode) {
  return mode === "track" ? "repeat-1" : "repeat";
}
export function repeatLabel(mode) {
  return mode === "track" ? tr("Powtarzaj utwór") : mode === "list" ? tr("Powtarzaj wszystko") : tr("Powtarzanie wyłączone");
}
