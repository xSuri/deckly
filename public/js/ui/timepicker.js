import { h, pad2, clamp, haptic } from "../utils.js";
import { tr } from "../i18n.js";

const ITEM = 44;

function wheelColumn({ values, index, onChange, label }) {
  const col = h("div", { class: "wheel-col", tabindex: "0", role: "spinbutton", "aria-label": label, "aria-valuemin": String(values[0]), "aria-valuemax": String(values[values.length - 1]) });
  const items = values.map((v, i) =>
    h("div", { class: "wheel-item", onClick: () => go(i, true) }, pad2(v))
  );
  col.append(...items);
  let current = index;
  let raf = 0;
  let settle = 0;

  function mark(i) {
    if (i === current) return;
    items[current]?.classList.remove("is-sel");
    current = i;
    items[i]?.classList.add("is-sel");
    col.setAttribute("aria-valuenow", String(values[i]));
    col.setAttribute("aria-valuetext", pad2(values[i]));
    haptic(3);
  }

  function go(i, smooth) {
    i = clamp(i, 0, values.length - 1);
    col.scrollTo({ top: i * ITEM, behavior: smooth ? "smooth" : "instant" });
    mark(i);
    onChange(values[i]);
  }

  col.addEventListener("scroll", () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => mark(clamp(Math.round(col.scrollTop / ITEM), 0, values.length - 1)));
    clearTimeout(settle);
    settle = setTimeout(() => onChange(values[current]), 120);
  }, { passive: true });

  col.addEventListener("keydown", (e) => {
    const map = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5 };
    if (e.key in map) {
      e.preventDefault();
      go(current + map[e.key], true);
    } else if (e.key === "Home") {
      e.preventDefault();
      go(0, true);
    } else if (e.key === "End") {
      e.preventDefault();
      go(values.length - 1, true);
    }
  });

  items[current]?.classList.add("is-sel");
  col.setAttribute("aria-valuenow", String(values[current]));

  return {
    col,
    sync(i = current) {
      items[current]?.classList.remove("is-sel");
      current = clamp(i, 0, values.length - 1);
      items[current]?.classList.add("is-sel");
      col.scrollTop = current * ITEM;
    },
  };
}

export function createTimeWheel({ value = "08:00", onChange, minuteStep = 1 } = {}) {
  let [hh, mm] = String(value).split(":").map((x) => parseInt(x, 10) || 0);
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const minutes = Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) => i * minuteStep);
  mm = minutes.reduce((best, m) => (Math.abs(m - mm) < Math.abs(best - mm) ? m : best), 0);

  const emit = () => onChange?.(`${pad2(hh)}:${pad2(mm)}`);
  const H = wheelColumn({ values: hours, index: hh, label: tr("Godzina"), onChange: (v) => { if (v !== hh) { hh = v; emit(); } } });
  const M = wheelColumn({ values: minutes, index: minutes.indexOf(mm), label: tr("Minuty"), onChange: (v) => { if (v !== mm) { mm = v; emit(); } } });

  const el = h("div", { class: "wheel" }, h("div", { class: "wheel-band", "aria-hidden": "true" }), H.col, h("span", { class: "wheel-colon", "aria-hidden": "true" }, ":"), M.col);

  const ro = new ResizeObserver(() => {
    if (!el.isConnected || !el.offsetHeight) return;
    H.sync(hh);
    M.sync(minutes.indexOf(mm));
    ro.disconnect();
  });
  ro.observe(el);

  return {
    el,
    get value() {
      return `${pad2(hh)}:${pad2(mm)}`;
    },
    set(v) {
      const [a, b] = String(v).split(":").map((x) => parseInt(x, 10) || 0);
      hh = a;
      mm = minutes.reduce((best, m) => (Math.abs(m - b) < Math.abs(best - b) ? m : best), 0);
      H.sync(hh);
      M.sync(minutes.indexOf(mm));
    },
    focus() {
      H.col.focus({ preventScroll: true });
    },
  };
}
