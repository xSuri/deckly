import { h, icon, animate, EASE, isNarrow } from "../utils.js";
import { openDialog, topDialog } from "./dialog.js";

let current = null;

function swallowClick() {
  const ac = new AbortController();
  const opt = { capture: true, signal: ac.signal };
  const end = () => ac.abort();
  addEventListener(
    "click",
    (e) => {
      e.stopPropagation();
      e.preventDefault();
      end();
    },
    opt
  );
  addEventListener("pointerup", () => setTimeout(end, 400), opt);
  addEventListener("pointercancel", end, opt);
  setTimeout(end, 5000);
}

export function openPopover(opts) {
  const { anchor, title = "", sheetOnMobile = true, className = "", onClose, matchWidth = false, width } = opts;
  if (anchor && current && !current.isSheet && current.anchor === anchor) {
    const open = current;
    open.close();
    return open;
  }
  current?.close();

  if (sheetOnMobile && isNarrow()) {
    const ctrl = {
      isSheet: true,
      el: null,
      close: () => dlg.close(),
      reposition() {},
    };
    const dlg = openDialog({
      title,
      size: "sm",
      variant: "sheet",
      flush: true,
      className: `pop-sheet ${className}`,
      body: () => (typeof opts.content === "function" ? opts.content(ctrl) : opts.content),
      onClose: () => {
        if (current === ctrl) current = null;
        anchor?.setAttribute?.("aria-expanded", "false");
        onClose?.();
      },
    });
    ctrl.el = dlg.body;
    current = ctrl;
    anchor?.setAttribute?.("aria-expanded", "true");
    return ctrl;
  }

  const el = h("div", { class: `pop ${className}`, role: "dialog", "aria-label": title || null });
  const ctrl = { isSheet: false, el, anchor, close, reposition };
  el.append(typeof opts.content === "function" ? opts.content(ctrl) : opts.content);
  const mount = topDialog() || document.body;
  mount.append(el);
  current = ctrl;
  anchor?.setAttribute?.("aria-expanded", "true");

  let closed = false;
  let flipped = false;

  function reposition() {
    const r = anchor.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (matchWidth) el.style.width = `${Math.max(r.width, 220)}px`;
    else if (width) el.style.width = `${width}px`;
    const pw = el.offsetWidth;
    const ph = el.offsetHeight;
    const below = vh - r.bottom - 12;
    const above = r.top - 12;
    flipped = ph > below && above > below;
    const maxH = Math.max(160, (flipped ? above : below) - 6);
    el.style.setProperty("--max-h", `${Math.min(420, maxH - 70)}px`);
    el.style.maxHeight = `${maxH}px`;
    const realH = Math.min(ph, maxH);
    let top = flipped ? r.top - realH - 6 : r.bottom + 6;
    let left = r.left;
    if (left + pw > vw - 8) left = Math.max(8, r.right - pw);
    left = Math.max(8, Math.min(left, vw - pw - 8));
    top = Math.max(8, top);
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    const ox = Math.round(r.left + r.width / 2 - left);
    el.style.setProperty("--origin", `${Math.max(0, Math.min(pw, ox))}px ${flipped ? "100%" : "0%"}`);
  }

  function onDown(e) {
    if (el.contains(e.target) || anchor?.contains(e.target)) return;
    e.stopPropagation();
    swallowClick();
    close();
  }
  function onKey(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      anchor?.focus?.();
    }
  }
  function onScroll(e) {
    if (el.contains(e.target)) return;
    reposition();
  }

  function close() {
    if (closed) return;
    closed = true;
    if (current === ctrl) current = null;
    anchor?.setAttribute?.("aria-expanded", "false");
    document.removeEventListener("pointerdown", onDown, true);
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", reposition);
    const a = animate(el, [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.97)" }], { duration: 110, easing: "ease-in" });
    Promise.resolve(a.finished).catch(() => {}).then(() => el.remove());
    onClose?.();
  }

  reposition();
  animate(
    el,
    [
      { opacity: 0, transform: `scale(0.96) translateY(${flipped ? 4 : -4}px)` },
      { opacity: 1, transform: "none" },
    ],
    { duration: 170, easing: EASE.out }
  );

  setTimeout(() => {
    if (closed) return;
    document.addEventListener("pointerdown", onDown, true);
  });
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", reposition);

  return ctrl;
}

export function openMenu(anchor, items, { title = "" } = {}) {
  return openPopover({
    anchor,
    title,
    className: "menu-pop",
    content: (ctrl) =>
      h(
        "div",
        { class: "menu", role: "menu" },
        items.filter(Boolean).map((it) => {
          if (it === "sep") return h("div", { class: "menu-sep", role: "separator" });
          if (it.head) return h("div", { class: "menu-head" }, it.head);
          return h(
            "button",
            {
              class: `menu-item${it.danger ? " danger" : ""}${it.checked ? " is-checked" : ""}`,
              type: "button",
              role: it.checked === undefined ? "menuitem" : "menuitemradio",
              "aria-checked": it.checked === undefined ? null : String(Boolean(it.checked)),
              onClick: () => {
                ctrl.close();
                it.onClick?.();
              },
            },
            [it.iconNode, h("span", { class: "menu-label", text: it.label }), it.checked ? h("span", { class: "menu-check", "aria-hidden": "true" }, icon("check")) : null].filter(Boolean)
          );
        })
      ),
  });
}
