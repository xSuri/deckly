import { reduceMotion, EASE } from "../utils.js";

const state = new WeakMap();
const FAST_MS = 180;
const DUR = 420;

const numeric = (s) => {
  const m = String(s).replace(/\s/g, "").replace(",", ".").match(/-?\d+(\.\d+)?/g);
  return m ? Number(m.join("")) : NaN;
};

function plain(el, text) {
  el.classList.add("roll");
  const slots = [...text].map((ch) => {
    const slot = document.createElement("span");
    slot.className = /\d/.test(ch) ? "rd" : "rc";
    const inner = document.createElement("span");
    inner.textContent = ch;
    slot.append(inner);
    return slot;
  });
  el.replaceChildren(...slots);
}

export function rollText(el, text) {
  if (!el) return;
  text = String(text);
  const prev = state.get(el);
  const now = performance.now();
  const intact = prev && el.childElementCount === prev.text.length && el.textContent.length >= prev.text.length;
  if (prev && intact && prev.text === text) return;
  state.set(el, { text, t: now });
  const animated = prev && intact && now - prev.t > FAST_MS && prev.text.length === text.length && !reduceMotion() && document.visibilityState === "visible" && el.isConnected;
  if (!animated) {
    plain(el, text);
    return;
  }
  const a = numeric(text);
  const b = numeric(prev.text);
  const dir = Number.isFinite(a) && Number.isFinite(b) && a < b ? -1 : 1;
  const slots = el.children;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (prev.text[i] === ch) continue;
    const slot = slots[i];
    const isDigit = /\d/.test(ch);
    slot.className = isDigit ? "rd" : "rc";
    for (const old of [...slot.children].slice(0, -1)) old.remove();
    const out = slot.lastElementChild;
    const inn = document.createElement("span");
    inn.textContent = ch;
    if (!isDigit || !out) {
      slot.replaceChildren(inn);
      continue;
    }
    out.setAttribute("aria-hidden", "true");
    out.classList.add("rd-out");
    slot.append(inn);
    const dist = 100 * dir;
    out.animate([{ transform: "translateY(0)", opacity: 1 }, { transform: `translateY(${-dist}%)`, opacity: 0 }], { duration: DUR, easing: EASE.out, fill: "forwards" })
      .finished.catch(() => {})
      .then(() => out.remove());
    inn.animate([{ transform: `translateY(${dist}%)`, opacity: 0 }, { transform: "translateY(0)", opacity: 1 }], { duration: DUR, easing: EASE.out });
  }
}
