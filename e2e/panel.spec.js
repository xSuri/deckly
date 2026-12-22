"use strict";

const { assert, call, editConfig, openSettings, panelTest, topDialog } = require("./harness");

const WIDGETS = ["nowplaying", "volume", "clock", "stats", "mixer", "timer", "devservers", "projects", "claude", "codex"];
const WHEN = [
  { mode: "once", at: "2099-01-02T10:00" },
  { mode: "daily", time: "08:00" },
  { mode: "weekly", time: "09:30", days: [1, 3, 5] },
  { mode: "boot", delay: 1 },
  { mode: "app", app: "code" },
  { mode: "idle", minutes: 15 },
  { mode: "temp", sensor: "cpu", above: 85 },
];
const mediaButton = { id: "b-test", label: "Pauza testowa", icon: "play", color: "cyan", size: "1x1", action: { type: "media", key: "playpause" } };

function everything(config) {
  config.pages = [
    { id: "p-test", name: "Testowa", icon: "zap", buttons: [mediaButton] },
    { id: "p-widgets", name: "Widżety", icon: "activity", buttons: WIDGETS.map((widget) => ({ id: `w-${widget}`, label: "", icon: "activity", color: "blue", size: "2x2", action: { type: "widget", widget } })) },
  ];
  config.schedules = WHEN.map((when) => ({ id: `s-${when.mode}`, name: `Test ${when.mode}`, enabled: true, buttons: [], notify: "Test", when }));
}

panelTest(
  "the panel starts with every kind of automation and widget",
  async ({ open }) => {
    const { page } = await open();
    assert.equal(await page.locator(".tile[data-id='b-test']").count(), 1);
    await page.locator(".side .tab").nth(1).click();
    await page.locator(".tile--widget").first().waitFor();
    assert.equal(await page.locator(".tile--widget").count(), WIDGETS.length);
    assert.equal(await page.getByText("Ten widżet nie działa").count(), 0);
    await page.getByRole("button", { name: "Automatyzacje", exact: true }).first().click();
    await page.locator(".sched-item").first().waitFor();
    assert.equal(await page.locator(".sched-item").count(), WHEN.length);
  },
  { edit: everything }
);

panelTest(
  "a tile sends its own action once",
  async ({ open }) => {
    const { page, actions } = await open();
    await page.locator(".tile[data-id='b-test']").click();
    await page.waitForTimeout(400);
    assert.equal(actions.length, 1);
    assert.equal(actions[0].buttonId, "b-test");
    assert.deepEqual(actions[0].action, mediaButton.action);
  },
  { edit: everything }
);

for (const [lang, settings] of [["pl", "Ustawienia"], ["en", "Settings"], ["de", "Einstellungen"]]) {
  panelTest(`every settings tab opens (${lang})`, async ({ open }) => {
    const { page } = await open();
    await openSettings(page);
    await topDialog(page).getByText(settings, { exact: true }).first().waitFor();
    const tabs = page.locator(".set-nav-item");
    const count = await tabs.count();
    assert.ok(count >= 8, `zakładek: ${count}`);
    for (let i = 0; i < count; i++) {
      await tabs.nth(i).click();
      const name = (await tabs.nth(i).innerText()).trim();
      await page.locator(".set-body .set-section").first().waitFor({ timeout: 5000 }).catch(() => assert.fail(`pusta zakładka ${name}`));
    }
  }, { lang });
}

panelTest("a look changed on the device stays after a reload", async ({ open }) => {
  const { page } = await open();
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  assert.equal(await theme(), "dark");
  await openSettings(page);
  const saved = page.waitForResponse((res) => res.url().includes("/api/devices/") && res.request().method() === "PATCH");
  await page.getByRole("radiogroup", { name: "Motyw" }).getByRole("radio", { name: "Jasny" }).click();
  await saved;
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await page.locator(".tile").first().waitFor();
    await page.waitForTimeout(500);
    assert.equal(await theme(), "light");
  }
});

panelTest("a backup brings the pages back, also when the panel changed meanwhile", async ({ base, open }) => {
  const names = async () => (await call(base, "GET", "/config")).config.pages.map((p) => p.name);
  const all = await names();
  const { page } = await open();
  await call(base, "POST", "/backups", {});
  await editConfig(base, (config) => {
    config.pages = config.pages.slice(0, 1);
    config.schedules = [];
  });
  await openSettings(page, "Kopia");
  await page.locator(".bk-row").filter({ hasText: "Zrobiona ręcznie" }).getByRole("button").click();
  await topDialog(page).getByText("Obecny panel zapisze się najpierw jako kopia").waitFor();
  await editConfig(base, (config) => (config.pages[0].name = "Zmiana obok"));
  await topDialog(page).getByRole("button", { name: "Wczytaj kopię" }).click();
  await topDialog(page).getByRole("button", { name: "Wczytaj mimo to" }).click();
  await page.locator(".bk-row").filter({ hasText: "Sprzed wczytania kopii" }).waitFor();
  assert.deepEqual(await names(), all);
  assert.equal(await page.locator(".side .tab").count(), all.length);
});

panelTest("the PIN screen works above an open window, a guest sees only the chosen page", async ({ base, open }) => {
  const { page } = await open();
  const pages = (await call(base, "GET", "/config")).config.pages;
  await openSettings(page);
  await call(base, "POST", "/pin", { pin: "4321" });
  const type = async (panel, pin) => {
    await panel.locator(".pin-screen[open] .keypad").waitFor();
    for (const digit of pin) await panel.locator(".pin-screen .keypad").getByRole("button", { name: digit, exact: true }).click();
    if (await panel.locator(".pin-screen[open]").count()) await panel.keyboard.press("Enter");
  };
  await type(page, "4321");
  await page.locator(".pin-screen").waitFor({ state: "detached" });
  await call(base, "POST", "/guest", { pin: "5555", pages: [pages[0].id] }, { pin: "4321" });

  const guest = await open({ wait: ".pin-screen[open]" });
  await type(guest.page, "5555");
  await guest.page.locator(".guest-badge").waitFor();
  assert.equal(await guest.page.locator(".side .tab").count(), 1);
  assert.equal(await guest.page.locator(".edit-btn").count(), 0);
  await openSettings(guest.page);
  assert.equal(await guest.page.locator(".set-nav-item").count(), 2);
});

panelTest("the side panel slides when it folds and unfolds", async ({ open }) => {
  const { page } = await open();
  const width = () => page.locator(".side").evaluate((el) => el.offsetWidth);
  const full = await width();
  const slide = () =>
    page.evaluate(async () => {
      document.querySelector(".side-toggle").click();
      let move;
      for (let i = 0; i < 60 && !move; i++) {
        await new Promise(requestAnimationFrame);
        move = document.getAnimations().find((a) => a.effect.pseudoElement === "::view-transition-group(side-panel)");
      }
      if (!move) return null;
      move.pause();
      const widths = [0, 0.5, 1].map((part) => {
        move.currentTime = part * (move.effect.getComputedTiming().duration - 1);
        return Math.round(parseFloat(getComputedStyle(document.documentElement, "::view-transition-group(side-panel)").width));
      });
      move.play();
      return widths;
    });
  const settled = () => page.waitForFunction(() => !document.documentElement.classList.contains("vt-side"));
  const closing = await slide();
  await settled();
  const mini = await width();
  assert.ok(mini < full / 2, `${mini} ${full}`);
  assert.ok(closing && closing[0] > closing[1] && closing[1] > closing[2], String(closing));
  const opening = await slide();
  await settled();
  assert.equal(await width(), full);
  assert.ok(opening && opening[0] < opening[1] && opening[1] < opening[2], String(opening));
  assert.equal(await page.locator(".tile").first().evaluate((el) => el.style.viewTransitionName), "");
});
