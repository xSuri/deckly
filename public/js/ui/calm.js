const DELAY = 4000;
const watchers = new Set();

export const isCalm = () => document.documentElement.classList.contains("is-calm");

export function onCalm(fn) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

export function initCalm() {
  if (matchMedia("(pointer: coarse)").matches) return;
  const root = document.documentElement;
  let timer = 0;
  let lastMove = 0;
  const set = (on) => {
    if (isCalm() === on) return;
    root.classList.toggle("is-calm", on);
    for (const fn of watchers) fn(on);
  };
  const schedule = () => {
    clearTimeout(timer);
    if (document.hasFocus()) return set(false);
    timer = setTimeout(() => {
      if (!document.hasFocus() && Date.now() - lastMove >= DELAY - 50) set(true);
      else schedule();
    }, DELAY);
  };
  addEventListener("focus", schedule);
  addEventListener("blur", schedule);
  document.addEventListener("visibilitychange", schedule);
  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse") return;
      const now = Date.now();
      if (now - lastMove < 250 && !isCalm()) return;
      lastMove = now;
      set(false);
      schedule();
    },
    { passive: true }
  );
  schedule();
}
