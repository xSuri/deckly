"use strict";

const { source } = require("axe-core");
const { assert, openSettings, panelTest } = require("./harness");

const RULES = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"];
const WIDGETS = ["nowplaying", "volume", "clock", "stats", "mixer", "timer", "devservers", "projects", "claude", "codex", "github", "focus", "sites", "calendar", "worktime"];
const WINDOWS = [
  ["connect", "openConnect"], ["mixer", "openMixer"], ["palette", "openPalette"], ["schedules", "openSchedules"], ["timers", "openTimers"], ["history", "openHistory"],
  ["agents", "openAgent"], ["sysmon", "openSysMonitor"], ["clipboard", "openClipboard"], ["apps", "openAppPicker"], ["editor", "openNewPageDialog"], ["diagnostics", "openDiagnostics"], ["update", "openUpdate"],
  ["projects", "openProjects"], ["hold-editor", "openHoldEditor"], ["task-window", "openTaskWindow", { id: "none" }], ["github", "openGithub"], ["focus", "openFocus"], ["sites", "openSites"], ["calendar", "openCalendar"], ["worktime", "openWorktime"], ["rest", "openRest"], ["ask-values", "askValues", { action: { type: "task", command: "git switch {x}" } }],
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

async function openScanned(open, theme, device) {
  const { page } = await open({ device });
  await page.evaluate(async (t) => (await import("/js/state.js")).setPref("theme", t), theme);
  await page.evaluate(source);
  await page.evaluate(async () => (await import("/js/update.js")).setUpdate({ version: "99.0.0", state: "ready" }));
  return page;
}

for (const [name, theme, device] of DEVICES) {
  panelTest(
    `names, roles and target sizes are right on ${name}`,
    async ({ open }) => {
      const page = await openScanned(open, theme, device);
      const found = await scan(page, "panel");
      await page.evaluate(async () => (await import("/js/deck.js")).goToPage(1));
      found.push(...(await scan(page, "widgets")));
      await page.evaluate(async () => (await import("/js/deck.js")).setEditing(true));
      found.push(...(await scan(page, "editing")));
      const locked = () => page.locator(".tile--widget > .widget").evaluateAll((all) => all.filter((el) => el.inert).length);
      assert.equal(await locked(), WIDGETS.length, "w edycji nie da się wejść klawiaturą do środka widżetu");
      await page.evaluate(async () => (await import("/js/deck.js")).setEditing(false));
      assert.equal(await locked(), 0);
      assert.deepEqual(found, []);
    },
    {
      edit: (config) => {
        config.pages = [config.pages[0], { id: "p-widgets", name: "Widżety", icon: "activity", buttons: WIDGETS.map((widget) => ({ id: `w-${widget}`, label: "", icon: "activity", color: "blue", size: "2x2", action: { type: "widget", widget } })) }];
      },
    }
  );

  panelTest(`names, roles and target sizes are right in windows on ${name}`, async ({ open }) => {
    const page = await openScanned(open, theme, device);
    const found = [];
    for (const [file, opener, given] of WINDOWS) {
      await page.evaluate(async ([f, o, g]) => void (await import(`/js/${f}.js`))[o](g), [file, opener, given]);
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
  });
}

panelTest(
  "a long session list shows whole rows and keeps the rest one press away",
  async ({ open }) => {
    const { page } = await open({ socket: () => {} });
    let claude = {};
    await page.route("**/api/claude", (route) => route.fulfill({ json: { ok: true, ...claude } }));
    const show = (n) => {
      const sessions = Array.from({ length: n }, (_, i) => ({ pid: i + 1, name: `Session ${i + 1}`, project: "demo", status: "idle", startedAt: Date.now() }));
      claude = { installed: true, on: true, sessions, counts: { busy: 0, waiting: 0, idle: n }, usage: null, tokens: null, account: "off", statusLine: "ours" };
      return page.evaluate(async (snap) => {
        const { state, emit } = await import("/js/state.js");
        state.live.claude = snap;
        emit("live:claude");
      }, claude);
    };
    const more = page.locator(".w-agent .cl-more");
    await show(20);
    await more.waitFor();
    const { rows, cut } = await page.locator(".w-agent .cl-list").evaluate((list) => {
      const shown = [...list.children].filter((row) => !row.hidden);
      const end = list.getBoundingClientRect().bottom;
      return { rows: shown.length, cut: shown.filter((row) => row.getBoundingClientRect().bottom > end + 0.5).length };
    });
    assert.ok(rows > 0, "widać co najmniej jedną sesję");
    assert.equal(cut, 0, "żaden wiersz nie jest ucięty");
    assert.equal(await more.innerText(), `jeszcze ${20 - rows}`);
    await more.press("Enter");
    await page.locator("dialog[open] .cl-session").nth(19).waitFor();
    await page.keyboard.press("Escape");
    await show(1);
    await more.waitFor({ state: "hidden" });
    assert.equal(await page.locator(".w-agent .cl-session:visible").count(), 1);
  },
  {
    edit: (config) => {
      config.pages = [{ id: "p-one", name: "Claude", icon: "bot", buttons: [{ id: "w-one", label: "", icon: "bot", color: "blue", size: "2x2", action: { type: "widget", widget: "claude" } }] }];
    },
  }
);
