"use strict";

const QUICK = "quick-v1";

const B = (id, label, icon, color, action, extra = {}) => ({ id: `qa-${id}`, label, icon, color, size: "1x1", action, ...extra });

function quickPage() {
  return {
    id: "p-szybkie-akcje",
    name: "Szybkie akcje",
    icon: "zap",
    color: "cyan",
    buttons: [
      B("dns", "Wyczyść DNS", "globe", "cyan", { type: "system", key: "dnsflush" }, { tray: true }),
      B("audio", "Napraw dźwięk", "volume-2", "violet", { type: "system", key: "audiofix" }, { tray: true }),
      B("explorer", "Restart Eksploratora", "refresh-cw", "blue", { type: "system", key: "explorer" }, { confirm: true }),
      B("wsl", "Zatrzymaj WSL", "square-terminal", "orange", { type: "system", key: "wslstop" }, { confirm: true }),
      B("docker", "Restart Dockera", "box", "blue", { type: "system", key: "dockerfix" }, { confirm: true }),
      B("perf", "Plan: wydajność", "rocket", "rose", { type: "system", key: "power-high" }, { tray: true }),
      B("balanced", "Plan: zrównoważony", "gauge", "green", { type: "system", key: "power-balanced" }, { tray: true }),
      B("fan-quiet", "Wentylatory: cicho", "fan", "cyan", { type: "fans", profile: "quiet" }, { tray: true }),
      B("fan-full", "Wentylatory: pełne", "fan", "rose", { type: "fans", profile: "full" }, { tray: true }),
      B("fan-auto", "Wentylatory: BIOS", "fan", "slate", { type: "fans", profile: "auto" }, { tray: true }),
      B("snip", "Wycinek ekranu", "scissors", "pink", { type: "hotkey", combo: ["SHIFT", "WIN", "S"] }),
      B("taskmgr", "Menedżer zadań", "activity", "lime", { type: "hotkey", combo: ["CTRL", "SHIFT", "ESC"] }),
      B("lock", "Zablokuj", "lock", "slate", { type: "system", key: "lock" }, { tray: true }),
      B("screen", "Wyłącz ekran", "monitor-off", "slate", { type: "system", key: "displayoff" }, { tray: true }),
      B("bin", "Opróżnij kosz", "trash-2", "orange", { type: "system", key: "emptybin" }, { confirm: true }),
    ],
  };
}

function quickAutomations() {
  return [
    { id: "s-auto-cpu-hot", name: "Gorący procesor", enabled: true, buttons: [], notify: "Procesor ma {temp}. Sprawdź, co go obciąża.", when: { mode: "temp", sensor: "cpu", above: 85 } },
    { id: "s-auto-gpu-hot", name: "Gorąca karta graficzna", enabled: true, buttons: [], notify: "Karta graficzna ma {temp}.", when: { mode: "temp", sensor: "gpu", above: 83 } },
    { id: "s-auto-hot-fans", name: "Gorąco: pełne obroty", enabled: false, buttons: ["qa-fan-full"], when: { mode: "temp", sensor: "cpu", above: 80 } },
    { id: "s-auto-idle-lock", name: "Przerwa: zablokuj komputer", enabled: false, buttons: ["qa-lock"], when: { mode: "idle", minutes: 15 } },
    { id: "s-auto-boot-quiet", name: "Po starcie: cicho", enabled: false, buttons: ["qa-fan-quiet"], when: { mode: "boot", delay: 1 } },
    { id: "s-auto-code-perf", name: "VS Code: plan wydajności", enabled: false, buttons: ["qa-perf"], when: { mode: "app", app: "code" } },
    { id: "s-auto-evening", name: "Koniec dnia", enabled: false, buttons: [], notify: "Czas kończyć na dziś. Zapisz pracę.", when: { mode: "daily", time: "23:00" } },
  ];
}

function seed(cfg) {
  const done = Array.isArray(cfg?.settings?.seeded) ? cfg.settings.seeded : [];
  if (done.includes(QUICK) || !Array.isArray(cfg?.pages)) return null;
  const page = quickPage();
  const pages = cfg.pages.some((p) => p.id === page.id) ? cfg.pages : [...cfg.pages, page];
  const ids = new Set(pages.flatMap((p) => p.buttons.map((b) => b.id)));
  const have = new Set((cfg.schedules || []).map((s) => s.id));
  const extra = quickAutomations().filter((s) => !have.has(s.id) && s.buttons.every((b) => ids.has(b)));
  return { ...cfg, pages, schedules: [...(cfg.schedules || []), ...extra], seededNow: QUICK };
}

module.exports = { seed, QUICK };
