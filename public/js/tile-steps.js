import { h, icon, clamp } from "./utils.js";
import { actionIcon } from "./action-types.js";

const SHOWN = 5;
const SLOT = 20;
const DONE_MS = 1300;
const FAILED_MS = 8000;
const FADE_MS = 260;

export function clearSteps(tile, { fade = false } = {}) {
  clearTimeout(tile._stepsT);
  tile.classList.remove("has-steps");
  const strip = tile.querySelector(".tile-steps");
  if (!strip) return;
  if (fade) tile._stepsT = setTimeout(() => strip.remove(), FADE_MS);
  else strip.remove();
}

function build(tile, steps, total) {
  tile.querySelector(".tile-steps")?.remove();
  const dots = Array.from({ length: total }, (_, i) => h("i", { class: "ts-step" }, icon(steps[i]?.action ? actionIcon(steps[i].action) : "circle-dot")));
  const strip = h(
    "span",
    { class: "tile-steps", "aria-hidden": "true", dataset: { total: String(total) }, style: { width: `${Math.min(total, SHOWN) * SLOT}px` } },
    h("span", { class: "ts-row" }, dots)
  );
  tile.append(strip);
  void strip.offsetWidth;
  return strip;
}

export function showStep(tile, steps, { step, total, failed = false }) {
  clearTimeout(tile._stepsT);
  let strip = tile.querySelector(".tile-steps");
  if (strip?.dataset.total !== String(total)) strip = build(tile, steps, total);
  const row = strip.firstChild;
  [...row.children].forEach((dot, i) => {
    dot.dataset.s = i < step ? "done" : i > step ? "todo" : failed ? "failed" : "now";
  });
  row.style.transform = `translateX(${-SLOT * clamp(step - Math.floor(SHOWN / 2), 0, Math.max(0, total - SHOWN))}px)`;
  tile.classList.add("has-steps");
  if (failed || step >= total) tile._stepsT = setTimeout(() => clearSteps(tile, { fade: true }), failed ? FAILED_MS : DONE_MS);
}
