import { state, on, currentPage, resolvedTheme } from "./state.js";
import { mediaView } from "./media.js";

const cache = new Map();

const hue = (r, g, b) => {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (!d) return 0;
  let hh;
  if (max === r) hh = ((g - b) / d) % 6;
  else if (max === g) hh = (b - r) / d + 2;
  else hh = (r - g) / d + 4;
  return (hh * 60 + 360) % 360;
};

export function artPalette(src) {
  if (cache.has(src)) return cache.get(src);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      try {
        const S = 32;
        const c = document.createElement("canvas");
        c.width = c.height = S;
        const x = c.getContext("2d", { willReadFrequently: true });
        x.drawImage(img, 0, 0, S, S);
        const d = x.getImageData(0, 0, S, S).data;
        const bins = Array.from({ length: 12 }, () => ({ r: 0, g: 0, b: 0, w: 0 }));
        let all = { r: 0, g: 0, b: 0, w: 0 };
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max ? (max - min) / max : 0;
          const w = 0.05 + sat * sat * (max / 255);
          all = { r: all.r + r * w, g: all.g + g * w, b: all.b + b * w, w: all.w + w };
          if (sat < 0.18 || max < 40) continue;
          const bin = bins[Math.floor(hue(r, g, b) / 30) % 12];
          bin.r += r * w;
          bin.g += g * w;
          bin.b += b * w;
          bin.w += w;
        }
        const avg = (o) => [o.r / o.w, o.g / o.w, o.b / o.w].map(Math.round);
        const order = bins.map((o, i) => ({ o, i })).filter((x) => x.o.w > 0).sort((a, b) => b.o.w - a.o.w);
        if (!order.length) {
          const m = all.w ? avg(all) : null;
          return resolve(m ? { main: m, second: m.map((v) => Math.round(v * 0.6)) } : null);
        }
        const first = order[0];
        const far = order.find((x) => Math.min(Math.abs(x.i - first.i), 12 - Math.abs(x.i - first.i)) >= 2 && x.o.w > first.o.w * 0.12);
        const main = avg(first.o);
        resolve({ main, second: far ? avg(far.o) : main.map((v) => Math.round(v * 0.55)) });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
  cache.set(src, p);
  if (cache.size > 30) cache.delete(cache.keys().next().value);
  return p;
}

export const artColor = (src) => artPalette(src).then((p) => p?.main || null);

let layers = [];
let aurora = null;
let active = -1;
let shownKey = "";
let artPal = null;
let previewColor;

const rgba = (c, a) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;

function targetLook() {
  const light = resolvedTheme() === "light";
  const v = mediaView();
  if (state.prefs.artColor && artPal && v?.active && state.live.art?.key === artPal.key) {
    const k = light ? [0.26, 0.2, 0.1] : [0.34, 0.26, 0.12];
    return {
      key: `art:${artPal.key}:${light}`,
      vars: { "--a1": rgba(artPal.main, k[0]), "--a2": rgba(artPal.second, k[1]), "--a3": rgba(artPal.main, k[2]) },
    };
  }
  const color = previewColor !== undefined ? previewColor : currentPage()?.color || "";
  if (color) {
    const k = light ? [16, 11, 6] : [20, 14, 7];
    const mix = (p) => `color-mix(in oklab, var(--${color}) ${p}%, transparent)`;
    return { key: `page:${color}:${light}`, vars: { "--a1": mix(k[0]), "--a2": mix(k[1]), "--a3": mix(k[2]) } };
  }
  return { key: "", vars: null };
}

function paint() {
  if (!layers.length) return;
  const { key, vars } = targetLook();
  const pageColor = previewColor !== undefined ? previewColor : currentPage()?.color || "";
  const root = document.documentElement;
  if (pageColor) {
    root.style.setProperty("--page-c", `var(--${pageColor})`);
    root.dataset.pageColor = pageColor;
  } else {
    root.style.removeProperty("--page-c");
    delete root.dataset.pageColor;
  }
  if (key === shownKey) return;
  shownKey = key;
  if (!vars) {
    for (const l of layers) l.classList.remove("is-on");
    aurora.classList.remove("has-art");
    active = -1;
    return;
  }
  const next = (active + 1) % layers.length;
  const el = layers[next];
  for (const [k, val] of Object.entries(vars)) el.style.setProperty(k, val);
  layers.forEach((l, i) => l.classList.toggle("is-on", i === next));
  aurora.classList.toggle("has-art", key.startsWith("art:"));
  active = next;
}

async function onArt() {
  const a = state.live.art;
  if (!a?.data || a.logo || !state.prefs.artColor) {
    artPal = null;
    paint();
    return;
  }
  if (artPal?.key === a.key) return paint();
  const pal = await artPalette(a.data);
  if (state.live.art?.key !== a.key) return;
  artPal = pal ? { key: a.key, ...pal } : null;
  paint();
}

export function initAmbient() {
  aurora = document.querySelector(".aurora");
  layers = [...document.querySelectorAll(".aurora-art")];
  if (!aurora || !layers.length) return;
  on("live:art", onArt);
  on("live:media", paint);
  on("grid-rendered", paint);
  on("page-accent-preview", ({ color }) => {
    previewColor = color === null ? undefined : color;
    paint();
  });
  on("prefs", ({ key }) => {
    if (key === "artColor") onArt();
    if (key === "theme") {
      shownKey = "";
      paint();
    }
  });
  paint();
}
