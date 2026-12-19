import { h, icon, animate, EASE, flip, reduceMotion } from "../utils.js";
import { topDialog } from "./dialog.js";
import { tr } from "../i18n.js";

const MAX = 4;
let root = null;

function container() {
  if (!root) root = h("div", { class: "toasts", role: "region", "aria-label": tr("Powiadomienia"), "aria-live": "polite" });
  const mount = topDialog() || document.body;
  if (root.parentNode !== mount) mount.append(root);
  return root;
}

export function toast(message, opts = {}) {
  const { type = "ok", detail = "", duration = opts.action ? 5000 : type === "err" ? 4200 : 2600, action } = opts;
  const box = container();
  const iconName = opts.icon || (type === "ok" ? "check" : type === "err" ? "triangle-alert" : "info");

  const bar = action ? h("div", { class: "toast-bar" }) : null;
  const el = h(
    "div",
    { class: `toast ${type}`, role: type === "err" ? "alert" : "status" },
    h("div", { class: "toast-icon", "aria-hidden": "true" }, opts.emoji || icon(iconName)),
    h("div", { class: "toast-text" }, h("span", { text: message }), detail ? h("small", { text: detail }) : null),
    action
      ? h(
          "button",
          {
            class: "toast-action",
            type: "button",
            onClick: () => {
              action.onClick?.();
              dismiss();
            },
          },
          action.label
        )
      : null,
    bar
  );

  const siblings = [...box.children];
  flip(siblings, () => box.prepend(el), { duration: 260 });
  while (box.children.length > MAX) box.lastElementChild.remove();
  animate(el, [{ opacity: 0, transform: "translateY(14px) scale(0.97)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: EASE.out });

  let remaining = duration;
  let startedAt = performance.now();
  let timer = null;
  let paused = false;
  let barAnim = null;
  if (bar && !reduceMotion()) {
    barAnim = bar.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration, easing: "linear", fill: "forwards" });
  }
  const start = () => {
    startedAt = performance.now();
    timer = setTimeout(dismiss, remaining);
    barAnim?.play();
  };
  const pause = () => {
    if (paused) return;
    paused = true;
    clearTimeout(timer);
    remaining -= performance.now() - startedAt;
    barAnim?.pause();
  };
  const resume = () => {
    if (!paused) return;
    paused = false;
    start();
  };
  el.addEventListener("pointerenter", pause);
  el.addEventListener("pointerleave", resume);
  const onVis = () => (document.hidden ? pause() : resume());
  document.addEventListener("visibilitychange", onVis);

  let sx = 0;
  let st = 0;
  let dx = 0;
  let drag = false;
  el.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    drag = true;
    sx = e.clientX;
    st = performance.now();
    dx = 0;
    el.setPointerCapture(e.pointerId);
    pause();
  });
  el.addEventListener("pointermove", (e) => {
    if (!drag) return;
    dx = e.clientX - sx;
    el.style.transform = `translateX(${dx}px)`;
    el.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 260));
  });
  const end = () => {
    if (!drag) return;
    drag = false;
    const v = Math.abs(dx) / Math.max(1, performance.now() - st);
    if (Math.abs(dx) > 90 || (v > 0.45 && Math.abs(dx) > 16)) {
      dismiss(Math.sign(dx));
    } else {
      el.style.transform = "";
      el.style.opacity = "";
      resume();
    }
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);

  let gone = false;
  function dismiss(dir = 0) {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVis);
    const from = el.style.transform || "none";
    const to = dir ? `translateX(${dir * 120}%)` : "translateY(10px) scale(0.97)";
    const a = animate(el, [{ opacity: Number(el.style.opacity || 1), transform: from }, { opacity: 0, transform: to }], { duration: 180, easing: "ease-in" });
    Promise.resolve(a.finished)
      .catch(() => {})
      .then(() => {
        const rest = [...box.children].filter((c) => c !== el);
        flip(rest, () => el.remove(), { duration: 240 });
      });
  }

  start();
  return { dismiss };
}
