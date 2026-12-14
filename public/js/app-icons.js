import { h, icon } from "./utils.js";
import { state } from "./state.js";
import { buttonIconName } from "./glyphs.js";

const cache = new Map();
const queue = [];
let active = 0;
const MAX_PARALLEL = 4;

function pump() {
  while (active < MAX_PARALLEL && queue.length) {
    const job = queue.shift();
    active += 1;
    job().finally(() => {
      active -= 1;
      pump();
    });
  }
}

export function loadAppIcon(src, size = 96) {
  const q = src.app ? `app=${encodeURIComponent(src.app)}` : `proc=${encodeURIComponent(src.proc || "")}`;
  const key = `${q}&s=${size}`;
  if (cache.has(key)) return cache.get(key);
  const p = new Promise((resolve) => {
    queue.push(async () => {
      try {
        const res = await fetch(`/api/appicon?${key}`, { headers: state.pin ? { "X-Pin": state.pin } : {} });
        if (!res.ok) {
          if (res.status === 401 || res.status === 429) cache.delete(key);
          return resolve(null);
        }
        resolve(URL.createObjectURL(await res.blob()));
      } catch {
        cache.delete(key);
        resolve(null);
      }
    });
    pump();
  });
  cache.set(key, p);
  return p;
}

const io =
  "IntersectionObserver" in window
    ? new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            io.unobserve(e.target);
            e.target._load?.();
            delete e.target._load;
          }
        },
        { rootMargin: "240px" }
      )
    : null;

export function appIconEl(src, { size = 96, fallback = "app-window", className = "" } = {}) {
  const el = h("span", { class: `app-ico ${className}`, "aria-hidden": "true" }, icon(fallback));
  const load = () =>
    loadAppIcon(src, size).then((url) => {
      if (!url) {
        el.classList.add("is-missing");
        return;
      }
      const img = h("img", { alt: "", src: url, decoding: "async", draggable: "false" });
      img.addEventListener("load", () => el.classList.add("is-loaded"), { once: true });
      el.replaceChildren(img);
    });
  if (io) {
    el._load = load;
    io.observe(el);
  } else load();
  return el;
}

export function tileIcon(b) {
  const a = b.action || {};
  if (b.appIcon) return appIconEl({ app: b.appIcon }, { size: 128, fallback: buttonIconName(b), className: "tile-icon is-app" });
  if (!b.icon && a.type === "media" && a.key === "playpause") return h("span", { class: "tile-icon plate pp", "aria-hidden": "true" }, icon("play"), icon("pause"));
  return h("span", { class: "tile-icon plate", "aria-hidden": "true" }, icon(buttonIconName(b)));
}

export function appIdFromTarget(target) {
  const m = /^shell:AppsFolder\\(.+)$/i.exec(String(target || ""));
  return m ? m[1] : "";
}
