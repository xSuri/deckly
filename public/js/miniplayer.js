import { h, icon, haptic, animate, EASE, swapIcon } from "./utils.js";
import { on, state } from "./state.js";
import { mediaView, mediaPosition, mediaCmd, currentArt } from "./media.js";
import { openPlayer } from "./player.js";
import { morphOpen } from "./morph.js";
import { onTick } from "./widget-kit.js";
import { seekBar } from "./ui/seek.js";
import { tr } from "./i18n.js";

export function createMiniPlayer(variant = "float") {
  const art = h("span", { class: "mp-art", "aria-hidden": "true" }, icon("music"));
  const title = h("b", { class: "mp-title" });
  const artist = h("span", { class: "mp-artist" });
  const seek = seekBar({ className: "mp-seek", onSeek: (p) => mediaCmd("seek", { position: p }), current: () => mediaPosition() });
  const open = h("button", { class: "mp-open", type: "button", "aria-label": tr("Otwórz odtwarzacz na pełnym ekranie") }, art, h("span", { class: "mp-meta" }, title, artist));
  const btn = (cls, iconName, label) => h("button", { class: `mp-btn fx ${cls}`, type: "button", "aria-label": label }, icon(iconName));
  const play = btn("mp-play", "play", tr("Odtwórz"));
  const next = btn("mp-next", "skip-forward", tr("Następny utwór"));
  const el = h("div", { class: `mp mp--${variant}${variant === "side" ? " fx-card" : ""}`, role: "region", "aria-label": tr("Teraz odtwarzane"), hidden: true }, open, play, next, seek.el);

  open.addEventListener("click", () => morphOpen(art, "np-art", ({ instant }) => openPlayer({ instant }), (ctrl) => ctrl.el.querySelector(".pl-art")));
  for (const [b, key] of [[play, "playpause"], [next, "next"]]) {
    b.addEventListener("click", () => {
      haptic(10);
      animate(b, [{ transform: "scale(0.86)" }, { transform: "scale(1)" }], { duration: 280, easing: EASE.spring });
      mediaCmd(key);
    });
  }

  let artKey = null;
  let lastTitle = "";
  function paintArt() {
    const a = currentArt();
    const key = a ? `${a.key}|${a.logo ? 1 : 0}` : "";
    if (key === artKey) return;
    artKey = key;
    art.classList.toggle("is-logo", Boolean(a?.logo));
    art.replaceChildren(a ? h("img", { alt: "", src: a.data, decoding: "async" }) : icon("music"));
  }
  function paintBar() {
    const v = mediaView();
    if (seek.dragging) return;
    seek.update(v?.active ? mediaPosition(v) : 0, v?.active ? v.duration || 0 : 0, Boolean(v?.canSeek));
  }
  function paint() {
    const v = mediaView();
    const active = Boolean(v?.active && (v.title || v.artist)) && (variant !== "float" || state.prefs.miniFloat !== false);
    const wasHidden = el.hidden;
    el.hidden = !active;
    document.documentElement.classList.toggle(`has-mp-${variant}`, active);
    if (!active) return;
    el.classList.toggle("is-playing", v.playing);
    swapIcon(play, v.playing ? "pause" : "play");
    play.setAttribute("aria-label", v.playing ? tr("Pauza") : tr("Odtwórz"));
    const t = v.title || tr("Bez tytułu");
    if (t !== lastTitle) {
      lastTitle = t;
      title.textContent = t;
      artist.textContent = v.artist || v.name || "";
      if (!wasHidden) animate(open.lastChild, [{ opacity: 0, transform: "translateY(5px)" }, { opacity: 1, transform: "none" }], { duration: 280, easing: EASE.out });
    }
    if (wasHidden) animate(el, [{ opacity: 0, transform: "translateY(12px) scale(0.98)" }, { opacity: 1, transform: "none" }], { duration: 360, easing: EASE.out });
    paintArt();
    paintBar();
  }

  paint();
  const offs = [on("live:media", paint), on("live:art", paintArt), on("prefs", ({ key }) => key === "miniFloat" && paint()), onTick(() => !el.hidden && paintBar())];
  return { el, destroy: () => offs.forEach((f) => f()) };
}
