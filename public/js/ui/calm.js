const DELAY = 4000;

export function initCalm() {
  if (matchMedia("(pointer: coarse)").matches) return;
  const root = document.documentElement;
  let timer = 0;
  let lastMove = 0;
  const set = (on) => {
    if (root.classList.contains("is-calm") !== on) root.classList.toggle("is-calm", on);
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
      if (now - lastMove < 250 && !root.classList.contains("is-calm")) return;
      lastMove = now;
      set(false);
      schedule();
    },
    { passive: true }
  );
  schedule();
}
