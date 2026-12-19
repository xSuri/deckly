import { h } from "../utils.js";
import { parseSize, MAX_SPAN } from "../action-types.js";
import { tr } from "../i18n.js";

export function createSizePicker({ value = "1x1", cols = MAX_SPAN, onPick, onPreview } = {}) {
  let [w, hgt] = parseSize(value);
  let hover = null;
  const label = h("div", { class: "szp-label", "aria-live": "polite" });
  const cells = [];
  const grid = h("div", { class: "szp-grid", role: "grid", "aria-label": tr("Rozmiar kafelka"), tabindex: "0" });
  for (let y = 1; y <= MAX_SPAN; y += 1) {
    for (let x = 1; x <= MAX_SPAN; x += 1) {
      const c = h("span", { class: `szp-cell${x > cols ? " is-wide" : ""}`, dataset: { x: String(x), y: String(y) } });
      cells.push(c);
      grid.append(c);
    }
  }

  function paint() {
    const [pw, ph] = hover || [w, hgt];
    for (const c of cells) {
      const x = Number(c.dataset.x);
      const y = Number(c.dataset.y);
      c.classList.toggle("on", x <= pw && y <= ph);
      c.classList.toggle("cur", x === w && y === hgt);
    }
    const size = `${pw} × ${ph}`;
    label.textContent = pw > cols ? tr`${size} (na tym ekranie ${Math.min(pw, cols)} × ${Math.max(1, Math.round((ph * cols) / pw))})` : size;
    grid.setAttribute("aria-valuetext", tr`szerokość ${pw}, wysokość ${ph}`);
  }

  const cellFrom = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".szp-cell");
    return el && grid.contains(el) ? [Number(el.dataset.x), Number(el.dataset.y)] : null;
  };
  let pressing = false;
  grid.addEventListener("pointerdown", (e) => {
    const c = cellFrom(e);
    if (!c) return;
    pressing = true;
    grid.setPointerCapture(e.pointerId);
    hover = c;
    paint();
    onPreview?.(`${c[0]}x${c[1]}`);
  });
  grid.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" && !pressing) return;
    const c = cellFrom(e);
    if (!c || (hover && c[0] === hover[0] && c[1] === hover[1])) return;
    hover = c;
    paint();
    onPreview?.(`${c[0]}x${c[1]}`);
  });
  grid.addEventListener("pointerup", (e) => {
    if (!pressing) return;
    pressing = false;
    const c = cellFrom(e) || hover;
    if (!c) return;
    [w, hgt] = c;
    hover = null;
    paint();
    onPick?.(`${w}x${hgt}`);
  });
  grid.addEventListener("pointercancel", () => {
    pressing = false;
    hover = null;
    paint();
  });
  grid.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "mouse" || pressing) return;
    hover = null;
    paint();
    onPreview?.(`${w}x${hgt}`);
  });
  grid.addEventListener("keydown", (e) => {
    const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    if (d) {
      e.preventDefault();
      const [cw, ch] = hover || [w, hgt];
      hover = [Math.min(MAX_SPAN, Math.max(1, cw + d[0])), Math.min(MAX_SPAN, Math.max(1, ch + d[1]))];
      paint();
      onPreview?.(`${hover[0]}x${hover[1]}`);
    } else if ((e.key === "Enter" || e.key === " ") && hover) {
      e.preventDefault();
      [w, hgt] = hover;
      hover = null;
      paint();
      onPick?.(`${w}x${hgt}`);
    }
  });

  paint();
  const el = h("div", { class: "szp" }, grid, label);
  return {
    el,
    focus: () => grid.focus(),
    set(v) {
      [w, hgt] = parseSize(v);
      hover = null;
      paint();
    },
  };
}
