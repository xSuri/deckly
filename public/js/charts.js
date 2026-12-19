import { h, setText } from "./utils.js";
import { showScrubTip, hideScrubTip } from "./ui/scrub-tip.js";
import { tr, locale } from "./i18n.js";

const NS = "http://www.w3.org/2000/svg";

export const loadColor = (v, base) => (v >= 90 ? "var(--rose)" : v >= 75 ? "var(--orange)" : base);

function sparkPath(values, max, w = 100, hgt = 30) {
  if (!values.length) return { line: "", area: "" };
  const n = Math.max(values.length, 2);
  const top = max > 0 ? max : 1;
  const pts = values.map((v, i) => [(i / (n - 1)) * w, hgt - (Math.max(0, Math.min(top, v || 0)) / top) * (hgt - 2) - 1]);
  if (pts.length === 1) pts.push([w, pts[0][1]]);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)} ${hgt} L${pts[0][0].toFixed(1)} ${hgt} Z`;
  return { line, area };
}

function agoText(t) {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 2) return tr("teraz");
  if (s < 60) return tr`${s} s temu`;
  const m = Math.floor(s / 60);
  if (m >= 60) return m % 60 ? tr`${Math.floor(m / 60)} godz. ${m % 60} min temu` : tr`${Math.floor(m / 60)} godz. temu`;
  return m < 10 && s % 60 ? tr`${m} min ${s % 60} s temu` : tr`${m} min temu`;
}

export function createSpark({ max = 100, points = 40, className = "", inspect = null } = {}) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", `spark ${className}`);
  svg.setAttribute("viewBox", "0 0 100 30");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const area = document.createElementNS(NS, "path");
  area.setAttribute("class", "area");
  const line = document.createElementNS(NS, "path");
  line.setAttribute("class", "line");
  svg.append(area, line);
  let lastKey = "";
  let shown = [];
  let top = 1;
  const look = inspect ? inspector(svg, () => ({ values: shown, top }), inspect) : null;
  return {
    el: svg,
    update(values) {
      const v = (values || []).slice(-points);
      const key = v.join(",");
      if (key === lastKey) return;
      lastKey = key;
      shown = v;
      top = max === "auto" ? Math.max(1, ...v) * 1.15 : max;
      const p = sparkPath(v, top);
      line.setAttribute("d", p.line);
      area.setAttribute("d", p.area);
      look?.refresh();
    },
  };
}

function inspector(svg, data, { format, label = "", times = null }) {
  const mk = (cls) => {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("class", cls);
    svg.append(p);
    return p;
  };
  const guide = mk("guide");
  const ring = mk("dot-ring");
  const dot = mk("dot");
  svg.classList.add("can-inspect");
  let px = null;
  let touchT = 0;

  function paint() {
    const { values, top } = data();
    const n = values.length;
    if (px == null || !n) return hide();
    const span = Math.max(n, 2) - 1;
    const i = Math.max(0, Math.min(n - 1, Math.round(px * span)));
    const v = values[i];
    const x = (i / span) * 100;
    const y = 30 - (Math.max(0, Math.min(top, v || 0)) / top) * 28 - 1;
    guide.setAttribute("d", `M${x.toFixed(2)} 0 V30`);
    const d = `M${x.toFixed(2)} ${y.toFixed(2)} h0.01`;
    ring.setAttribute("d", d);
    dot.setAttribute("d", d);
    svg.classList.add("is-inspect");
    const all = times?.() || [];
    const t = all[all.length - (n - i)];
    const when = Number.isFinite(t) ? agoText(t) : "";
    const r = svg.getBoundingClientRect();
    showScrubTip(svg, {
      x: r.left + (x / 100) * r.width,
      y: r.top + (y / 30) * r.height,
      anchorY: r.top + (y / 30) * r.height - 2,
      text: format(v),
      sub: [label, when].filter(Boolean).join(", "),
    });
  }
  function hide() {
    svg.classList.remove("is-inspect");
    hideScrubTip(svg);
  }
  const at = (e) => {
    const r = svg.getBoundingClientRect();
    return r.width ? Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) : null;
  };
  svg.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    px = at(e);
    paint();
  });
  svg.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "mouse") return;
    px = null;
    hide();
  });
  svg.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    px = at(e);
    paint();
    clearTimeout(touchT);
    touchT = setTimeout(() => {
      px = null;
      hide();
    }, 1800);
  });
  return { refresh: () => px != null && svg.isConnected && paint() };
}

export function createRing({ label = "", base = "var(--cyan)" } = {}) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 40 40");
  svg.setAttribute("aria-hidden", "true");
  for (const c of ["r-track", "r-val"]) {
    const circle = document.createElementNS(NS, "circle");
    circle.setAttribute("cx", "20");
    circle.setAttribute("cy", "20");
    circle.setAttribute("r", "16");
    circle.setAttribute("class", c);
    svg.append(circle);
  }
  const val = h("b", { text: "-" });
  const el = h("div", { class: "ring" }, svg, h("div", { class: "ring-text" }, val, h("small", { text: label })));
  let last = null;
  let color = "";
  return {
    el,
    set(v) {
      const ok = Number.isFinite(v);
      const p = ok ? Math.round(Math.max(0, Math.min(100, v))) : 0;
      if (p !== last) {
        last = p;
        svg.lastChild.style.strokeDashoffset = String(100.53 * (1 - p / 100));
      }
      const c = loadColor(p, base);
      if (c !== color) el.style.setProperty("--sc", (color = c));
      setText(val, ok ? `${p}%` : "-");
    },
  };
}

export function createBar({ base = "var(--cyan)", className = "" } = {}) {
  const fill = h("i");
  const el = h("div", { class: `bar ${className}`, "aria-hidden": "true" }, fill);
  let last = null;
  let color = "";
  return {
    el,
    set(v) {
      const p = Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
      const q = Math.round(p * 2) / 200;
      if (q !== last) fill.style.transform = `scaleX(${(last = q)})`;
      const c = loadColor(p, base);
      if (c !== color) el.style.setProperty("--sc", (color = c));
    },
  };
}

const nf1 = new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 });

export function fmtBytes(b) {
  if (!Number.isFinite(b) || b < 0) return "-";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) {
    b /= 1024;
    i += 1;
  }
  return `${(b >= 100 || i === 0 ? nf0 : nf1).format(b)} ${u[i]}`;
}

export const fmtRate = (b) => (Number.isFinite(b) ? `${fmtBytes(b)}/s` : "-");

export const fmtGB = (g) => (Number.isFinite(g) ? `${nf1.format(g)} GB` : "-");

const numFmts = new Map();
export const fmtNum = (n, digits = 0) => {
  if (!Number.isFinite(n)) return "-";
  let f = numFmts.get(digits);
  if (!f) numFmts.set(digits, (f = new Intl.NumberFormat(locale(), { maximumFractionDigits: digits })));
  return f.format(n);
};
