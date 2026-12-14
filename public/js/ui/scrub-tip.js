import { h, clamp } from "../utils.js";

let tip = null;
let box = null;
let main = null;
let note = null;
let owner = null;
let hideT = 0;

function ensure(mount) {
  if (!tip) {
    main = h("b");
    note = h("small");
    box = h("span", { class: "scrub-tip-in" }, main, note);
    tip = h("div", { class: "scrub-tip", "aria-hidden": "true" }, box);
  }
  if (tip.parentNode !== mount) mount.append(tip);
}

export function showScrubTip(el, { x, y, text, sub = "", vertical = false, tone = "", anchorY = null }) {
  clearTimeout(hideT);
  ensure(el.closest("dialog") || document.body);
  const fresh = owner !== el || !tip.classList.contains("show");
  owner = el;
  if (main.textContent !== text) main.textContent = text;
  if (note.textContent !== sub) note.textContent = sub;
  note.hidden = !sub;
  if (tone) tip.dataset.tone = tone;
  else delete tip.dataset.tone;

  const r = el.getBoundingClientRect();
  const w = box.offsetWidth;
  const hgt = box.offsetHeight;
  let px;
  let py;
  let place;
  if (vertical) {
    place = r.left - w - 14 > 6 ? "left" : "right";
    px = place === "left" ? r.left - 10 : r.right + 10;
    py = clamp(y, Math.max(r.top, hgt / 2 + 6), Math.min(r.bottom, innerHeight - hgt / 2 - 6));
  } else {
    const cy = Number.isFinite(anchorY) ? anchorY : r.top + r.height / 2;
    const gap = Number.isFinite(anchorY) ? 10 : 16;
    place = cy - gap - hgt > 6 ? "top" : "bottom";
    px = clamp(x, Math.max(r.left, w / 2 + 6), Math.min(r.right, innerWidth - w / 2 - 6));
    py = place === "top" ? cy - gap : cy + gap;
  }
  tip.dataset.place = place;
  tip.style.transform = `translate3d(${Math.round(px)}px, ${Math.round(py)}px, 0)`;
  if (fresh) {
    tip.classList.remove("show");
    void tip.offsetWidth;
  }
  tip.classList.add("show");
}

export function hideScrubTip(el, delay = 0) {
  if (!tip || (el && owner !== el)) return;
  clearTimeout(hideT);
  const go = () => {
    tip.classList.remove("show");
    owner = null;
  };
  if (delay) hideT = setTimeout(go, delay);
  else go();
}

export function hoverScrub(el, valueAt, { vertical = () => false, busy = () => false } = {}) {
  const move = (e) => {
    if (e.pointerType !== "mouse" || busy()) return;
    const v = valueAt(e);
    if (!v) return hideScrubTip(el);
    el.classList.add("is-hover");
    showScrubTip(el, { x: e.clientX, y: e.clientY, vertical: vertical(), ...v });
  };
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerenter", move);
  el.addEventListener("pointerleave", (e) => {
    if (busy()) return;
    el.classList.remove("is-hover");
    if (e.pointerType === "mouse") hideScrubTip(el);
  });
}
