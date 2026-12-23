"use strict";

const { assert, openSettings, panelTest, waitForActions } = require("./harness");

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const checks = (state, extra = {}) => ({ state, total: 4, done: state === "run" ? 3 : 4, failed: state === "fail" ? ["Panel"] : [], ms: 0, url: state === "fail" ? "https://github.com/o/shop/actions/runs/5" : "", ...extra });
const pull = (number, title, state, extra = {}) => ({ id: `PR_${number}`, repo: "o/shop", number, title, author: "ada", url: `https://github.com/o/shop/pull/${number}`, draft: false, conflict: false, review: "", at: Date.now(), checks: state ? checks(state) : null, ...extra });
const repo = (name, state) => ({ id: `R_${name}`, repo: `o/${name}`, branch: "main", url: `https://github.com/o/${name}`, checks: state ? checks(state) : null });
const full = { on: true, ready: true, problem: "", at: Date.now(), login: "ada", mine: [pull(7, "Koszyk na telefonie", "run"), pull(6, "Nowy cennik", "ok")], review: [pull(9, "Popraw literówki", "ok", { author: "ola" })], repos: [repo("blog", "fail"), repo("notes", null)] };
const off = { on: false, ready: false, problem: "", at: 0, login: "", mine: [], review: [], repos: [] };

const edit = (config) => {
  config.pages = [{ id: "p-one", name: "Praca", icon: "code", buttons: [{ id: "w-gh", label: "", icon: "git-pull-request", color: "violet", size: "2x2", action: { type: "widget", widget: "github" } }] }];
};
const show = (page, data) => page.evaluate(async (d) => (await import("/js/state.js")).emit("ws:github", { type: "github", ...d }), data);

async function answers(page, sent, reply) {
  await page.route("**/api/github", async (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    await route.fulfill({ json: { ok: true } });
    const next = reply?.(body);
    if (next) await show(page, next);
  });
}

panelTest(
  "the GitHub widget is off until turned on, then puts what needs you first",
  async ({ open }) => {
    const { page, actions } = await open({ socket: () => {} });
    const sent = [];
    await answers(page, sent, (body) => body.on && full);
    const widget = page.locator(".w-gh");
    await widget.getByRole("button", { name: "Włącz" }).click();
    await widget.locator(".gh-row").first().waitFor();
    assert.deepEqual(sent, [{ on: true }]);
    assert.deepEqual(await widget.locator(".pj-name").allTextContents(), ["Popraw literówki", "Koszyk na telefonie", "Nowy cennik", "blog", "notes"]);
    assert.deepEqual(await widget.locator(".pj-branch").allTextContents(), ["shop #9 · ola · testy przeszły", "shop #7 · 3 z 4 gotowe", "shop #6 · testy przeszły", "main · nie przeszło: Panel", "main · bez testów"]);
    await widget.locator(".gh-row .pj-main").nth(1).click();
    await waitForActions(actions, 1);
    assert.equal(actions[0].action.target, "https://github.com/o/shop/pull/7/checks");
    await widget.locator(".gh-row .pj-main").nth(3).click();
    await waitForActions(actions, 2);
    assert.equal(actions[1].action.target, "https://github.com/o/shop/actions/runs/5");

    await show(page, { ...full, mine: [pull(7, "Koszyk na telefonie", "fail"), full.mine[1]] });
    assert.equal(await widget.locator(".pj-name").first().textContent(), "Koszyk na telefonie");
    assert.equal(await widget.locator(".gh-call").count(), 1);
    await page.waitForTimeout(1800);
    assert.equal(await widget.locator(".gh-call").count(), 0);
  },
  { edit }
);

panelTest(
  "the GitHub window explains a missing sign-in and asks again",
  async ({ open }) => {
    const { page } = await open({ device: PHONE, socket: () => {} });
    const sent = [];
    await answers(page, sent, () => full);
    await show(page, { ...off, on: true, problem: "login" });
    await page.evaluate(async () => void (await import("/js/github.js")).openGithub());
    const dialog = page.locator("dialog.dlg-github");
    await dialog.getByText("Zaloguj się w GitHub CLI").waitFor();
    await dialog.getByRole("button", { name: "Sprawdź ponownie" }).click();
    await dialog.locator(".gh-row").first().waitFor();
    assert.deepEqual(sent, [{ refresh: true }]);
    assert.deepEqual(await dialog.locator(".section-title:visible").allTextContents(), ["Do sprawdzenia przez Ciebie", "Twoje PR-y", "Ostatnie repozytoria"]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  },
  { edit }
);

panelTest(
  "add-ons are switched in the settings and the module stays out until needed",
  async ({ open }) => {
    const { page } = await open({ socket: () => {}, wait: ".tile" });
    const loaded = () => page.evaluate(() => performance.getEntriesByType("resource").some((r) => r.name.endsWith("/js/github.js")));
    assert.equal(await loaded(), false, "bez widżetu panel nie wczytuje dodatku");
    const sent = [];
    await answers(page, sent, (body) => (body.on === false ? off : full));
    await show(page, off);
    await openSettings(page, "Dodatki");
    const toggle = page.getByRole("switch", { name: /^GitHub/ });
    assert.equal(await toggle.getAttribute("aria-checked"), "false");
    assert.equal(await page.getByText("Połączono jako ada").isVisible().catch(() => false), false);
    await toggle.click();
    await page.getByText("Połączono jako ada").waitFor();
    await page.getByRole("switch", { name: /^Powiadomienia/ }).click();
    await toggle.click();
    await page.getByText("Połączono jako ada").waitFor({ state: "hidden" });
    assert.deepEqual(sent, [{ on: true }, { notify: true }, { on: false }]);
  }
);
