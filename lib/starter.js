"use strict";

const { N } = require("./i18n");

const open = (label, icon, target) => ({ label: N(label), icon, action: { type: "open", target } });
const hotkey = (label, icon, combo) => ({ label: N(label), icon, action: { type: "hotkey", combo } });

const FILES = { linux: open("Pliki", "folder-open", "~"), macos: open("Finder", "folder-open", "app:Finder") };
const CLIPBOARD = { label: N("Schowek"), icon: "clipboard", action: { type: "tool", tool: "clipboard" } };
const TERMINAL = { label: N("Terminal"), icon: "square-terminal", action: { type: "terminal", shell: "auto", window: "tab" } };

const FIRST_APP = {
  b13: [open("Notatnik", "notebook-pen", ""), ["org.gnome.TextEditor", "org.gnome.gedit", "org.kde.kate", "org.kde.kwrite", "org.xfce.mousepad", "xed", "pluma", "featherpad"]],
  b14: [open("Kalkulator", "calculator", ""), ["org.gnome.Calculator", "org.kde.kcalc", "galculator", "mate-calc", "qalculate-gtk"]],
  b33: [open("Monitor systemu", "activity", ""), ["org.gnome.SystemMonitor", "net.nokyan.Resources", "org.kde.plasma-systemmonitor", "org.kde.ksysguard", "xfce4-taskmanager", "mate-system-monitor", "btop", "htop"]],
};

const SWAPS = {
  linux: {
    b12: FILES.linux,
    b15: TERMINAL,
    b16: hotkey("Zrzut ekranu", "scissors", ["PRINTSCREEN"]),
    b17: hotkey("Przegląd okien", "layout-grid", ["WIN"]),
    b32: CLIPBOARD,
    b37: null,
    "qa-snip": hotkey("Zrzut ekranu", "scissors", ["PRINTSCREEN"]),
    "qa-taskmgr": null,
  },
  macos: {
    b12: FILES.macos,
    b13: open("Notatnik", "notebook-pen", "app:TextEdit"),
    b14: open("Kalkulator", "calculator", "app:Calculator"),
    b15: TERMINAL,
    b16: hotkey("Zrzut ekranu", "scissors", ["SHIFT", "WIN", "4"]),
    b17: hotkey("Spotlight", "search", ["WIN", "SPACE"]),
    b30: hotkey("Przegląd okien", "monitor", ["CTRL", "UP"]),
    b31: hotkey("Przełącz okno", "app-window", ["WIN", "TAB"]),
    b32: CLIPBOARD,
    b33: open("Monitor systemu", "activity", "app:Activity Monitor"),
    b34: hotkey("Kopiuj", "copy", ["WIN", "C"]),
    b35: hotkey("Wklej", "clipboard-paste", ["WIN", "V"]),
    b36: hotkey("Zamknij okno", "x", ["WIN", "W"]),
    b37: hotkey("Nagraj ekran", "clapperboard", ["SHIFT", "WIN", "5"]),
    "qa-snip": hotkey("Zrzut ekranu", "scissors", ["SHIFT", "WIN", "4"]),
    "qa-taskmgr": open("Monitor systemu", "activity", "app:Activity Monitor"),
  },
};

const NEEDS = {
  b8: ["spotify"],
  "qa-audio": ["admin"],
  "qa-docker": ["docker", "admin"],
  "qa-wsl": ["wsl"],
  "qa-perf": ["plans"],
  "qa-balanced": ["plans"],
  "qa-fan-quiet": ["admin"],
  "qa-fan-full": ["admin"],
  "qa-fan-auto": ["admin"],
};

const STARTER_TEXTS = [...new Set([...Object.values(SWAPS).flatMap((s) => Object.values(s)), ...Object.values(FIRST_APP).map(([b]) => b)].filter(Boolean).map((b) => b.label))];

function works(action, can) {
  if (action?.type === "system") return can.system.includes(action.key);
  if (action?.type === "fans") return can.fans;
  return true;
}

function onlyWorking(buttons, { id, extras }) {
  if (!extras) return buttons;
  return buttons
    .filter((b) => (NEEDS[b.id] || []).every((name) => extras.includes(name)) && !(id === "windows" && b.id === "b37"))
    .map((b) => (id === "windows" && b.id === "b15" && !extras.includes("terminal") ? { ...b, ...TERMINAL } : b));
}

const adaptButtons = (buttons, computer) => onlyWorking(forSystem(buttons, computer), computer);

function forSystem(buttons, { id, can, has = () => false }) {
  if (id === "windows") return buttons;
  const swaps = SWAPS[id] || SWAPS.linux;
  return buttons
    .map((b) => {
      if (id === "linux" && FIRST_APP[b.id]) {
        const [base, ids] = FIRST_APP[b.id];
        const found = ids.find(has);
        return found ? { ...b, ...base, action: { type: "open", target: `app:${found}` } } : null;
      }
      const swap = swaps[b.id];
      return swap === null ? null : swap ? { ...b, ...swap } : b;
    })
    .filter((b) => b && works(b.action, can));
}

const adaptPages = (pages, computer) => pages.map((p) => ({ ...p, buttons: adaptButtons(p.buttons, computer) }));

module.exports = { adaptPages, adaptButtons, STARTER_TEXTS };
