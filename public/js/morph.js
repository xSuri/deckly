import { h, EASE, reduceMotion, richMotion } from "./utils.js";

let running = null;
let sliding = null;

const SIDE = { duration: 420, easing: EASE.drawer, id: "side" };

function sidePieces() {
  const grid = [...document.querySelectorAll(".grid > .tile")];
  return [...document.querySelectorAll(".top-actions > *, .page-head > *"), ...(grid.length <= 80 ? grid : [])];
}

const onScreen = (r) => r.width > 0 && r.bottom > 0 && r.top < innerHeight;

function sideGhost(side, box) {
  const ghost = side.cloneNode(true);
  for (const el of ghost.querySelectorAll("[id]")) el.removeAttribute("id");
  ghost.className = `side side-ghost${document.documentElement.dataset.side === "mini" ? " is-mini" : ""}`;
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  const zoom = side.currentCSSZoom || 1;
  Object.assign(ghost.style, { left: `${box.left / zoom}px`, width: `${side.offsetWidth}px` });
  return ghost;
}

function tileGhosts(grid, tiles) {
  if (!tiles.length) return null;
  const host = h("div", { class: "grid-ghost", "aria-hidden": "true" });
  host.inert = true;
  const base = grid.getBoundingClientRect();
  for (const [copy, a] of tiles) {
    copy.removeAttribute("data-id");
    Object.assign(copy.style, { left: `${a.left - base.left}px`, top: `${a.top - base.top}px`, width: `${a.width}px`, height: `${a.height}px` });
    host.append(copy);
  }
  grid.after(host);
  return host;
}

export function morphSide(change) {
  const side = document.querySelector(".side:not(.side-ghost)");
  if (reduceMotion() || running || !side?.offsetWidth) {
    sliding?.stop();
    return change();
  }
  const pieces = sidePieces();
  const first = new Map(pieces.map((el) => [el, el.getBoundingClientRect()]));
  const box = side.getBoundingClientRect();
  const edge = sliding ? sliding.edge() : box.right;
  const scroll = side.querySelector(".tabs--v")?.scrollTop || 0;
  sliding?.stop();
  const ghost = sideGhost(side, box);
  const from = side.offsetWidth;
  change();

  const zoom = side.currentCSSZoom || 1;
  const wide = side.offsetWidth >= from ? side : ghost;
  const moves = [];
  const jumps = [];
  for (const el of pieces) {
    const a = first.get(el);
    if (!el.isConnected || !a.width) continue;
    const b = el.getBoundingClientRect();
    if (!onScreen(a) && !onScreen(b)) continue;
    const tile = el.classList.contains("tile");
    const z = el.currentCSSZoom || 1;
    const k = tile && b.width ? a.width / b.width : 1;
    const dx = (tile ? a.left + a.width / 2 - b.left - b.width / 2 : a.left - b.left) / z;
    const dy = (tile ? a.top + a.height / 2 - b.top - b.height / 2 : a.top - b.top) / z;
    if (tile && Math.abs(dy) > Math.min(a.height, b.height) / 2) {
      jumps.push([el, a]);
      continue;
    }
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(k - 1) < 0.002) continue;
    moves.push([el, [{ transform: `translate(${dx}px, ${dy}px) scale(${k})` }, { transform: "none" }]]);
  }
  const end = side.getBoundingClientRect().right;
  side.after(ghost);
  if (scroll) ghost.querySelector(".tabs--v").scrollTop = scroll;
  const right = wide === side ? end : box.left + from * zoom;
  const x0 = (edge - right) / zoom;
  const x1 = (end - right) / zoom;
  const slide = (a, b) => [{ transform: `translateX(${a}px)` }, { transform: `translateX(${b}px)` }];
  side.classList.add("is-sliding", wide === side ? "is-sheet" : "is-under");
  ghost.classList.add(wide === ghost ? "is-sheet" : "is-under");
  moves.push([wide, slide(x0, x1)]);
  for (const el of wide.children) moves.push([el, slide(-x0, -x1)]);

  const list = moves.map(([el, frames]) => el.animate(frames, { ...SIDE, fill: "both" }));
  for (const el of ghost.children) list.push(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: "ease-out", fill: "both", id: "side" }));
  for (const el of side.children) list.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: "ease-out", fill: "both", id: "side" }));

  const left = tileGhosts(document.querySelector(".grid"), jumps.filter(([, a]) => onScreen(a)).map(([el, a]) => [el.cloneNode(true), a]));
  if (left) list.push(left.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: "ease-out", fill: "both", id: "side" }));
  for (const [el] of jumps) list.push(el.animate([{ opacity: 0, transform: "scale(0.96)" }, { opacity: 1, transform: "none" }], { duration: 300, delay: 90, easing: EASE.out, fill: "both", id: "side" }));

  const mine = {
    edge: () => wide.getBoundingClientRect().right,
    stop() {
      if (sliding !== mine) return;
      sliding = null;
      for (const a of list) a.cancel();
      ghost.remove();
      left?.remove();
      side.classList.remove("is-sliding", "is-sheet", "is-under");
    },
  };
  sliding = mine;
  Promise.allSettled(list.map((a) => a.finished)).then(mine.stop);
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
    if (to && to === ctrl.panel && !ctrl.sheet) ctrl.leave = (finish) => morphBack(to, fromEl, name, finish);
  });
  settle(running, [fromEl, () => to]);
  return null;
}

function settle(run, els) {
  run.finished
    .catch(() => {})
    .finally(() => {
      document.documentElement.classList.remove("vt-morph");
      for (const el of els) {
        const node = typeof el === "function" ? el() : el;
        if (node) node.style.viewTransitionName = "";
      }
      if (running === run) running = null;
    });
}

function morphBack(panel, fromEl, name, finish) {
  const id = fromEl.dataset.id;
  const home = fromEl.isConnected || !id ? fromEl : document.querySelector(`.grid .tile[data-id="${CSS.escape(id)}"]`);
  const box = home?.isConnected && home.getClientRects().length ? home.getBoundingClientRect() : null;
  if (!box || !onScreen(box) || !richMotion() || running) return false;
  document.documentElement.classList.add("vt-morph");
  panel.style.viewTransitionName = name;
  running = document.startViewTransition(() => {
    panel.style.viewTransitionName = "";
    finish();
    home.style.viewTransitionName = name;
  });
  settle(running, [home]);
  return true;
}
