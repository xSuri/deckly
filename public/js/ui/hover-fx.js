export const FX_SELECTOR = [
  ".fx",
  ".btn",
  ".icon-btn",
  ".chip",
  ".w-expand",
  ".vol-mute",
  ".np-btn",
  ".np-app",
  ".pl-btn",
  ".pl-src",
  ".toast-action",
  ".cal-nav",
  ".key",
  ".sys-chip",
  ".tile:not(.tile--widget)",
  ".ap-item",
  ".tcard",
  ".tpl",
  "button.list-item",
  ".toggle-row",
  ".fx-card",
  ".tp-mbtn",
  ".tour-card .btn",
].join(", ");

const MAX_CHAIN = 3;

function fxChain(start) {
  const out = [];
  let n = start instanceof Element ? start.closest(FX_SELECTOR) : null;
  while (n && out.length < MAX_CHAIN) {
    out.push(n);
    n = n.parentElement ? n.parentElement.closest(FX_SELECTOR) : null;
  }
  return out;
}

function place(list, x, y) {
  for (const el of list) {
    const r = el.getBoundingClientRect();
    const sx = el.offsetWidth ? r.width / el.offsetWidth : 1;
    const sy = el.offsetHeight ? r.height / el.offsetHeight : 1;
    el.style.setProperty("--gx", `${Math.round((x - r.left) / (sx || 1))}px`);
    el.style.setProperty("--gy", `${Math.round((y - r.top) / (sy || 1))}px`);
  }
}

let started = false;

export function initHoverFx() {
  if (started) return;
  started = true;

  document.addEventListener("touchstart", () => {}, { passive: true });

  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType === "mouse") return;
      place(fxChain(e.target), e.clientX, e.clientY);
    },
    { passive: true, capture: true }
  );

  let target = null;
  let chain = [];
  let x = -1;
  let y = -1;
  let raf = 0;
  const flush = () => {
    raf = 0;
    place(chain, x, y);
  };
  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse") return;
      x = e.clientX;
      y = e.clientY;
      if (e.target !== target) {
        target = e.target;
        chain = fxChain(target);
        cancelAnimationFrame(raf);
        raf = 0;
        place(chain, x, y);
        return;
      }
      if (chain.length && !raf) raf = requestAnimationFrame(flush);
    },
    { passive: true }
  );
  window.addEventListener(
    "scroll",
    () => {
      if (x < 0 || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        target = null;
        chain = fxChain(document.elementFromPoint(x, y));
        place(chain, x, y);
      });
    },
    { passive: true, capture: true }
  );
}
