"use strict";

const { assert, call, editConfig, openSettings, panelTest, topDialog, waitForActions } = require("./harness");

const WIDGETS = ["nowplaying", "volume", "clock", "stats", "mixer", "timer", "devservers", "projects", "claude", "codex", "github", "focus", "sites", "calendar", "worktime"];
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
    await waitForActions(actions, 1);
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

const SLIDES = [["a normal screen", 1280, 800], ["a big screen", 2560, 1440]];
for (const [name, width, height] of SLIDES) {
  panelTest(`the side panel slides when it folds and unfolds on ${name}`, async ({ open }) => {
    const { page } = await open({ device: { viewport: { width, height } } });
    const edge = () => page.locator(".side").evaluate((el) => Math.round(el.getBoundingClientRect().right));
    await page.waitForFunction(() => !document.querySelector(".grid > .tile").getAnimations().length);
    const full = await edge();
    const slide = () =>
      page.evaluate(() => {
        const at = (el) => Math.round(el.getBoundingClientRect().left);
        const tile = document.querySelector(".grid > .tile");
        const search = document.querySelector(".search-btn");
        const before = [at(tile), at(search)];
        document.querySelector(".side-toggle").click();
        const list = document.getAnimations().filter((a) => a.id === "side");
        const sheet = document.querySelector(".is-sheet");
        const seen = [0, 200, 419].map((ms) => {
          list.forEach((a) => {
            a.pause();
            a.currentTime = ms;
          });
          return { edge: Math.round(sheet.getBoundingClientRect().right), tile: at(tile), search: at(search) };
        });
        list.forEach((a) => a.play());
        return { before, seen };
      });
    const settled = () => page.waitForFunction(() => !document.querySelector(".side-ghost, .grid-ghost, .is-sliding, .is-sheet, .is-under") && !document.getAnimations().some((a) => a.id === "side"));
    const near = (a, b) => assert.ok(Math.abs(a - b) <= 2, `${a} ${b}`);

    const closing = await slide();
    await settled();
    const mini = await edge();
    assert.ok(mini < full / 2, `${mini} ${full}`);
    near(closing.seen[0].edge, full);
    near(closing.seen[2].edge, mini);
    near(closing.seen[0].tile, closing.before[0]);
    near(closing.seen[0].search, closing.before[1]);
    assert.ok(closing.seen[1].edge < full && closing.seen[1].edge > mini, JSON.stringify(closing));

    const opening = await slide();
    await settled();
    near(await edge(), full);
    near(opening.seen[0].edge, mini);
    near(opening.seen[0].tile, opening.before[0]);
    near(opening.seen[0].search, opening.before[1]);
    near(opening.seen[2].edge, full);

    await page.evaluate(async () => {
      const toggle = document.querySelector(".side-toggle");
      for (let i = 0; i < 5; i++) {
        toggle.click();
        await new Promise((r) => setTimeout(r, 60));
      }
    });
    await settled();
    near(await edge(), mini);
    assert.equal(await page.locator(".side").count(), 1);
  });
}

for (const [name, device] of [["a computer", { viewport: { width: 1280, height: 800 } }], ["a small phone", { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }]]) {
  panelTest(`the update button waits for the right moment on ${name}`, async ({ open }) => {
    let tell;
    let greeted;
    const hello = new Promise((resolve) => (greeted = resolve));
    const { page } = await open({
      device,
      socket: (ws) => {
        const server = ws.connectToServer();
        server.onMessage((message) => {
          ws.send(message);
          if (String(message).startsWith('{"type":"hello"')) greeted();
        });
        ws.onMessage((message) => server.send(message));
        tell = (update) => ws.send(JSON.stringify({ type: "update", update }));
      },
    });
    const sent = [];
    await page.route("**/api/app/update", (route) => {
      sent.push(route.request().method());
      return route.fulfill({ json: { ok: true, update: { version: "99.0.0", state: "installing" } } });
    });
    const button = page.locator(".update-btn");
    await hello;
    assert.equal(await button.isVisible(), false);
    tell({ version: "99.0.0", state: "ready" });
    await button.waitFor();
    await page.waitForTimeout(400);
    assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
    const box = await button.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44 && box.x + box.width <= device.viewport.width, JSON.stringify(box));

    await button.click();
    await topDialog(page).getByText("Deckly 99.0.0 jest gotowy").waitFor();
    await topDialog(page).getByRole("button", { name: "Później" }).click();
    await topDialog(page).waitFor({ state: "detached" });
    assert.deepEqual(sent, []);
    assert.equal(await button.isVisible(), true);

    await button.click();
    await topDialog(page).getByRole("button", { name: "Zainstaluj teraz" }).click();
    await page.locator('.update-btn[aria-busy="true"]').waitFor();
    assert.deepEqual(sent, ["POST"]);
    tell({ version: "99.0.0", state: "failed", error: "Brak miejsca" });
    await page.getByText("Aktualizacja się nie udała").waitFor();
    assert.equal(await button.getAttribute("aria-busy"), "false");
    tell(null);
    await button.waitFor({ state: "hidden" });
  });
}
