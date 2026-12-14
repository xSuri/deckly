import { reduceMotion } from "../utils.js";

const TILE = ".tile:not(.tile--add), .vol-mute";
const BUTTON = "button, a[href], [role='button'], [role='tab'], [role='menuitem'], [role='menuitemradio'], summary, .seg-btn";
const MAX_MS = 1600;
const PRESS_ICONS = "[data-i='skip-forward'], [data-i='skip-back'], [data-i='fast-forward'], [data-i='rewind']";

function restart(el) {
  el.classList.remove("ico-go");
  void el.getBoundingClientRect();
  el.classList.add("ico-go");
  clearTimeout(el._icoT);
  el._icoT = setTimeout(() => el.classList.remove("ico-go"), MAX_MS);
}

export function playIcon(host) {
  if (!host || reduceMotion() || host.closest(".editing")) return;
  const el = host.matches(".vol-mute") ? host : host.querySelector(".tile-icon, .vol-mute, .w-title");
  if (el) restart(el);
}

function buttonIcon(btn) {
  if (btn.disabled || btn.getAttribute("aria-disabled") === "true") return null;
  const svg = btn.querySelector("svg.i");
  if (!svg || svg.closest(BUTTON) !== btn || svg.closest(".tile") !== btn.closest(".tile")) return null;
  if (getComputedStyle(svg).transform !== "none") return null;
  return svg;
}

export function playButtonIcon(btn) {
  if (!btn || reduceMotion() || btn.closest(".editing")) return;
  const svg = buttonIcon(btn);
  if (svg) restart(svg);
}

function hostFor(target) {
  if (!(target instanceof Element)) return null;
  const btn = target.closest(BUTTON);
  if (btn && !btn.matches(".tile, .vol-mute") && buttonIcon(btn)) return { btn };
  const tile = target.closest(TILE);
  return tile ? { tile } : null;
}

export function initIconFx() {
  document.addEventListener(
    "pointerover",
    (e) => {
      if (e.pointerType !== "mouse") return;
      const hit = hostFor(e.target);
      if (!hit) return;
      const host = hit.btn || hit.tile;
      if (e.relatedTarget instanceof Node && host.contains(e.relatedTarget)) return;
      hit.btn ? playButtonIcon(hit.btn) : playIcon(hit.tile);
    },
    { passive: true }
  );
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button > 0) return;
      const hit = hostFor(e.target);
      if (!hit?.btn) return;
      if (e.pointerType === "mouse" && !hit.btn.querySelector(":scope svg.i:is(" + PRESS_ICONS + ")")) return;
      playButtonIcon(hit.btn);
    },
    { passive: true }
  );
}
