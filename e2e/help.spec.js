"use strict";

const { assert, openSettings, panelTest, topDialog } = require("./harness");
const shots = process.env.E2E_SHOTS;
const shot = (page, name) => (shots ? page.waitForTimeout(500).then(() => page.screenshot({ path: `${shots}/${name}.png` })) : null);

panelTest(
  "the welcome shows when a phone connects",
  async ({ open }) => {
    const { page } = await open({ wait: "dialog[open]" });
    const dialog = topDialog(page);
    const next = dialog.locator(".dlg-foot .btn-primary");
    const pins = dialog.locator(".pin-setup input");
    for (let step = 0; step < 4; step++) {
      const title = await dialog.locator("[aria-current=step]").innerText();
      if (await pins.count()) {
        await page.waitForFunction(() => document.activeElement?.matches(".pin-setup input"));
        for (const input of await pins.all()) await input.fill("4821");
      }
      await next.click();
      await page.waitForFunction((was) => document.querySelector("dialog [aria-current=step]").innerText !== was, title);
    }
    await dialog.locator(".cn-empty").waitFor();
    assert.match(await dialog.locator(".cn-hint").innerText(), /Telefon się nie łączy\?/);
    await shot(page, "welcome-wait");
    const connected = (list) => page.evaluate(async (items) => (await import("/js/state.js")).emit("ws:clients", { list: items }), list);
    await connected([]);
    await connected([{ id: "1", ip: "192.168.1.30", kind: "phone", name: "iPhone, Safari", role: "admin", since: Date.now(), tabs: 1 }]);
    await dialog.locator(".cn-hello").waitFor();
    assert.equal(await dialog.locator(".cn-dev b").innerText(), "iPhone, Safari");
    assert.equal(await dialog.locator(".cn-empty").isVisible(), false);
    await shot(page, "welcome-done");
  },
  { onboarded: false }
);

for (const [name, device] of [["a computer", { viewport: { width: 1280, height: 800 } }], ["a small phone", { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }]]) {
  panelTest(`diagnostics can be read and copied on ${name}`, async ({ open }) => {
    const { page } = await open({ device });
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (text) => void (window.copied = text);
    });
    await openSettings(page, "Informacje");
    await page.getByRole("button", { name: "Diagnostyka", exact: true }).click();
    const copy = topDialog(page).getByRole("button", { name: "Kopiuj diagnostykę" });
    await page.waitForFunction(() => document.querySelector(".diag-text")?.value);
    const shown = await topDialog(page).locator(".diag-text").inputValue();
    assert.match(shown, /^Deckly \d+\.\d+\.\d+[\s\S]+\nOpened in: Mozilla[^\n]+\n\nRecent errors:/);
    await shot(page, `diag-${name.replace(/ /g, "-")}`);
    await copy.click();
    assert.equal(await page.evaluate(() => window.copied), shown);
    assert.equal(await topDialog(page).evaluate((el) => el.querySelector(".dlg-body").scrollWidth <= el.querySelector(".dlg-body").clientWidth), true);
  });
}
