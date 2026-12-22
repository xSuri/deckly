import { reduceMotion, richMotion } from "./utils.js";

let running = null;
let sliding = null;

export function morphSide(change) {
  const side = document.querySelector(".side");
  if (!document.startViewTransition || reduceMotion() || running || !side?.offsetWidth) return change();
  sliding?.skipTransition();
  const root = document.documentElement;
  const seen = (el) => {
    const r = el.getBoundingClientRect();
    return r.width && r.bottom > 0 && r.top < innerHeight;
  };
  const named = [[side, "side-panel"], [document.querySelector(".topbar"), "side-bar"], [document.querySelector(".page-head"), "side-head"]];
  [...document.querySelectorAll(".grid > .tile")].filter(seen).forEach((el, i) => named.push([el, `side-tile-${i}`]));
  const name = (on) => named.forEach(([el, key]) => el && (el.style.viewTransitionName = on ? key : ""));
  root.classList.add("vt-side");
  name(true);
  const mine = document.startViewTransition(change);
  sliding = mine;
  mine.ready.catch(() => {});
  mine.finished
    .catch(() => {})
    .finally(() => {
      if (sliding !== mine) return;
      sliding = null;
      name(false);
      root.classList.remove("vt-side");
    });
}

export function morphOpen(fromEl, name, open, target) {
  const visible = fromEl?.isConnected && fromEl.getClientRects().length && fromEl.getBoundingClientRect().bottom > 0;
  if (!document.startViewTransition || !richMotion() || !visible || running) return open({ instant: false });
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
