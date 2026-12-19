import { h, icon, hasIcon, haptic, animate, EASE } from "./utils.js";
import { glyphFor, pageIconName } from "./glyphs.js";
import { toast } from "./ui/toast.js";
import { accentVar, validateAction, parseSize, canDo, COLORS, LIMITS, SHOT, RECORD, COPY, PASTE, FILES } from "./action-types.js";
import { byOs, onMac, onWindows } from "./platform.js";
import { tr } from "./i18n.js";

const B = (label, iconName, color, action, extra = {}) => ({ label, icon: iconName, color, action, ...extra });

const keys = (...combo) => ({ type: "hotkey", combo });
const MUTE_CALL = onMac ? keys("SHIFT", "WIN", "M") : keys("CTRL", "SHIFT", "M");

const ALL_PAGES = [
  {
    id: "streaming",
    name: tr("Streaming"),
    icon: "mic-vocal",
    color: "rose",
    desc: tr("Mikrofon, mikser, nagrywanie i zrzuty"),
    buttons: [
      B(tr("Mikser"), "audio-lines", "blue", { type: "widget", widget: "mixer" }, { size: "2x2" }),
      B(tr("Mikrofon"), "mic", "rose", { type: "audio", op: "mic", mode: "toggle" }),
      B(tr("Wycisz Discord"), "headphones", "violet", MUTE_CALL),
      RECORD && B(tr("Nagraj ekran"), "video", "rose", RECORD),
      B(tr("Zrzut ekranu"), "camera", "gold", byOs({ windows: keys("WIN", "PRINTSCREEN"), macos: keys("SHIFT", "WIN", "3"), other: SHOT })),
      (onWindows || onMac) && B(tr("Wycinek"), "scissors", "pink", SHOT),
      B("Discord", "message-circle", "violet", { type: "open", target: "discord:" }),
      B(tr("Przerwa 10 min"), "coffee", "orange", { type: "timer", minutes: 10, then: "none", label: tr("Przerwa") }),
      B(tr("Teraz odtwarzane"), "disc-3", "violet", { type: "widget", widget: "nowplaying" }, { size: "2x1" }),
    ],
  },
  {
    id: "office",
    name: tr("Biuro"),
    icon: "briefcase",
    color: "cyan",
    desc: tr("Skupienie, schowek, skróty i spotkania"),
    buttons: [
      B(tr("Zegar"), "clock", "cyan", { type: "widget", widget: "clock" }, { size: "2x1" }),
      B(tr("Skupienie"), "timer", "orange", { type: "widget", widget: "timer" }, { size: "2x1" }),
      B(tr("Kopiuj"), "copy", "gold", COPY),
      B(tr("Wklej"), "clipboard-paste", "gold", PASTE),
      onWindows && B(tr("Historia schowka"), "clipboard", "pink", keys("WIN", "V")),
      B(tr("Schowek z telefonu"), "smartphone", "lime", { type: "tool", tool: "clipboard" }),
      B(tr("Wycisz (Teams)"), "mic-off", "violet", MUTE_CALL),
      onWindows ? B(tr("Pokaż pulpit"), "monitor", "cyan", keys("WIN", "D")) : B(tr("Przegląd okien"), "layout-grid", "cyan", onMac ? keys("CTRL", "UP") : keys("WIN")),
      B(FILES.label, "folder-open", "gold", FILES.action),
      (onWindows || onMac) && B(tr("Kalkulator"), "calculator", "orange", { type: "open", target: onMac ? "app:Calculator" : "calc.exe" }),
      B(tr("Zablokuj"), "lock", "slate", { type: "system", key: "lock" }),
    ],
  },
  {
    id: "cinema",
    name: tr("Kino"),
    icon: "clapperboard",
    color: "violet",
    desc: tr("Sterowanie filmem z kanapy i wyłącznik czasowy"),
    buttons: [
      B(tr("Teraz odtwarzane"), "disc-3", "violet", { type: "widget", widget: "nowplaying" }, { size: "2x2" }),
      B(tr("Głośność"), "volume-2", "blue", { type: "widget", widget: "volume" }, { size: "2x1" }),
      B(tr("Pełny ekran"), "maximize", "cyan", onMac ? keys("CTRL", "WIN", "F") : keys("F11")),
      B(tr("Spacja"), "circle-play", "violet", { type: "hotkey", combo: ["SPACE"] }),
      B(tr("Do tyłu"), "rewind", "slate", { type: "hotkey", combo: ["LEFT"] }),
      B(tr("Do przodu"), "fast-forward", "slate", { type: "hotkey", combo: ["RIGHT"] }),
      B(tr("Słuchawki / głośniki"), "headphones", "blue", { type: "audio", op: "cycle" }),
      B(tr("Wyłącznik 45 min"), "moon-star", "violet", { type: "timer", minutes: 45, then: "pause", label: tr("Wyłącznik") }),
      B("Touchpad", "mouse-pointer-2", "cyan", { type: "tool", tool: "touchpad" }),
      B(tr("Wygaś ekran"), "monitor-off", "slate", { type: "system", key: "displayoff" }),
    ],
  },
  {
    id: "gaming",
    name: tr("Granie"),
    icon: "gamepad-2",
    color: "green",
    desc: onWindows ? tr("Wydajność, Game Bar, nagrania i czat głosowy") : tr("Wydajność, zrzuty i czat głosowy"),
    buttons: [
      B(tr("Wydajność"), "activity", "green", { type: "widget", widget: "stats" }, { size: "2x2" }),
      B(tr("Mikser"), "audio-lines", "blue", { type: "widget", widget: "mixer" }, { size: "2x2" }),
      onWindows && B("Game Bar", "gamepad-2", "green", keys("WIN", "G")),
      onWindows && B(tr("Ostatnie 30 s"), "video", "rose", keys("ALT", "WIN", "G")),
      onWindows ? B(tr("Zrzut gry"), "camera", "gold", keys("ALT", "WIN", "PRINTSCREEN")) : B(tr("Zrzut ekranu"), "camera", "gold", SHOT),
      B("Steam", "gamepad-2", "blue", { type: "open", target: "steam:" }),
      B("Discord", "message-circle", "violet", { type: "open", target: "discord:" }),
      B(tr("Mikrofon"), "mic", "rose", { type: "audio", op: "mic", mode: "toggle" }),
      B(tr("Słuchawki / głośniki"), "headphones", "cyan", { type: "audio", op: "cycle" }),
    ],
  },
];

export const PAGE_GALLERY = ALL_PAGES.map((p) => ({ ...p, buttons: p.buttons.filter((b) => b && canDo(b.action)) }));

function miniGrid(buttons) {
  const cells = buttons.slice(0, 12).map((b) => {
    const [w, hh] = parseSize(b.size);
    return h("span", {
      class: "gal-cell",
      style: { "--c": accentVar(b.color), gridColumn: `span ${Math.min(w, 2)}`, gridRow: `span ${Math.min(hh, 2)}` },
    });
  });
  return h("div", { class: "gal-mini", "aria-hidden": "true" }, cells);
}

export function galleryPicker({ onPick }) {
  const cards = PAGE_GALLERY.map((p, i) =>
    h(
      "button",
      {
        class: "gal-card fx-card",
        type: "button",
        style: { "--accent": accentVar(p.color), "--i": String(i) },
        "aria-label": tr`${p.name}: ${p.desc}, ${p.buttons.length} przycisków`,
        onClick: () => {
          haptic(12);
          onPick?.(p);
        },
      },
      miniGrid(p.buttons),
      h(
        "span",
        { class: "gal-meta" },
        h("span", { class: "gal-emoji", "aria-hidden": "true" }, icon(p.icon)),
        h("span", { class: "gal-text" }, h("span", { class: "gal-name", text: p.name }), h("span", { class: "gal-desc", text: p.desc }))
      ),
      h("span", { class: "gal-count", "aria-hidden": "true" }, icon("plus"), String(p.buttons.length))
    )
  );
  const el = h("div", { class: "gal", role: "list" }, cards);
  requestAnimationFrame(() =>
    cards.forEach((c, i) =>
      animate(c, [{ opacity: 0, transform: "translateY(10px) scale(0.98)" }, { opacity: 1, transform: "none" }], { duration: 360, delay: 40 + i * 45, easing: EASE.out, fill: "backwards" })
    )
  );
  return el;
}

const KIND = "deckly-page";
const OLD_KINDS = ["streamdeck-page"];
const FIELDS = ["label", "icon", "appIcon", "color", "size", "action", "confirm"];

function cleanButton(b) {
  const out = {};
  for (const k of FIELDS) if (b[k] !== undefined && b[k] !== "" && b[k] !== false) out[k] = structuredClone(b[k]);
  if (!out.icon && typeof b.emoji === "string") {
    const g = glyphFor(b.emoji);
    if (g) out.icon = g;
  }
  return out;
}

const fileName = (name) =>
  tr`strona-${String(name || "deck")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .replace(/[^\w-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase() || "deck"}.json`;

export function exportPage(page) {
  const data = {
    kind: KIND,
    version: 1,
    exported: new Date().toISOString(),
    page: {
      name: page.name,
      icon: pageIconName(page),
      color: page.color || "",
      buttons: page.buttons.filter((b) => b.action?.type !== "page").map(cleanButton),
    },
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: fileName(page.name), hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  const skipped = page.buttons.length - data.page.buttons.length;
  toast(tr`Wyeksportowano „${page.name}”`, {
    type: "ok",
    icon: "download",
    detail: skipped ? tr`Pominięto przejścia do innych stron (${skipped}).` : tr("Plik możesz wczytać na innym komputerze z panelem."),
  });
}

export function parsePageData(data) {
  const src = data?.kind === KIND || OLD_KINDS.includes(data?.kind) ? data.page : data;
  if (!src || typeof src !== "object" || !Array.isArray(src.buttons)) throw new Error(tr("To nie jest plik strony panelu"));
  const name = String(src.name || tr("Zaimportowana")).trim().slice(0, 24) || tr("Zaimportowana");
  const icon = typeof src.icon === "string" && hasIcon(src.icon) ? src.icon : glyphFor(src.emoji) || "";
  const color = COLORS.some((c) => c.value === src.color) ? src.color : "";
  const buttons = [];
  let skipped = 0;
  for (const raw of src.buttons.slice(0, LIMITS.buttonsPerPage)) {
    if (!raw || typeof raw !== "object" || raw.action?.type === "page") {
      skipped += 1;
      continue;
    }
    const b = cleanButton(raw);
    b.label = String(b.label || "").slice(0, LIMITS.label);
    if (validateAction(b.action) !== true) {
      skipped += 1;
      continue;
    }
    buttons.push(b);
  }
  skipped += Math.max(0, src.buttons.length - LIMITS.buttonsPerPage);
  if (!buttons.length) throw new Error(tr("W pliku nie ma przycisków, które da się dodać"));
  return { name, icon, color, buttons, skipped };
}

export function importPageFile() {
  return new Promise((resolve) => {
    const input = h("input", { type: "file", accept: ".json,application/json", hidden: true });
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(v);
    };
    input.addEventListener("cancel", () => finish(null));
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return finish(null);
      if (file.size > 512 * 1024) {
        toast(tr("Plik jest za duży"), { type: "err", detail: tr("Strona panelu to najwyżej kilkaset kilobajtów.") });
        return finish(null);
      }
      try {
        finish(parsePageData(JSON.parse(await file.text())));
      } catch (err) {
        toast(tr("Nie udało się wczytać strony"), { type: "err", detail: err instanceof SyntaxError ? tr("To nie jest strona zapisana z panelu.") : err.message });
        finish(null);
      }
    });
    document.body.append(input);
    input.click();
  });
}
