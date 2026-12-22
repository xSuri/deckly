"use strict";

const { source } = require("axe-core");
const { assert, openSettings, panelTest } = require("./harness");

const RULES = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"];
const WIDGETS = ["nowplaying", "volume", "clock", "stats", "mixer", "timer", "devservers", "projects", "claude", "codex"];
const WINDOWS = [
  ["connect", "openConnect"], ["mixer", "openMixer"], ["palette", "openPalette"], ["schedules", "openSchedules"], ["timers", "openTimers"], ["history", "openHistory"],
  ["agents", "openAgent"], ["sysmon", "openSysMonitor"], ["clipboard", "openClipboard"], ["apps", "openAppPicker"], ["editor", "openNewPageDialog"], ["diagnostics", "openDiagnostics"], ["update", "openUpdate"],
];
const DEVICES = [
  ["a computer", "dark", { viewport: { width: 1280, height: 800 } }],
  ["a phone", "light", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
];

async function scan(page, where) {
  await page.waitForTimeout(600);
  return page.evaluate(
    async ({ rules, where }) => {
      const top = [...document.querySelectorAll("dialog[open]")].at(-1) || document;
      const { violations } = await window.axe.run(top, { runOnly: rules, rules: { region: { enabled: false } }, resultTypes: ["violations"] });
      return violations.flatMap((v) => v.nodes.map((n) => `${where}: ${v.id} ${n.target.join(" ")}`));
    },
    { rules: RULES, where }
  );
}

for (const [name, theme, device] of DEVICES) {
  panelTest(
    `names, roles and target sizes are right on ${name}`,
    async ({ open }) => {
      const { page } = await open({ device });
      await page.evaluate(async (t) => (await import("/js/state.js")).setPref("theme", t), theme);
      await page.evaluate(source);
      await page.evaluate(async () => (await import("/js/update.js")).setUpdate({ version: "99.0.0", state: "ready" }));
      const found = await scan(page, "panel");
      await page.evaluate(async () => (await import("/js/deck.js")).goToPage(1));
      found.push(...(await scan(page, "widgets")));
      await page.evaluate(async () => (await import("/js/deck.js")).setEditing(true));
      found.push(...(await scan(page, "editing")));
      await page.evaluate(async () => (await import("/js/deck.js")).setEditing(false));
      for (const [file, opener] of WINDOWS) {
        await page.evaluate(async ([f, o]) => void (await import(`/js/${f}.js`))[o](), [file, opener]);
        await page.locator("dialog[open], .popover").first().waitFor();
        found.push(...(await scan(page, opener)));
        for (let i = 0; i < 4 && (await page.locator("dialog[open]").count()); i++) {
          await page.keyboard.press("Escape");
          await page.waitForTimeout(350);
        }
      }
      await openSettings(page, "Informacje");
      found.push(...(await scan(page, "settings")));
      assert.deepEqual(found, []);
    },
    {
      edit: (config) => {
        config.pages = [config.pages[0], { id: "p-widgets", name: "Widżety", icon: "activity", buttons: WIDGETS.map((widget) => ({ id: `w-${widget}`, label: "", icon: "activity", color: "blue", size: "2x2", action: { type: "widget", widget } })) }];
      },
    }
  );
}

panelTest(
  "a long session list scrolls with the keyboard",
  async ({ open }) => {
    const { page } = await open();
    const show = (count) =>
      page.evaluate(async (n) => {
        const { state, emit } = await import("/js/state.js");
        const sessions = Array.from({ length: n }, (_, i) => ({ pid: i + 1, name: `Session ${i + 1}`, project: "demo", status: "idle", startedAt: Date.now() }));
        state.live.claude = { ...state.live.claude, installed: true, on: true, sessions, counts: { busy: 0, waiting: 0, idle: n } };
        emit("live:claude");
      }, count);
    const list = page.locator(".w-agent .cl-list");
    await show(20);
    await page.waitForFunction(() => document.querySelector(".w-agent .cl-list").tabIndex === 0);
    await list.focus();
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => document.querySelector(".w-agent .cl-list").scrollTop > 0);
    assert.equal(await list.evaluate((el) => el === document.activeElement), true);
    await show(1);
    await page.waitForFunction(() => !document.querySelector(".w-agent .cl-list").hasAttribute("tabindex"));
  },
  {
    edit: (config) => {
      config.pages = [{ id: "p-one", name: "Claude", icon: "bot", buttons: [{ id: "w-one", label: "", icon: "bot", color: "blue", size: "2x2", action: { type: "widget", widget: "claude" } }] }];
    },
  }
);
