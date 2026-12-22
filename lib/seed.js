"use strict";

const { tr, relabeler } = require("./i18n");
const { adaptButtons, STARTER_TEXTS } = require("./starter");
const DEFAULTS = require("../config.default.json");

const QUICK = "quick-v1";

const B = (id, label, icon, color, action, extra = {}) => ({ id: `qa-${id}`, label, icon, color, size: "1x1", action, ...extra });

function quickPage(tr) {
  return {
    id: "p-szybkie-akcje",
    name: tr("Szybkie akcje"),
    icon: "zap",
    color: "cyan",
    buttons: [
      B("dns", tr("Wyczyść DNS"), "globe", "cyan", { type: "system", key: "dnsflush" }, { tray: true }),
      B("audio", tr("Napraw dźwięk"), "volume-2", "violet", { type: "system", key: "audiofix" }, { tray: true }),
      B("explorer", tr("Restart Eksploratora"), "refresh-cw", "blue", { type: "system", key: "explorer" }, { confirm: true }),
      B("wsl", tr("Zatrzymaj WSL"), "square-terminal", "orange", { type: "system", key: "wslstop" }, { confirm: true }),
      B("docker", tr("Restart Dockera"), "box", "blue", { type: "system", key: "dockerfix" }, { confirm: true }),
      B("perf", tr("Plan: wydajność"), "rocket", "rose", { type: "system", key: "power-high" }, { tray: true }),
      B("balanced", tr("Plan: zrównoważony"), "gauge", "green", { type: "system", key: "power-balanced" }, { tray: true }),
      B("fan-quiet", tr("Wentylatory: cicho"), "fan", "cyan", { type: "fans", profile: "quiet" }, { tray: true }),
      B("fan-full", tr("Wentylatory: pełne"), "fan", "rose", { type: "fans", profile: "full" }, { tray: true }),
      B("fan-auto", tr("Wentylatory: BIOS"), "fan", "slate", { type: "fans", profile: "auto" }, { tray: true }),
      B("snip", tr("Wycinek ekranu"), "scissors", "pink", { type: "hotkey", combo: ["SHIFT", "WIN", "S"] }),
      B("taskmgr", tr("Menedżer zadań"), "activity", "lime", { type: "hotkey", combo: ["CTRL", "SHIFT", "ESC"] }),
      B("lock", tr("Zablokuj"), "lock", "slate", { type: "system", key: "lock" }, { tray: true }),
      B("screen", tr("Wyłącz ekran"), "monitor-off", "slate", { type: "system", key: "displayoff" }, { tray: true }),
      B("bin", tr("Opróżnij kosz"), "trash-2", "orange", { type: "system", key: "emptybin" }, { confirm: true }),
    ],
  };
}

function quickAutomations(tr) {
  return [
    { id: "s-auto-cpu-hot", name: tr("Gorący procesor"), enabled: true, buttons: [], notify: tr("Procesor ma {temp}. Sprawdź, co go obciąża."), when: { mode: "temp", sensor: "cpu", above: 85 } },
    { id: "s-auto-gpu-hot", name: tr("Gorąca karta graficzna"), enabled: true, buttons: [], notify: tr("Karta graficzna ma {temp}."), when: { mode: "temp", sensor: "gpu", above: 83 } },
    { id: "s-auto-hot-fans", name: tr("Gorąco: pełne obroty"), enabled: false, buttons: ["qa-fan-full"], when: { mode: "temp", sensor: "cpu", above: 80 } },
    { id: "s-auto-idle-lock", name: tr("Przerwa: zablokuj komputer"), enabled: false, buttons: ["qa-lock"], when: { mode: "idle", minutes: 15 } },
    { id: "s-auto-boot-quiet", name: tr("Po starcie: cicho"), enabled: false, buttons: ["qa-fan-quiet"], when: { mode: "boot", delay: 1 } },
    { id: "s-auto-code-perf", name: tr("VS Code: plan wydajności"), enabled: false, buttons: ["qa-perf"], when: { mode: "app", app: "code" } },
    { id: "s-auto-evening", name: tr("Koniec dnia"), enabled: false, buttons: [], notify: tr("Czas kończyć na dziś. Zapisz pracę."), when: { mode: "daily", time: "23:00" } },
  ];
}

const SAME = { "qa-snip": "b16", "qa-taskmgr": "b33", "qa-lock": "b20", "qa-screen": "b21", "qa-bin": "b23" };

function joinSystem(pages, extra) {
  const ids = new Set(pages.flatMap((p) => p.buttons.map((b) => b.id)));
  const repeats = extra.filter((b) => ids.has(SAME[b.id]));
  const tray = new Set(repeats.filter((b) => b.tray).map((b) => SAME[b.id]));
  const fresh = extra.filter((b) => !repeats.includes(b));
  return pages.map((p) => ({ ...p, buttons: [...p.buttons.map((b) => (tray.has(b.id) ? { ...b, tray: true } : b)), ...(p.id === "p-system" ? fresh : [])] }));
}

function seed(cfg, computer = { id: "windows" }) {
  const done = Array.isArray(cfg?.settings?.seeded) ? cfg.settings.seeded : [];
  if (done.includes(QUICK) || !Array.isArray(cfg?.pages)) return null;
  const all = quickPage(tr);
  const page = { ...all, buttons: adaptButtons(all.buttons, computer).map((b) => ({ ...b, label: tr(b.label) })) };
  const joined = computer.extras && cfg.pages.some((p) => p.id === "p-system");
  const pages = joined ? joinSystem(cfg.pages, page.buttons) : cfg.pages.some((p) => p.id === page.id) ? cfg.pages : [...cfg.pages, page];
  const ids = new Set(pages.flatMap((p) => p.buttons.map((b) => b.id)));
  const have = new Set((cfg.schedules || []).map((s) => s.id));
  const pressing = (id) => (ids.has(id) ? id : SAME[id] || id);
  const extra = quickAutomations(tr).map((s) => ({ ...s, buttons: s.buttons.map(pressing) })).filter((s) => !have.has(s.id) && s.buttons.every((b) => ids.has(b)));
  return { ...cfg, pages, schedules: [...(cfg.schedules || []), ...extra], seededNow: QUICK };
}

const same = (text) => text;
const SEED_TEXTS = [
  ...new Set([
    "Start",
    ...STARTER_TEXTS,
    ...[...DEFAULTS.pages, quickPage(same)].flatMap((p) => [p.name, ...p.buttons.map((b) => b.label)]),
    ...quickAutomations(same).flatMap((s) => [s.name, s.notify].filter(Boolean)),
  ]),
];
const relabel = relabeler(SEED_TEXTS);

function relabelConfig(cfg) {
  return {
    ...cfg,
    pages: cfg.pages.map((p) => ({ ...p, name: relabel(p.name), buttons: p.buttons.map((b) => (b.label ? { ...b, label: relabel(b.label) } : b)) })),
    schedules: (cfg.schedules || []).map((s) => ({ ...s, name: relabel(s.name), ...(s.notify && { notify: relabel(s.notify) }) })),
  };
}

module.exports = { seed, relabelConfig, SEED_TEXTS, QUICK };
