import { reduceMotion } from "./utils.js";

let running = null;

export function morphOpen(fromEl, name, open, target) {
  const visible = fromEl?.isConnected && fromEl.getClientRects().length && fromEl.getBoundingClientRect().bottom > 0;
  if (!document.startViewTransition || reduceMotion() || !visible || running) return open({ instant: false });
  const root = document.documentElement;
  root.classList.add("vt-morph");
  fromEl.style.viewTransitionName = name;
  let ctrl = null;
  let to = null;
  running = document.startViewTransition(() => {
    fromEl.style.viewTransitionName = "";
    ctrl = open({ instant: true });
    to = ctrl && target(ctrl);
    if (to) to.style.viewTransitionName = name;
  });
  running.finished
    .catch(() => {})
    .finally(() => {
      root.classList.remove("vt-morph");
      if (to) to.style.viewTransitionName = "";
      fromEl.style.viewTransitionName = "";
      running = null;
    });
  return null;
}
