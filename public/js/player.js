import { h, icon, formatDuration, haptic, animate, EASE, throttle, clamp, finePointer, isNarrow, swapIcon, keepScreenOn } from "./utils.js";
import { state, on, isGuest } from "./state.js";
import { openDialog, topDialog } from "./ui/dialog.js";
import { sleepTimer, sleepTimerMenu, remaining, clockText } from "./timers.js";
import { createSlider } from "./ui/controls.js";
import { seekBar } from "./ui/seek.js";
import { mediaView, mediaPosition, mediaCmd, setVolume, toggleMute, chooseSource, canChooseSource, repeatIcon, repeatLabel, currentArt } from "./media.js";
import { appIconEl } from "./app-icons.js";
import { artColor } from "./ambient.js";
import { createViz } from "./viz.js";
import { tr } from "./i18n.js";

let open = null;

export const playerOpen = () => Boolean(open);


export function openPlayer({ auto = false, instant = false } = {}) {
  if (open) {
    open.el.querySelector(".pl-play")?.focus();
    return open;
  }
  const btn = (cls, iconName, label, onClick, tip) =>
    h("button", { class: `pl-btn ${cls}`, type: "button", "aria-label": label, "data-tip": tip || label, onClick }, icon(iconName));

  const bg = h("div", { class: "pl-bg", "aria-hidden": "true" });
  const art = h("div", { class: "pl-art" }, icon("music"));

  const srcIcon = h("span", { class: "pl-src-ico" });
  const srcName = h("b");
  const srcChev = icon("chevrons-up-down");
  const srcBtn = h("button", { class: "pl-src", type: "button", "data-tip": tr("Wybierz aplikację, którą sterujesz") }, srcIcon, h("span", { class: "pl-src-text" }, h("small", { text: tr("Odtwarzanie z") }), srcName), srcChev);
  srcBtn.addEventListener("click", () => canChooseSource() && chooseSource(srcBtn));
  const closeBtn = btn("pl-close", "chevron-down", tr("Zamknij odtwarzacz"), () => ctrl.close(), tr("Zamknij|Esc"));
  const fsBtn = document.fullscreenEnabled ? btn("pl-fs", "maximize", tr("Pełny ekran"), () => toggleFs(), tr("Pełny ekran|F")) : h("span");
  const sleepLeft = h("span", { class: "pl-sleep-left" });
  const sleepBtn = isGuest() ? null : h("button", { class: "pl-btn pl-sleep", type: "button", "aria-label": tr("Wyłącznik czasowy"), "data-tip": tr("Zatrzymaj muzykę za…"), onClick: () => sleepTimerMenu(sleepBtn) }, icon("moon-star"), sleepLeft);
  const paintSleep = () => {
    if (!sleepBtn) return;
    const t = sleepTimer();
    sleepBtn.classList.toggle("is-on", Boolean(t));
    sleepLeft.textContent = t ? clockText(remaining(t)) : "";
  };

  const title = h("h2", { class: "pl-title" });
  const artist = h("p", { class: "pl-artist" });
  const album = h("p", { class: "pl-album" });
  const meta = h("div", { class: "pl-meta" }, title, artist, album);

  const seek = seekBar({ className: "pl-seek", onSeek: (pos) => mediaCmd("seek", { position: pos }), current: () => mediaPosition() });
  const tPos = h("span", { text: "0:00" });
  const tDur = h("span", { text: "0:00" });
  seek.onDrag = (pos) => (tPos.textContent = formatDuration(pos));
  const progress = h("div", { class: "pl-progress" }, seek.el, h("div", { class: "pl-times" }, tPos, tDur));

  const shuffleBtn = btn("pl-toggle", "shuffle", tr("Losowo"), () => press(shuffleBtn, "shuffle"), tr("Losowo|S"));
  const prevBtn = btn("", "skip-back", tr("Poprzedni utwór"), () => press(prevBtn, "prev"), tr("Poprzedni|Shift+←"));
  const playBtn = btn("pl-play", "play", tr("Odtwórz"), () => press(playBtn, "playpause"), tr("Odtwórz / pauza|Spacja"));
  const nextBtn = btn("", "skip-forward", tr("Następny utwór"), () => press(nextBtn, "next"), tr("Następny|Shift+→"));
  const repeatBtn = btn("pl-toggle", "repeat", tr("Powtarzanie"), () => press(repeatBtn, "repeat"), tr("Powtarzanie|R"));
  const controls = h("div", { class: "pl-ctl" }, shuffleBtn, prevBtn, playBtn, nextBtn, repeatBtn);

  const muteBtn = btn("pl-mute", "volume-2", tr("Wycisz"), () => toggleMute(), tr("Wycisz|M"));
  const volVal = h("span", { class: "pl-vol-val" });
  const sendVol = throttle((v) => setVolume(v, { quiet: true }), 120);
  let volPending = null;
  let volT = 0;
  const vol = createSlider({
    min: 0,
    max: 100,
    value: state.live.volume?.level ?? 50,
    label: tr("Głośność"),
    format: (v) => `${v}%`,
    className: "pl-vol-slider",
    onInput: (v) => {
      volVal.textContent = String(v);
      volPending = v;
      clearTimeout(volT);
      volT = setTimeout(() => (volPending = null), 2500);
      sendVol(v);
    },
    onChange: (v) => setVolume(v),
  });
  const volume = h("div", { class: "pl-vol" }, muteBtn, vol.el, volVal);

  const empty = h("div", { class: "pl-empty" }, icon("disc-3"), h("b", { text: tr("Nic teraz nie gra") }), h("span", { text: tr("Włącz muzykę na komputerze, a pojawi się tutaj.") }));
  const side = h("div", { class: "pl-side" }, meta, progress, controls, volume);
  const main = h("div", { class: "pl-main" }, art, side, empty);
  const top = h("header", { class: "pl-top" }, closeBtn, srcBtn, h("span", { class: "pl-top-end" }, sleepBtn, fsBtn));
  const root = h("div", { class: "pl" }, bg, h("div", { class: "pl-shade", "aria-hidden": "true" }), top, main);
  const viz = createViz(root);
  root.insertBefore(viz.el, top);

  function press(b, key) {
    haptic(10);
    animate(b, [{ transform: "scale(0.86)" }, { transform: "scale(1)" }], { duration: 260, easing: EASE.spring });
    mediaCmd(key);
  }

  let artKey = null;
  let lastTitle = null;
  function paintArt() {
    const a = currentArt();
    const key = a ? `${a.key}|${a.logo ? 1 : 0}` : "";
    if (key === artKey) return;
    artKey = key;
    art.classList.toggle("is-logo", Boolean(a?.logo));
    if (a?.logo) {
      art.replaceChildren(h("img", { alt: "", src: a.data, decoding: "async" }));
      bg.classList.remove("on");
      bg.style.backgroundImage = "";
      root.style.removeProperty("--pl-c");
    } else if (a) {
      const img = h("img", { alt: "", src: a.data, decoding: "async" });
      art.replaceChildren(img);
      bg.style.backgroundImage = `url("${a.data}")`;
      bg.classList.add("on");
      artColor(a.data).then((c) => {
        if (artKey !== key || !c) return;
        root.style.setProperty("--pl-c", `rgb(${c.join(" ")})`);
      });
    } else {
      art.replaceChildren(icon("music"));
      bg.classList.remove("on");
      bg.style.backgroundImage = "";
      root.style.removeProperty("--pl-c");
    }
  }

  function paintProgress() {
    const v = mediaView();
    const show = Boolean(v?.active && v.duration);
    progress.classList.toggle("is-off", !show);
    if (!show) return;
    const pos = mediaPosition(v);
    if (!seek.dragging) tPos.textContent = formatDuration(pos);
    tDur.textContent = formatDuration(v.duration);
    seek.update(pos, v.duration, v.canSeek);
  }

  function paint() {
    const v = mediaView();
    const active = Boolean(v?.active);
    root.classList.toggle("is-empty", !active);
    root.classList.toggle("is-playing", Boolean(v?.playing));
    if (v) {
      srcName.textContent = v.name;
      if (srcIcon.dataset.app !== (v.app || "")) {
        srcIcon.dataset.app = v.app || "";
        srcIcon.replaceChildren(v.app ? appIconEl({ app: v.app }, { size: 48, fallback: "speaker" }) : icon("speaker"));
      }
    }
    srcChev.style.display = canChooseSource() ? "" : "none";
    srcBtn.disabled = !canChooseSource();
    swapIcon(playBtn, v?.playing ? "pause" : "play");
    playBtn.setAttribute("aria-label", v?.playing ? tr("Pauza") : tr("Odtwórz"));
    if (active) {
      title.textContent = v.title || tr("Bez tytułu");
      artist.textContent = v.artist || "";
      album.textContent = v.album && v.album !== v.title ? v.album : "";
      if (lastTitle !== null && lastTitle !== v.title) animate(meta, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: EASE.out });
      lastTitle = v.title;
    }
    shuffleBtn.hidden = !v?.canShuffle && v?.shuffle == null;
    shuffleBtn.classList.toggle("is-on", Boolean(v?.shuffle));
    shuffleBtn.setAttribute("aria-pressed", String(Boolean(v?.shuffle)));
    shuffleBtn.disabled = !v?.canShuffle;
    repeatBtn.hidden = !v?.canRepeat && v?.repeat == null;
    repeatBtn.classList.toggle("is-on", Boolean(v?.repeat && v.repeat !== "none"));
    swapIcon(repeatBtn, repeatIcon(v?.repeat));
    repeatBtn.setAttribute("aria-label", repeatLabel(v?.repeat));
    repeatBtn.dataset.tip = `${repeatLabel(v?.repeat)}|R`;
    repeatBtn.disabled = !v?.canRepeat;
    prevBtn.disabled = v ? v.canPrev === false : false;
    nextBtn.disabled = v ? v.canNext === false : false;
    paintArt();
    paintProgress();
  }

  function paintVolume() {
    const v = state.live.volume;
    if (!v) return;
    const level = volPending ?? v.level;
    if (!vol.dragging && volPending === null) vol.set(level);
    volVal.textContent = String(level);
    swapIcon(muteBtn, v.muted ? "volume-x" : level < 35 ? "volume-1" : "volume-2");
    muteBtn.classList.toggle("is-on", Boolean(v.muted));
    volume.classList.toggle("is-muted", Boolean(v.muted));
  }

  function toggleFs() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
  }
  const onFs = () => {
    if (fsBtn.tagName === "BUTTON") fsBtn.replaceChildren(icon(document.fullscreenElement ? "minimize" : "maximize"));
  };
  document.addEventListener("fullscreenchange", onFs);

  let idleT = 0;
  const wake = () => {
    root.classList.remove("is-idle");
    clearTimeout(idleT);
    if (finePointer()) idleT = setTimeout(() => root.classList.add("is-idle"), 4000);
  };

  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || topDialog() !== ctrl.el) return;
    const inControl = e.target.closest?.("button, .slider, .seek");
    const v = mediaView();
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    let handled = true;
    if (k === " " || k === "k") {
      if (inControl && k === " ") return;
      press(playBtn, "playpause");
    } else if (k === "ArrowRight" || k === "ArrowLeft") {
      if (inControl?.matches?.(".slider, .seek")) return;
      const fwd = k === "ArrowRight";
      if (e.shiftKey || !v?.canSeek) press(fwd ? nextBtn : prevBtn, fwd ? "next" : "prev");
      else mediaCmd("seek", { position: Math.round(clamp(mediaPosition(v) + (fwd ? 10 : -10), 0, v.duration || 0)) });
    } else if (k === "n") press(nextBtn, "next");
    else if (k === "p") press(prevBtn, "prev");
    else if (k === "ArrowUp" || k === "ArrowDown") {
      if (inControl?.matches?.(".slider")) return;
      const level = clamp((state.live.volume?.level ?? 50) + (k === "ArrowUp" ? 5 : -5), 0, 100);
      vol.set(level);
      volVal.textContent = String(level);
      setVolume(level);
    } else if (k === "m") toggleMute();
    else if (k === "s" && !shuffleBtn.disabled) press(shuffleBtn, "shuffle");
    else if (k === "r" && !repeatBtn.disabled) press(repeatBtn, "repeat");
    else if (k === "f" && document.fullscreenEnabled) toggleFs();
    else handled = false;
    if (handled) {
      e.preventDefault();
      wake();
    }
  }

  let freeScreen = () => {};

  let stoppedT = 0;
  const watchStop = () => {
    if (!auto) return;
    const playing = mediaView()?.playing;
    if (playing) {
      clearTimeout(stoppedT);
      stoppedT = 0;
    } else if (!stoppedT) stoppedT = setTimeout(() => ctrl.close(), 30000);
  };

  const offs = [
    on("live:media", () => {
      paint();
      watchStop();
    }),
    on("live:art", paintArt),
    on("live:volume", paintVolume),
    on("live:timers", paintSleep),
  ];
  const tickT = setInterval(() => {
    paintProgress();
    paintSleep();
  }, 500);

  const ctrl = openDialog({
    ariaLabel: tr("Odtwarzacz"),
    variant: isNarrow() ? "page" : "center",
    flush: true,
    instant,
    className: "player-dlg",
    body: root,
    onClose: () => {
      offs.forEach((f) => f());
      viz.destroy();
      clearInterval(tickT);
      clearTimeout(idleT);
      clearTimeout(stoppedT);
      clearTimeout(volT);
      document.removeEventListener("fullscreenchange", onFs);
      freeScreen();
      open = null;
    },
  });
  ctrl.el.addEventListener("keydown", onKey);
  root.addEventListener("pointermove", wake, { passive: true });
  root.addEventListener("pointerdown", wake, { passive: true });
  open = ctrl;
  paint();
  paintVolume();
  paintSleep();
  onFs();
  wake();
  watchStop();
  freeScreen = keepScreenOn();
  requestAnimationFrame(() => playBtn.focus({ preventScroll: true }));
  return ctrl;
}
