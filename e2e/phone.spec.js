"use strict";

const { assert, call, openSettings, panelTest, topDialog } = require("./harness");

const slide = (page, trigger) =>
  page.evaluate(async (selector) => {
    const parts = [...document.querySelectorAll("#app > *")].filter((el) => el.getBoundingClientRect().width > 0);
    const places = () => parts.map((el) => Math.round(el.getBoundingClientRect().x));
    const before = places();
    const start = Element.prototype.animate;
    const held = new Promise((found) => {
      Element.prototype.animate = function (...args) {
        const animation = start.apply(this, args);
        if (this.matches("dialog.dlg .dlg-panel")) {
          Element.prototype.animate = start;
          animation.pause();
          found({ animation, panel: this });
        }
        return animation;
      };
    });
    document.querySelector(selector).click();
    const { animation, panel } = await held;
    const seen = [];
    const look = async () => {
      for (let i = 0; i < 3; i++) await new Promise((next) => requestAnimationFrame(next));
      seen.push({ moved: places().some((x, i) => x !== before[i]), scroll: panel.closest("dialog").scrollLeft, x: Math.round(panel.getBoundingClientRect().x) });
    };
    for (const part of [0, 0.1, 0.3]) {
      animation.currentTime = animation.effect.getComputedTiming().endTime * part;
      await look();
    }
    animation.finish();
    await look();
    return { seen, width: window.innerWidth };
  }, trigger);

for (const on of ["webkit", "chromium"]) {
  panelTest(`phone: settings slide in and the screen underneath stays still (${on})`, async ({ open }) => {
    const { page } = await open({ on, device: on === "webkit" ? "iPhone 15" : "Pixel 7" });
    const { seen, width } = await slide(page, ".act-settings");
    const trace = JSON.stringify(seen);
    assert.ok(seen.every((f) => !f.moved), `ekran pod spodem się przesunął: ${trace}`);
    assert.ok(seen.every((f) => f.scroll === 0), `okno przewinęło się w bok: ${trace}`);
    const places = seen.map((f) => f.x);
    assert.equal(places[0], width, `okno nie zaczyna za prawą krawędzią: ${trace}`);
    assert.ok(places.every((x, i) => i === 0 || x < places[i - 1]), `okno nie wjechało z boku: ${trace}`);
    assert.equal(places.at(-1), 0, trace);
    await topDialog(page).locator(".set-menu button").first().click();
    await topDialog(page).getByText("Motyw", { exact: true }).first().waitFor();
  });
}

for (const [lang, backup] of [["pl", "Kopia"], ["de", "Sicherung"]]) {
  panelTest(`phone: nothing sticks out sideways at 320 px (${lang})`, async ({ base, open }) => {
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
  }, { lang });
}

panelTest("phone: the browser and the home screen app are one device", async ({ base, open }) => {
  const own = (page) => page.evaluate(() => localStorage.getItem("deckly-device"));
  const list = async () => (await call(base, "GET", "/devices")).list;
  const first = await open({ device: "iPhone 14" });
  await first.page.waitForFunction(async () => (await import("/js/state.js")).state.device);
  const id = await own(first.page);
  assert.equal((await list()).length, 1);
  const second = await open({ device: "iPhone 14" });
  await second.page.waitForFunction((want) => localStorage.getItem("deckly-device") === want, id);
  const devices = await list();
  assert.deepEqual(devices.map((d) => [d.id, d.name, d.online]), [[id, "iPhone", true]]);
  await open({ device: "iPhone 14 Pro Max" });
  await second.page.waitForFunction(async () => (await (await fetch("/api/devices")).json()).list.length === 2);
});
