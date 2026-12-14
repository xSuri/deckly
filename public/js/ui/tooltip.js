import { h, clamp } from "../utils.js";

const DELAY = 480;
const INSTANT_WINDOW = 600;

let tip = null;
let timer = 0;
let pending = null;
let current = null;
let lastHide = -Infinity;

function show(target) {
  pending = null;
  if (!target.isConnected) return;
  const text = target.dataset.tip;
  if (!text) return;
  if (!tip) tip = h("div", { class: "tip", role: "tooltip" });
  const mount = target.closest("dialog") || document.body;
  if (tip.parentNode !== mount) mount.append(tip);
  const [label, kbd] = text.split("|");
  tip.replaceChildren(h("span", { text: label }), kbd ? h("kbd", { text: kbd }) : "");
  tip.classList.toggle("instant", performance.now() - lastHide < INSTANT_WINDOW);
  tip.classList.remove("show");
  tip.style.left = "0px";
  tip.style.top = "0px";
  const t = tip.getBoundingClientRect();
  const { left, top, place } = placeTip(target, t.width, t.height);
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
  tip.dataset.place = place;
  current = target;
  requestAnimationFrame(() => current === target && tip.classList.add("show"));
}

const GAP = 7;
const EDGE = 6;
const BIG_W = 220;
const BIG_H = 84;
let pointer = null;

function placeTip(target, w, hgt) {
  let r = target.getBoundingClientRect();
  const big = (r.width > BIG_W || r.height > BIG_H) && pointer && pointer.x >= r.left && pointer.x <= r.right && pointer.y >= r.top && pointer.y <= r.bottom;
  if (big) r = { left: pointer.x, right: pointer.x, width: 0, top: pointer.y - 4, bottom: pointer.y + 18, height: 22 };
  const W = innerWidth;
  const H = innerHeight;
  const want = target.dataset.tipPlace || "top";
  const room = {
    top: r.top - hgt - GAP >= EDGE,
    bottom: r.bottom + hgt + GAP <= H - EDGE,
    right: r.right + w + GAP <= W - EDGE,
    left: r.left - w - GAP >= EDGE,
  };
  const order = { top: ["top", "bottom", "right", "left"], bottom: ["bottom", "top", "right", "left"], right: ["right", "left", "top", "bottom"], left: ["left", "right", "top", "bottom"] }[want] || ["top", "bottom"];
  const place = order.find((p) => room[p]) || "top";
  let left;
  let top;
  if (place === "top" || place === "bottom") {
    left = r.left + r.width / 2 - w / 2;
    top = place === "top" ? r.top - hgt - GAP : r.bottom + GAP;
  } else {
    left = place === "right" ? r.right + GAP : r.left - w - GAP;
    top = r.top + r.height / 2 - hgt / 2;
  }
  return { left: Math.round(clamp(left, EDGE, Math.max(EDGE, W - w - EDGE))), top: Math.round(clamp(top, EDGE, Math.max(EDGE, H - hgt - EDGE))), place };
}

export function hideTip() {
  clearTimeout(timer);
  pending = null;
  if (current && tip?.classList.contains("show")) lastHide = performance.now();
  current = null;
  tip?.classList.remove("show");
}

function schedule(target, delay) {
  clearTimeout(timer);
  pending = target;
  const instant = performance.now() - lastHide < INSTANT_WINDOW || current;
  if (current) {
    lastHide = performance.now();
    current = null;
    tip?.classList.remove("show");
  }
  timer = setTimeout(() => show(target), instant ? 0 : delay);
}

let pressed = null;
let viaKeys = false;

export function initTooltips() {
  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType === "mouse") pointer = { x: e.clientX, y: e.clientY };
    },
    { passive: true, capture: true }
  );
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse") return;
    const t = e.target.closest?.("[data-tip]");
    if (t && (t === current || t === pending)) return;
    if (t && t === pressed) return;
    pressed = null;
    if (!t) return hideTip();
    schedule(t, Number(t.dataset.tipDelay) || DELAY);
  });
  document.addEventListener("pointerleave", hideTip);
  document.addEventListener(
    "pointerdown",
    (e) => {
      pressed = e.target.closest?.("[data-tip]") || null;
      viaKeys = false;
      hideTip();
    },
    true
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Tab" || e.key.startsWith("Arrow")) viaKeys = true;
      if (e.key !== "Tab") hideTip();
    },
    true
  );
  document.addEventListener("scroll", hideTip, true);
  window.addEventListener("blur", hideTip);
  document.addEventListener("focusin", (e) => {
    const t = e.target.closest?.("[data-tip]");
    if (t && viaKeys && t.matches(":focus-visible")) schedule(t, 250);
  });
  document.addEventListener("focusout", (e) => e.target === current || e.target === pending ? hideTip() : null);
}
