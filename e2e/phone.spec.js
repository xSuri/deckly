"use strict";

const { assert, call, openSettings, panelTest, topDialog } = require("./harness");

const frames = (page, trigger) =>
  page.evaluate(async (selector) => {
    const parts = [...document.querySelectorAll("#app > *")].filter((el) => el.getBoundingClientRect().width > 0);
    const places = () => parts.map((el) => Math.round(el.getBoundingClientRect().x));
    const before = places();
    document.querySelector(selector).click();
    const seen = [];
    const until = performance.now() + 700;
    while (performance.now() < until) {
      await new Promise((next) => requestAnimationFrame(next));
      const dialog = document.querySelector("dialog.dlg[open]");
      const panel = dialog?.querySelector(".dlg-panel");
      seen.push({ moved: places().some((x, i) => x !== before[i]), scroll: dialog ? dialog.scrollLeft : 0, x: panel ? Math.round(panel.getBoundingClientRect().x) : null });
    }
    return seen;
  }, trigger);

for (const on of ["webkit", "chromium"]) {
  panelTest(`phone: settings slide in and the screen underneath stays still (${on})`, async ({ open }) => {
    const { page } = await open({ on, device: on === "webkit" ? "iPhone 15" : "Pixel 7" });
    const seen = await frames(page, ".act-settings");
    assert.equal(seen.filter((f) => f.moved).length, 0, "ekran pod spodem się przesunął");
    assert.equal(seen.filter((f) => f.scroll).length, 0, "okno przewinęło się w bok");
    const places = seen.map((f) => f.x).filter((x) => x !== null);
    assert.equal(places.at(-1), 0);
    assert.ok(places.some((x) => x > 0), "okno nie wjechało z boku");
    await topDialog(page).locator(".set-menu button").first().click();
    await topDialog(page).getByText("Motyw", { exact: true }).first().waitFor();
  });
}

for (const [lang, backup] of [["pl", "Kopia"], ["de", "Sicherung"]]) {
  panelTest(`phone: nothing sticks out sideways at 320 px (${lang})`, async ({ base, open }) => {
    await call(base, "POST", "/lang", { lang });
    await call(base, "POST", "/backups", {});
    const { page } = await open({ device: { viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true } });
    const wide = () => page.evaluate(() => {
      const body = document.querySelector("dialog.dlg[open] .dlg-body");
      return Math.max(document.documentElement.scrollWidth - window.innerWidth, body ? body.scrollWidth - body.clientWidth : 0);
    });
    assert.equal(await wide(), 0, "ekran główny");
    await openSettings(page, backup);
    await page.locator(".bk-row").first().waitFor();
    await page.waitForTimeout(500);
    assert.equal(await wide(), 0, "kopie zapasowe");
  });
}
