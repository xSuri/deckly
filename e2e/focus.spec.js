"use strict";

const { assert, panelTest } = require("./harness");

const MIN = 60e3;
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const button = (id, label, size, action) => ({ id, label, icon: "focus", color: "orange", size, action });
const edit = (config) => {
  config.pages = [{ id: "p-one", name: "Praca", icon: "code", buttons: [
    button("w-fm", "", "2x2", { type: "widget", widget: "focus" }),
    button("b-fm", "Praca", "1x1", { type: "focus", minutes: 25 }),
    button("b-p", "Studio", "1x1", { type: "macro", steps: [{ action: { type: "media", key: "pause" }, delay: 0 }] }),
  ] }];
};
const emit = (page, name, data) => page.evaluate(async ([n, d]) => (await import("/js/state.js")).emit(n, d), [name, data]);
const session = (minutes = 25, extra = {}) => ({ id: "f1", started: Date.now(), ends: Date.now() + minutes * MIN, from: "", preset: "", mute: false, waiting: true, held: 0, ...extra });
const note = (id) => ({ id, at: Date.now(), kind: "task", icon: "circle-x", title: `Build ${id}`, text: "Kod 1" });

async function answers(page, sent) {
  await page.route("**/api/focus", async (route) => {
    const request = route.request();
    const body = request.postDataJSON();
    sent.push([request.method(), body]);
    await route.fulfill({ json: { ok: true, session: request.method() === "DELETE" ? null : session(body.minutes || 30), log: [] } });
  });
}

panelTest(
  "focus starts from the widget, shows on tiles and the bell, and ends after a question",
  async ({ open }) => {
    const { page, actions } = await open({ socket: () => {} });
    const sent = [];
    await answers(page, sent);
    const widget = page.locator(".w-focus");
    await widget.getByRole("button", { name: "Skupienie na 25 minut" }).click();
    await widget.locator(".tm-face").waitFor();
    assert.deepEqual(sent, [["POST", { minutes: 25 }]]);
    const tile = page.locator('.tile[data-id="b-fm"]');
    assert.match(await tile.locator(".tile-sub").textContent(), /^2[45]:\d\d$/);
    assert.match(await page.locator(".nt-btn").getAttribute("aria-label"), /Powiadomienia wstrzymane do \d\d:\d\d/);

    await tile.click();
    await page.locator("dialog.dlg-focus .fm-face").waitFor();
    assert.equal(actions.length, 0, "drugie dotknięcie otwiera okno, nie zaczyna od nowa");
    await page.keyboard.press("Escape");
    await page.locator("dialog.dlg-focus").waitFor({ state: "detached" });

    await widget.getByRole("button", { name: "Zakończ skupienie" }).click();
    assert.equal(sent.length, 1);
    await page.locator("dialog[open]").getByRole("button", { name: "Zakończ" }).click();
    await widget.locator(".tm-quick").waitFor();
    assert.deepEqual(sent[1], ["DELETE", null]);
  },
  { edit }
);

panelTest(
  "held notices land in the list at the end without their own toasts",
  async ({ open }) => {
    const { page } = await open({ socket: () => {} });
    await emit(page, "ws:focus-mode", { session: session(25, { held: 2 }), log: [] });
    await page.locator(".nt-btn").click();
    assert.equal(await page.locator(".nt-quiet b").textContent(), "2");
    await page.keyboard.press("Escape");
    await emit(page, "ws:focus-mode", { session: null, log: [{ at: Date.now(), ms: 25 * MIN }] });
    await emit(page, "ws:focus-done", { done: true, minutes: 25, held: [note("a"), note("b")] });
    await page.getByText("Koniec skupienia: 25 min").waitFor();
    await page.getByText("W tym czasie: 2 powiadomienia").waitFor();
    assert.equal(await page.locator(".toast").count(), 1);
    await page.locator(".toast").getByRole("button", { name: "Pokaż" }).click();
    assert.equal(await page.locator(".nt-item").count(), 2);
    await page.keyboard.press("Escape");
    await page.locator(".w-focus").getByText("Dziś 25 min").waitFor();
  },
  { edit }
);

panelTest(
  "the focus window remembers choices and draws the week on a phone",
  async ({ open }) => {
    const { page } = await open({ device: PHONE, socket: () => {} });
    const sent = [];
    await answers(page, sent);
    await emit(page, "ws:focus-mode", { session: session(), log: [] });
    const stop = page.locator(".w-focus .tm-btn.danger");
    await stop.waitFor();
    await page.waitForTimeout(200);
    const right = await stop.evaluate((el) => el.closest(".tile").getBoundingClientRect().right - el.getBoundingClientRect().right);
    assert.ok(right >= 8, `przycisk zakończenia mieści się w widżecie (${right})`);
    await emit(page, "ws:focus-mode", { session: null, log: [{ at: Date.now() - 1000, ms: 50 * MIN }, { at: Date.now() - 2000, ms: 40 * MIN }] });
    await page.evaluate(async () => void (await import("/js/focus.js")).openFocus());
    const dialog = page.locator("dialog.dlg-focus");
    await dialog.getByRole("switch", { name: /^Wycisz dźwięk/ }).click();
    await dialog.getByRole("switch", { name: /^Przepuść pytania/ }).click();
    await dialog.getByRole("button", { name: "50 min", exact: true }).click();
    assert.equal(await dialog.locator(".fm-total").textContent(), "1 h 30 min");
    assert.equal(await dialog.locator(".is-today .fm-value").textContent(), "1:30");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await dialog.getByRole("button", { name: "Start" }).click();
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(sent, [["POST", { minutes: 50, mute: true, waiting: false, preset: "", remember: true }]]);
  },
  { edit }
);
