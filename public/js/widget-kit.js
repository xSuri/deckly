import { h, icon, haptic } from "./utils.js";

const tickers = new Set();
let tickTimer = null;
export function onTick(fn) {
  tickers.add(fn);
  if (!tickTimer) {
    const loop = () => {
      tickTimer = setTimeout(loop, 1000 - (Date.now() % 1000) + 5);
      if (document.hidden) return;
      for (const f of tickers) {
        try {
          f();
        } catch (err) {
          console.error(err);
        }
      }
    };
    tickTimer = setTimeout(loop, 1000 - (Date.now() % 1000) + 5);
  }
  return () => {
    tickers.delete(fn);
    if (!tickers.size) {
      clearTimeout(tickTimer);
      tickTimer = null;
    }
  };
}

export function sizeModes(el, pick, onChange) {
  let mode = "";
  const ro = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (!width || !height) return;
    const next = pick(width, height);
    if (next === mode) return;
    mode = next;
    el.dataset.mode = next;
    onChange?.(next);
  });
  ro.observe(el);
  return () => ro.disconnect();
}

export function expandBtn(label, onClick) {
  return h("button", { class: "w-expand", type: "button", "aria-label": label, "data-tip": label, onClick: (e) => {
    e.stopPropagation();
    haptic(8);
    onClick();
  } }, icon("maximize-2"));
}

export function cascadeIn(els) {
  let i = 0;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduced";
  for (const el of els) {
    if (!el || el.dataset.shown) continue;
    el.dataset.shown = "1";
    if (still) continue;
    el.style.setProperty("--i", String(Math.min(i++, 8)));
    el.classList.add("w-row-in");
    const done = (e) => {
      if (e.target !== el) return;
      el.classList.remove("w-row-in");
      el.removeEventListener("animationend", done);
    };
    el.addEventListener("animationend", done);
  }
}
