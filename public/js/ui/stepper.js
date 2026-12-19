import { h, icon, clamp, haptic, animate, EASE } from "../utils.js";
import { rollText } from "./roll.js";
import { tr } from "../i18n.js";

const HOLD_DELAY = 380;

export function holdRepeat(btn, onStep) {
  let timer = 0;
  const stop = () => clearTimeout(timer);
  btn.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || btn.disabled) return;
    e.preventDefault();
    onStep(1);
    let n = 0;
    const tick = (wait) => {
      timer = setTimeout(() => {
        n++;
        onStep(n > 10 ? 5 : 1);
        tick(Math.max(45, wait * 0.82));
      }, wait);
    };
    tick(HOLD_DELAY);
  });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) btn.addEventListener(ev, stop);
  btn.addEventListener("click", (e) => e.detail === 0 && onStep(1));
  return stop;
}

export function numberStepper({ value = 1, min = 1, max = 1440, step = 1, unit = "", label = tr("Wartość"), onChange } = {}) {
  let v = clamp(Math.round(value), min, max);
  const shown = h("span", { class: "nstep-val", "aria-hidden": "true" });
  const input = h("input", { class: "nstep-input", type: "number", inputmode: "numeric", min: String(min), max: String(max), step: String(step), value: String(v), "aria-label": label });
  const field = h("label", { class: "nstep-field" }, shown, input);
  const btn = (d) => h("button", { class: "icon-btn nstep-btn", type: "button", "aria-label": d > 0 ? tr("Więcej") : tr("Mniej"), dataset: { d: String(d) } }, icon(d > 0 ? "plus" : "minus"));
  const minus = btn(-1);
  const plus = btn(1);
  const el = h("div", { class: "nstep" }, minus, field, unit ? h("span", { class: "nstep-unit", text: unit }) : null, plus);

  function paint() {
    rollText(shown, String(v));
    if (document.activeElement !== input) input.value = String(v);
    minus.disabled = v <= min;
    plus.disabled = v >= max;
  }
  function set(n, { silent = false } = {}) {
    const next = clamp(Math.round(Number(n) || min), min, max);
    if (next === v) return false;
    v = next;
    paint();
    if (!silent) onChange?.(v);
    return true;
  }
  function bump(d, mult = 1) {
    if (set(v + d * step * mult)) haptic(5);
    else animate(field, [{ transform: "translateX(0)" }, { transform: `translateX(${d * 3}px)` }, { transform: "translateX(0)" }], { duration: 220, easing: EASE.out });
  }

  for (const b of [minus, plus]) holdRepeat(b, (mult) => bump(Number(b.dataset.d), step === 1 ? mult : 1));
  field.addEventListener(
    "wheel",
    (e) => {
      if (document.activeElement === input) return;
      e.preventDefault();
      bump(e.deltaY < 0 ? 1 : -1);
    },
    { passive: false }
  );
  input.addEventListener("input", () => {
    if (input.value === "") return;
    set(input.value);
  });
  input.addEventListener("blur", () => {
    input.value = String(v);
    paint();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") input.blur();
  });
  paint();
  return {
    el,
    get value() {
      return v;
    },
    set: (n, opts) => set(n, { silent: true, ...opts }),
  };
}
