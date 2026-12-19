import { h, icon, animate, EASE, isNarrow, finePointer, reduceMotion } from "../utils.js";
import { tr } from "../i18n.js";

const stack = [];

export const topDialog = () => stack[stack.length - 1] || null;
export const dialogOpen = () => stack.length > 0;

const UNDER_T = "translateY(10px) scale(0.94)";

let lastPress = null;
addEventListener("pointerdown", (e) => (lastPress = { x: e.clientX, y: e.clientY, t: performance.now() }), { capture: true, passive: true });
function openOrigin(panel, from) {
  let x;
  let y;
  if (lastPress && performance.now() - lastPress.t < 1000) ({ x, y } = lastPress);
  else if (from && from !== document.body && from.getBoundingClientRect) {
    const r = from.getBoundingClientRect();
    if (!r.width) return "";
    x = r.left + r.width / 2;
    y = r.top + r.height / 2;
  } else return "";
  const p = panel.getBoundingClientRect();
  return `${Math.round(x - p.left)}px ${Math.round(y - p.top)}px`;
}
const underAt = (p) => `translateY(${(10 * (1 - p)).toFixed(2)}px) scale(${(0.94 + 0.06 * p).toFixed(4)})`;
const BEHIND_X = -0.28;
const behindAt = (p) => `${(BEHIND_X * (1 - p) * innerWidth).toFixed(1)}px 0`;
const behindParts = () => {
  const top = topDialog()?.querySelector(":scope > .dlg-panel");
  if (top) return [top];
  const app = document.getElementById("app");
  return app ? [...app.children].filter((el) => el.getClientRects().length) : [];
};
const setTranslate = (els, t) => els.forEach((el) => (el.style.translate = t));
const animateTranslate = (els, from, to, opts) => els.map((el) => animate(el, [{ translate: from }, { translate: to }], opts));
const cancelAll = (anims) => anims.forEach((a) => a?.cancel());

function presentation(variant, size) {
  if (variant === "center") return "center";
  if (!isNarrow()) return "center";
  if (variant === "sheet") return "sheet";
  if (variant === "page") return "page";
  if (variant === "push") return "push";
  return size === "sm" ? "sheet" : "page";
}

export function openDialog(opts = {}) {
  const {
    title = "",
    subtitle = "",
    size = "md",
    variant = "auto",
    dismissible = true,
    className = "",
    onClose,
    initialFocus,
    flush = false,
    hideClose = false,
    instant = false,
  } = opts;

  const mode = presentation(variant, size);
  const sheet = mode !== "center";
  const push = mode === "push";
  const page = mode === "page" || push;
  const prevFocus = document.activeElement;
  let resolveClosed;
  const closed = new Promise((r) => (resolveClosed = r));
  let closing = false;
  let originAt = "";

  const scrim = h("div", { class: "dlg-scrim" });
  const body = h("div", { class: `dlg-body${flush ? " flush" : ""}` });
  const foot = h("footer", { class: "dlg-foot", hidden: true });
  const closeBtn = hideClose || push
    ? null
    : h("button", { class: "icon-btn plain dlg-x", type: "button", "aria-label": tr("Zamknij"), onClick: () => ctrl.close() }, icon("x"));

  const headIcon = opts.icon || opts.emoji ? h("div", { class: "dlg-icon", "aria-hidden": "true" }, opts.icon ? icon(opts.icon) : opts.emoji) : null;
  const titleId = `dlg-t-${Math.random().toString(36).slice(2, 8)}`;
  const titleEl = h("h2", { id: titleId, text: title });
  const subEl = h("p", { text: subtitle, hidden: !subtitle });
  const titles = h("div", { class: "dlg-titles" }, titleEl, subEl);
  let backBtn = null;
  let userBack = null;
  const head = title ? h("header", { class: "dlg-head" }, headIcon, titles, closeBtn) : null;

  const panel = h(
    "div",
    { class: "dlg-panel", tabindex: "-1", autofocus: true },
    h("div", { class: "dlg-grabber", "aria-hidden": "true" }),
    head,
    body,
    foot
  );

  const el = h(
    "dialog",
    {
      class: `dlg ${sheet ? "dlg--sheet" : "dlg--center"}${page ? " dlg--page" : ""}${push ? " dlg--push" : ""} dlg--${size} ${className}`,
      "aria-labelledby": title ? titleId : null,
      "aria-label": title ? null : opts.ariaLabel || tr("Okno"),
    },
    scrim,
    panel
  );

  const under = page && !push ? topDialog() : null;
  const underPanel = under?.querySelector(":scope > .dlg-panel") || null;
  const behind = push ? behindParts() : null;
  let behindAnims = [];

  const ctrl = {
    el,
    panel,
    body,
    foot,
    sheet,
    page,
    closed,
    close(result) {
      if (closing) return;
      closing = true;
      const i = stack.indexOf(el);
      if (i > -1) stack.splice(i, 1);
      if (!stack.length) document.documentElement.classList.remove("has-dialog");
      if (under) {
        underPanel.style.transform = "";
        underPanel.style.transition = "";
        under.classList.remove("is-under");
      }
      const cs = getComputedStyle(panel);
      const from = cs.transform === "none" ? "translateY(0)" : cs.transform;
      const r0 = cs.borderTopLeftRadius || "0px";
      if (page && !push) panel.classList.add("is-moving");
      if (behind?.length) {
        const at = getComputedStyle(behind[0]).translate;
        cancelAll(behindAnims);
        setTranslate(behind, "");
        behindAnims = reduceMotion() ? [] : animateTranslate(behind, !at || at === "none" ? behindAt(0) : at, "0px 0", { duration: 340, easing: EASE.drawer });
      }
      const out = instant && !sheet
        ? { finished: Promise.resolve() }
        : push
        ? animate(panel, [{ transform: from === "translateY(0)" ? "none" : from }, { transform: "translateX(100%)" }], { duration: 340, easing: EASE.drawer })
        : page
        ? animate(panel, [{ transform: from, borderRadius: `${r0} ${r0} 0 0` }, { borderRadius: PAGE_R, offset: 0.3 }, { transform: "translateY(100%)", borderRadius: PAGE_R }], { duration: 300, easing: EASE.drawer })
        : sheet
        ? animate(panel, [{ transform: from }, { transform: "translateY(calc(100% + 24px))" }], { duration: 240, easing: EASE.drawer })
        : (originAt && (panel.style.transformOrigin = originAt),
          animate(panel, [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: originAt ? "scale(0.94)" : "scale(0.97)" }], { duration: originAt ? 170 : 140, easing: "ease-in" }));
      if (!(instant && !sheet)) animate(scrim, [{ opacity: 1 }, { opacity: 0 }], { duration: sheet ? 260 : 160, fill: "forwards" });
      Promise.resolve(out.finished)
        .catch(() => {})
        .then(() => {
          const toasts = el.querySelector(":scope > .toasts");
          if (toasts) (topDialog() || document.body).append(toasts);
          el.close();
          el.remove();
          if (behind) {
            cancelAll(behindAnims);
            setTranslate(behind, "");
          }
          if (prevFocus && prevFocus.isConnected && typeof prevFocus.focus === "function") {
            prevFocus.focus({ preventScroll: true });
          }
          onClose?.(result);
          resolveClosed(result);
        });
    },
    setFooter(nodes) {
      foot.replaceChildren(...[].concat(nodes).filter(Boolean));
      foot.hidden = !foot.childElementCount;
    },
    setBody(nodes) {
      body.replaceChildren(...[].concat(nodes).filter(Boolean));
    },
    setTitle(t, sub = "") {
      titleEl.textContent = t;
      subEl.textContent = sub;
      subEl.hidden = !sub;
    },
    setBack(fn) {
      if (!head) return;
      userBack = fn || null;
      if (push) fn = fn || (() => ctrl.close());
      if (fn && !backBtn) {
        backBtn = h("button", { class: "icon-btn plain dlg-back", type: "button", "aria-label": tr("Wstecz"), onClick: () => backBtn.onBack?.() }, icon("chevron-left"));
        head.insertBefore(backBtn, titles);
      }
      if (backBtn) {
        backBtn.onBack = fn || null;
        backBtn.hidden = !fn;
        backBtn.setAttribute("aria-label", push && !userBack ? tr("Zamknij") : tr("Wstecz"));
      }
      if (headIcon) headIcon.hidden = Boolean(fn);
    },
    dragX: 0,
    _underProgress(p) {
      if (!under) return;
      if (p === null) {
        underPanel.style.transition = "";
        underPanel.style.transform = "";
        return;
      }
      underPanel.style.transition = "none";
      underPanel.style.transform = underAt(Math.max(0, Math.min(1, p)));
    },
  };

  const content = typeof opts.body === "function" ? opts.body(ctrl) : opts.body;
  if (content) body.append(...[].concat(content).filter(Boolean));
  const footer = typeof opts.footer === "function" ? opts.footer(ctrl) : opts.footer;
  if (footer) ctrl.setFooter(footer);

  el.addEventListener("cancel", (e) => {
    e.preventDefault();
    if (dismissible && topDialog() === el) ctrl.close();
  });
  scrim.addEventListener("click", () => dismissible && ctrl.close());

  let scrolled = false;
  panel.addEventListener(
    "scroll",
    (e) => {
      const s = (e.target.scrollTop || 0) > 2;
      if (s !== scrolled) panel.classList.toggle("is-scrolled", (scrolled = s));
    },
    { capture: true, passive: true }
  );

  document.body.append(el);
  stack.push(el);
  document.documentElement.classList.add("has-dialog");
  el.showModal();

  if (under) {
    underPanel.style.transform = "";
    under.classList.add("is-under");
  }
  if (push) ctrl.setBack(null);

  if (push) {
    if (!instant && !reduceMotion()) {
      animate(panel, [{ transform: "translateX(100%)" }, { transform: "none" }], { duration: 460, easing: EASE.drawer });
      behindAnims = animateTranslate(behind, "0px 0", behindAt(0), { duration: 460, easing: EASE.drawer, fill: "forwards" });
    } else setTranslate(behind, behindAt(0));
    if (dismissible) enableEdgeSwipe(ctrl, { behind, getBack: () => userBack, setBehind: (t) => { cancelAll(behindAnims); behindAnims = []; setTranslate(behind, t); } });
  } else if (sheet) {
    if (!instant) {
      if (page) {
        animate(panel, [{ transform: "translateY(100%)", borderRadius: PAGE_R }, { borderRadius: PAGE_R, offset: 0.7 }, { transform: "translateY(0)", borderRadius: "0px" }], { duration: 440, easing: EASE.drawer });
        queueMicrotask(() => revealBody(body));
      } else animate(panel, [{ transform: "translateY(calc(100% + 24px))" }, { transform: "translateY(0)" }], { duration: 400, easing: EASE.drawer });
    } else if (page) {
      animate(panel, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "linear" });
    }
    if (dismissible) enableSheetDrag(ctrl, [panel.querySelector(".dlg-grabber"), head].filter(Boolean));
  } else if (!instant) {
    originAt = reduceMotion() ? "" : openOrigin(panel, prevFocus);
    if (originAt) panel.style.transformOrigin = originAt;
    const a = animate(panel, [{ opacity: 0, transform: originAt ? "scale(0.9)" : "scale(0.96) translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: originAt ? 320 : 240, easing: EASE.out });
    Promise.resolve(a.finished).catch(() => {}).then(() => !closing && (panel.style.transformOrigin = ""));
  }
  if (!instant) animate(scrim, [{ opacity: 0 }, { opacity: 1 }], { duration: push ? 460 : page ? 320 : 200 });

  if (initialFocus && finePointer()) requestAnimationFrame(() => initialFocus.focus?.());

  return ctrl;
}

const PAGE_R = "28px 28px 0 0";

function revealBody(body) {
  if (!body || reduceMotion()) return;
  let items = [...body.children];
  for (let depth = 0; items.length === 1 && items[0].children.length && depth < 4; depth++) items = [...items[0].children];
  items.slice(0, 10).forEach((el, i) => {
    animate(el, [{ opacity: 0, transform: "translateY(18px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: 110 + i * 30, easing: EASE.out, fill: "backwards" });
  });
}

function enableEdgeSwipe(ctrl, { behind, getBack, setBehind }) {
  const { panel, body } = ctrl;
  const edge = h("div", { class: "dlg-edge", "aria-hidden": "true" });
  panel.append(edge);
  let g = null;
  edge.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || g) return;
    edge.setPointerCapture(e.pointerId);
    const back = getBack();
    g = { id: e.pointerId, x: e.clientX, t: performance.now(), dx: 0, back, el: back ? body : panel, w: panel.getBoundingClientRect().width || 1 };
    g.el.style.transition = "none";
  });
  edge.addEventListener("pointermove", (e) => {
    if (!g || e.pointerId !== g.id) return;
    g.dx = Math.max(0, e.clientX - g.x);
    g.el.style.transform = g.dx ? `translateX(${g.dx}px)` : "";
    if (!g.back && behind.length) setBehind(behindAt(g.dx / g.w));
  });
  const end = (e) => {
    if (!g || e.pointerId !== g.id) return;
    const { dx, w, el, back } = g;
    const v = dx / Math.max(1, performance.now() - g.t);
    g = null;
    el.style.transition = "";
    if (dx > w * 0.33 || (v > 0.45 && dx > 30)) {
      if (back) {
        ctrl.dragX = dx;
        el.style.transform = "";
        back();
      } else ctrl.close();
      return;
    }
    el.style.transform = "";
    if (behind.length && !back) setBehind(behindAt(0));
    if (dx && !reduceMotion()) {
      el.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], { duration: 300, easing: EASE.spring });
      if (!back) behind.forEach((b) => b.animate([{ translate: behindAt(dx / w) }, { translate: behindAt(0) }], { duration: 300, easing: EASE.spring }));
    }
  };
  edge.addEventListener("pointerup", end);
  edge.addEventListener("pointercancel", end);
}

function enableSheetDrag(ctrl, handles) {
  const { panel } = ctrl;
  let startY = 0;
  let startT = 0;
  let dy = 0;
  let h = 1;
  let active = false;
  let pointerId = null;

  const down = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest("button, input, textarea, .select, a")) return;
    if (active) return;
    active = true;
    pointerId = e.pointerId;
    startY = e.clientY;
    startT = performance.now();
    dy = 0;
    h = panel.getBoundingClientRect().height || 1;
    e.currentTarget.setPointerCapture(e.pointerId);
    panel.style.transition = "none";
  };
  const move = (e) => {
    if (!active || e.pointerId !== pointerId) return;
    const raw = e.clientY - startY;
    dy = raw < 0 ? -Math.sqrt(-raw) * 2 : raw;
    panel.style.transform = `translateY(${dy}px)`;
    panel.classList.toggle("is-moving", dy > 0);
    if (dy > 0) ctrl._underProgress(dy / h);
  };
  const up = (e) => {
    if (!active || e.pointerId !== pointerId) return;
    active = false;
    const velocity = dy / Math.max(1, performance.now() - startT);
    if (dy > h * 0.3 || (velocity > 0.5 && dy > 20)) {
      ctrl.close();
    } else if (dy !== 0) {
      const from = dy;
      panel.style.transform = "";
      ctrl._underProgress(null);
      if (!reduceMotion()) {
        panel.animate([{ transform: `translateY(${from}px)` }, { transform: "translateY(0)" }], { duration: 320, easing: EASE.spring })
          .finished.catch(() => {}).then(() => !active && panel.classList.remove("is-moving"));
      } else panel.classList.remove("is-moving");
    }
    panel.style.transition = "";
  };
  for (const hd of handles) {
    hd.addEventListener("pointerdown", down);
    hd.addEventListener("pointermove", move);
    hd.addEventListener("pointerup", up);
    hd.addEventListener("pointercancel", up);
  }
}

export function confirmDialog({ title = tr("Na pewno?"), message = "", confirmText = tr("Tak"), cancelText = tr("Anuluj"), danger = false, emoji, iconName } = {}) {
  let answer = false;
  const yes = h(
    "button",
    {
      class: `btn ${danger ? "btn-danger" : "btn-primary"} btn-block`,
      type: "button",
      onClick: () => {
        answer = true;
        ctrl.close(true);
      },
    },
    confirmText
  );
  const ctrl = openDialog({
    size: "sm",
    ariaLabel: title,
    body: h(
      "div",
      { class: "confirm-box", role: "alertdialog" },
      h("div", { class: `confirm-icon${danger ? " danger" : ""}`, "aria-hidden": "true" }, emoji || icon(iconName || (danger ? "triangle-alert" : "circle-help"))),
      h("h3", { text: title }),
      message ? h("p", { text: message }) : null
    ),
    footer: [h("button", { class: "btn btn-ghost btn-block", type: "button", onClick: () => ctrl.close(false) }, cancelText), yes],
  });
  ctrl.foot.style.flexWrap = "nowrap";
  if (finePointer()) requestAnimationFrame(() => yes.focus());
  return ctrl.closed.then(() => answer);
}
