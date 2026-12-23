"use strict";

const { assert, panelTest, waitForActions } = require("./harness");

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const tile = (id, icon, action, extra = {}) => ({ id, label: id, icon, color: "cyan", size: "1x1", action, ...extra });

function pages(config) {
  config.pages = [
    {
      id: "p-one", name: "Pierwsza", icon: "zap",
      buttons: [
        tile("tests", "list-checks", { type: "task", command: "npm test" }),
        tile("branch", "git-branch", { type: "task", command: "git switch {gałąź}", ask: true }),
        tile("code", "code", { type: "open", target: "code" }, { hold: { type: "tool", tool: "projects" } }),
        tile("half", "columns-2", { type: "layout", place: "left" }, { hold: { type: "layout", place: "right" } }),
        tile("hello", "type", { type: "text", text: "Dzień dobry" }),
        tile("tea", "timer", { type: "timer", minutes: 5, then: "none" }),
      ],
    },
    { id: "p-two", name: "Druga", icon: "bot", buttons: [tile("w-timer", "timer", { type: "widget", widget: "timer" }, { size: "2x2" }), tile("w-claude", "bot", { type: "widget", widget: "claude" }, { size: "2x2" })] },
  ];
}

const at = (page, id) => page.locator(`.tile[data-id="${id}"]`);
const send = (page, name, data) => page.evaluate(async ([n, d]) => (await import("/js/state.js")).emit(n, d), [name, data]);
const task = (page, state, extra = {}) => send(page, "ws:task", { task: { id: "tests", state, startedAt: 1000, ms: 12300, code: state === "fail" ? 1 : state === "ok" ? 0 : null, ...extra } });
const has = (locator, name) => locator.evaluate((el, n) => el.classList.contains(n), name);
const projects = [
  { id: "aaaaaaaaaaaa", name: "sklep", at: Date.now(), git: { branch: "main", changes: 2, ahead: 2, behind: 1, upstream: true } },
  { id: "bbbbbbbbbbbb", name: "blog", at: Date.now(), git: { branch: "feat/menu", changes: 0, ahead: 0, behind: 0, upstream: false } },
];

async function hold(page, id) {
  const box = await at(page, id).boundingBox();
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
}

panelTest(
  "a command tile shows its state and keeps the output one press away",
  async ({ open }) => {
    const { page, actions } = await open({ socket: () => {} });
    const lines = ["> test", "2 failing"];
    await page.route("**/api/tasks/tests", (route) => route.fulfill({ json: { ok: true, now: Date.now(), task: { id: "tests", state: "fail", startedAt: 1000, ms: 12300, code: 1, label: "tests", lines, cut: false } } }));
    const sub = () => at(page, "tests").locator(".tile-sub").textContent();

    await at(page, "tests").click();
    await waitForActions(actions, 1);
    await task(page, "run", { startedAt: Date.now() });
    assert.match(await sub(), /^Pracuje · 0:0\d$/);
    assert.equal(await has(at(page, "tests"), "is-running"), true);

    await task(page, "ok");
    assert.equal(await sub(), "Gotowe · 12 s");
    assert.deepEqual([await has(at(page, "tests"), "is-running"), await has(at(page, "tests"), "is-bad")], [false, false]);
    await at(page, "tests").click();
    await waitForActions(actions, 2);

    await task(page, "fail");
    assert.equal(await sub(), "Błąd · 12 s");
    assert.equal(await has(at(page, "tests"), "is-bad"), true);
    await at(page, "tests").click();
    const dialog = page.locator("dialog.dlg-task");
    await dialog.waitFor();
    await page.waitForFunction(() => document.querySelector(".tk-out").textContent.includes("2 failing"));
    assert.match(await dialog.locator(".tk-head").textContent(), /Błąd12 s · kod 1/);
    assert.equal(actions.length, 2, "nieobejrzany błąd najpierw pokazuje wynik");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await at(page, "tests").click();
    await waitForActions(actions, 3);
  },
  { edit: pages }
);

panelTest(
  "a button with a question asks first and refuses signs that would change the command",
  async ({ open }) => {
    const { page, actions } = await open({ socket: () => {} });
    await at(page, "branch").click();
    const dialog = page.locator("dialog.dlg-ask");
    const input = dialog.getByLabel("gałąź", { exact: true });
    await input.fill("main; calc");
    await input.press("Enter");
    assert.equal(await dialog.locator(".field-error").isVisible(), true);
    assert.equal(actions.length, 0);
    await input.fill("feat/menu");
    assert.equal(await dialog.locator(".ask-preview").textContent(), "git switch feat/menu");
    await input.press("Enter");
    await dialog.waitFor({ state: "detached" });
    await waitForActions(actions, 1);
    assert.deepEqual(actions[0].values, { "gałąź": "feat/menu" });
    assert.equal(actions[0].action.command, "git switch {gałąź}");
  },
  { edit: pages }
);

panelTest(
  "holding a tile runs its second action and a right click offers it too",
  async ({ open }) => {
    const { page, actions } = await open({ socket: () => {} });
    await at(page, "half").click();
    await hold(page, "half");
    await page.waitForTimeout(500);
    await waitForActions(actions, 2);
    assert.deepEqual(actions.map((a) => [a.buttonId, a.action.place]), [["half", "left"], ["half-hold", "right"]]);
    assert.equal(await page.locator(".menu").count(), 0);
    await at(page, "half").click({ button: "right" });
    assert.equal(await page.locator(".menu .menu-item").nth(1).textContent(), "Okno: prawa połowa");
    await page.keyboard.press("Escape");
    await at(page, "half").focus();
    await page.keyboard.press("Shift+Enter");
    await page.waitForTimeout(200);
    await waitForActions(actions, 3);
    assert.equal(actions[2].buttonId, "half-hold");
  },
  { edit: pages }
);

panelTest(
  "the project window filters nothing away, names git changes and asks before a push",
  async ({ open }) => {
    const { page } = await open({ socket: () => {} });
    const sent = [];
    await page.route("**/api/projects", (route) => route.fulfill({ json: { ok: true, projects } }));
    await page.route("**/api/projects/branches?*", (route) => route.fulfill({ json: { ok: true, branches: [{ name: "main", here: true, remote: false }, { name: "feat/cart", here: false, remote: true }] } }));
    await page.route("**/api/projects/git", (route) => {
      sent.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true, git: { ...projects[0].git, ahead: 0 } } });
    });
    await hold(page, "code");
    const dialog = page.locator("dialog.dlg-projects");
    await dialog.locator(".pj-row").first().waitFor();
    assert.equal(await dialog.locator(".pj-branch").first().textContent(), "main · ↑2 ↓1 · 2 zmiany");
    await dialog.getByLabel("Więcej dla sklep").click();
    await page.getByRole("menuitem", { name: "Wyślij zmiany (2)" }).click();
    assert.equal(sent.length, 0);
    await page.getByRole("button", { name: "Wyślij", exact: true }).click();
    await page.waitForFunction(() => document.querySelector(".pj-window .pj-branch").textContent === "main · ↓1 · 2 zmiany");
    assert.deepEqual(sent, [{ id: "aaaaaaaaaaaa", op: "push", branch: "" }]);
    await dialog.getByLabel("Więcej dla sklep").click();
    await page.getByRole("menuitem", { name: "Zmień gałąź…" }).click();
    await page.getByRole("menuitemradio", { name: "feat/cart (z serwera)" }).click();
    await page.waitForTimeout(200);
    assert.deepEqual(sent[1], { id: "aaaaaaaaaaaa", op: "switch", branch: "feat/cart" });
  },
  { edit: pages }
);

panelTest(
  "clipboard history is off until turned on and gives texts back",
  async ({ open }) => {
    const { page, actions } = await open({ socket: () => {} });
    const sent = [];
    let on = false;
    const items = [{ id: "k1", at: Date.now(), size: 9, preview: "npm run x" }];
    const state = () => ({ ok: true, on, items: on ? items : [] });
    await page.route("**/api/clipboard", (route) => {
      if (route.request().method() === "POST") sent.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true, text: "" } });
    });
    await page.route("**/api/clipboard/history", (route) => {
      if (route.request().method() === "POST") on = route.request().postDataJSON().on;
      return route.fulfill({ json: state() });
    });
    await page.route("**/api/clipboard/history/k1", (route) => route.fulfill({ json: { ok: true, text: "npm run x" } }));
    const show = async (supported) => {
      await page.evaluate(async (cliplog) => {
        window.DECKLY_PLATFORM.can.cliplog = cliplog;
        (await import("/js/clipboard.js")).openClipboard();
      }, supported);
      await page.locator(".clip-main", { hasText: "hello" }).waitFor();
    };
    const sw = page.getByRole("switch", { name: /Historia schowka/ });
    await show(false);
    assert.equal(await sw.count(), 0, "system bez historii schowka nie pokazuje przełącznika");
    await page.keyboard.press("Escape");
    await page.locator("dialog[open]").waitFor({ state: "detached" });
    await show(true);
    await sw.waitFor();
    assert.equal(await sw.getAttribute("aria-checked"), "false");
    await sw.click();
    await page.getByRole("button", { name: "npm run x" }).first().click();
    await page.waitForTimeout(200);
    assert.deepEqual(sent, [{ text: "npm run x" }]);
    await page.locator(".clip-main", { hasText: "hello" }).click();
    await page.waitForTimeout(200);
    await waitForActions(actions, 1);
    assert.equal(actions[0].action.text, "Dzień dobry");
  },
  { edit: pages }
);

panelTest(
  "the editor saves a second action and the question in a command",
  async ({ base, open }) => {
    const { page } = await open({ socket: () => {} });
    const saved = async (id) => (await (await fetch(`${base}/api/config`)).json()).config.pages[0].buttons.find((b) => b.id === id);
    await page.evaluate(async () => void (await import("/js/editor.js")).openButtonEditor({ buttonId: "tests" }));
    await page.getByRole("button", { name: "Wstaw pytanie o wartość" }).click();
    const area = page.getByLabel("Polecenie", { exact: true });
    assert.equal(await area.inputValue(), "npm test{wartość}");
    assert.equal(await page.getByRole("switch", { name: /Zapytaj o wartość/ }).getAttribute("aria-checked"), "true");
    await page.getByRole("tab", { name: /Wygląd/ }).or(page.getByRole("button", { name: /Wygląd/ })).first().click();
    await page.getByRole("button", { name: /Dodaj akcję pod przytrzymaniem/ }).click();
    const dialog = page.locator("dialog.dlg-hold");
    await dialog.getByRole("button", { name: "Zapisz" }).click();
    await dialog.waitFor({ state: "detached" });
    await page.getByRole("button", { name: /Wybór projektu/ }).waitFor();
    await page.getByRole("button", { name: "Zapisz", exact: true }).click();
    await page.waitForTimeout(900);
    const button = await saved("tests");
    assert.deepEqual(button.hold, { type: "tool", tool: "projects" });
    assert.deepEqual(button.action, { type: "task", command: "npm test{wartość}", ask: true });
    assert.equal(await at(page, "tests").locator(".tile-second").count(), 1);
  },
  { edit: pages }
);

panelTest(
  "a waiting session climbs to the top with one call and a finished timer closes its ring",
  async ({ open }) => {
    const { page } = await open({ socket: () => {} });
    await page.evaluate(async () => (await import("/js/deck.js")).goToPage(1, { instant: true }));
    const show = (list) =>
      page.evaluate(async (sessions) => {
        const { state, emit } = await import("/js/state.js");
        const count = (s) => sessions.filter((x) => x.status === s).length;
        state.live.claude = { installed: true, on: true, sessions, counts: { busy: count("busy"), waiting: count("waiting"), idle: 0 }, usage: null, tokens: null, account: "off", statusLine: "ours" };
        emit("live:claude");
      }, list);
    const session = (pid, name, status) => ({ pid, name, project: "shop", status, startedAt: Date.now() - 60000, lastAt: Date.now() });
    await show([session(11, "Koszyk", "busy"), session(12, "Zwroty", "busy")]);
    await page.waitForTimeout(500);
    await show([session(12, "Zwroty", "waiting"), session(11, "Koszyk", "busy")]);
    assert.equal(await page.locator(".cl-sname").first().textContent(), "Zwroty");
    assert.equal(await page.locator(".cl-call").count(), 1);
    await page.waitForTimeout(2200);
    assert.equal(await page.locator(".cl-call").count(), 0);
    assert.equal(await page.locator(".cl-session.is-wait .cl-dot").evaluate((el) => getComputedStyle(el, "::after").animationName), "none");

    await send(page, "timer-done", { id: "t", label: "Herbata" });
    assert.equal(await page.locator(".w-timer .tm-end").count(), 1);
    await page.waitForTimeout(1900);
    assert.equal(await page.locator(".w-timer .tm-end").count(), 0);
  },
  { edit: pages }
);

panelTest(
  "a window opened from a tile goes back to it",
  async ({ open }) => {
    const { page } = await open({ socket: () => {} });
    await page.evaluate(async () => (await import("/js/state.js")).setPref("motion", "full"));
    await task(page, "fail");
    await page.route("**/api/tasks/tests", (route) => route.fulfill({ json: { ok: true, now: Date.now(), task: { id: "tests", state: "fail", startedAt: 1000, ms: 1, code: 1, label: "tests", lines: ["x"], cut: false } } }));
    await at(page, "tests").click();
    await page.locator("dialog.dlg-task").waitFor();
    await page.waitForFunction(() => !document.documentElement.classList.contains("vt-morph"));
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.documentElement.classList.contains("vt-morph"));
    await page.waitForFunction(() => !document.documentElement.classList.contains("vt-morph") && !document.querySelector("dialog[open]"));
    assert.equal(await at(page, "tests").evaluate((el) => el.style.viewTransitionName), "");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.id), "tests");
  },
  { edit: pages }
);

panelTest(
  "a finger hold runs the second action on a phone",
  async ({ open }) => {
    const { page, actions } = await open({ device: PHONE, socket: () => {} });
    await at(page, "half").evaluate(async (el) => {
      const r = el.getBoundingClientRect();
      const point = { bubbles: true, cancelable: true, composed: true, pointerId: 5, pointerType: "touch", isPrimary: true, button: 0, clientX: r.left + 20, clientY: r.top + 20 };
      el.dispatchEvent(new PointerEvent("pointerdown", point));
      await new Promise((done) => setTimeout(done, 600));
      el.dispatchEvent(new PointerEvent("pointerup", point));
      el.click();
    });
    await page.waitForTimeout(300);
    await waitForActions(actions, 1);
    assert.deepEqual(actions.map((a) => a.buttonId), ["half-hold"]);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(wide, false);
  },
  { edit: pages }
);
