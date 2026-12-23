"use strict";

const { assert, panelTest } = require("./harness");

const PHONE = { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true };
const command = (id, label) => ({ id, label, icon: "terminal", color: "green", size: "1x1", action: { type: "task", command: "npm test" } });
const session = (pid, name, status, ago = 0) => ({ pid, name, project: "shop", status, startedAt: Date.now() - 36e5, lastAt: Date.now() - ago });
const agent = (sessions) => ({ installed: true, on: true, sessions, counts: { busy: 0, waiting: 0, idle: 0 }, usage: null, tokens: null });
const checks = (state, ago = 0) => ({ state, done: 3, total: 4, failed: state === "fail" ? ["Panel"] : [], at: Date.now() - ago, url: "" });
const github = (state) => ({ on: true, ready: true, problem: "", mine: [{ id: "p7", number: 7, repo: "o/shop", title: "Koszyk", checks: checks(state) }], review: [], repos: [{ id: "r1", repo: "o/blog", branch: "main", checks: null }, { id: "r2", repo: "o/old", branch: "main", checks: checks("fail", 13 * 36e5) }] });
const task = (id, state, ago = 0) => ({ id, state, startedAt: Date.now() - 12e3 - ago, ms: state === "run" ? 0 : 12e3, code: state === "fail" ? 1 : 0 });
const servers = [{ pid: 9, port: 5173, label: "shop", app: "node", lan: false, started: 0, canStop: true }, { pid: 10, port: 5432, label: "PostgreSQL", app: "postgres", lan: false, started: 0, canStop: false, kind: "service" }];

const live = (page, patch, event) =>
  page.evaluate(async ([change, name]) => {
    const { state, emit } = await import("/js/state.js");
    Object.assign(state.live, change);
    emit(name);
  }, [patch, event]);
const rest = (page) => page.evaluate(async () => void (await import("/js/rest.js")).openRest());
const part = (page, name) => page.locator(`.rest-part[data-part="${name}"]`);
const read = async (page, name) => [await part(page, name).getAttribute("data-tone"), await part(page, name).locator(".rest-title").textContent(), await part(page, name).locator(".rest-row").evaluateAll((rows) => rows.map((r) => [...r.children].map((x) => x.textContent).join(" | ")))];
const withServers = (page, list) => page.route("**/api/devservers", (route) => route.fulfill({ json: { ok: true, servers: list } }));

function edit(config) {
  config.pages = [{ id: "p-one", name: "Pierwsza", icon: "zap", buttons: [command("tests", "Testy"), command("build", "Build")] }];
}

panelTest(
  "the rest screen shows sessions, checks and servers and calls when something needs you",
  async ({ open }) => {
    const { page, actions } = await open({ socket: () => {} });
    await withServers(page, servers);
    await live(page, { claude: agent([session(1, "Zwroty", "busy"), session(2, "Stara", "idle", 36e5)]), tasks: [task("tests", "ok"), task("build", "fail", 13 * 36e5), task("gone", "fail")], github: github("run") }, "live:claude");
    await rest(page);
    await part(page, "servers").waitFor();
    assert.deepEqual(await read(page, "sessions"), ["run", "1 sesja pracuje", ["Zwroty | pracuje"]]);
    assert.deepEqual(await read(page, "checks"), ["run", "1 zadanie w toku", ["shop #7 | 3 z 4 gotowe", "Testy | Gotowe · 12 s"]]);
    assert.deepEqual(await read(page, "servers"), ["ok", "2 serwery", ["shop | 5173", "PostgreSQL | 5432"]]);

    await live(page, { claude: agent([session(1, "Zwroty", "busy"), session(3, "Koszyk", "waiting")]) }, "live:claude");
    assert.equal(await part(page, "sessions").locator(".rest-call").count(), 1);
    assert.deepEqual(await read(page, "sessions"), ["wait", "1 sesja czeka", ["Koszyk | czeka na Ciebie", "Zwroty | pracuje"]]);
    await live(page, { github: github("fail") }, "live:github");
    assert.deepEqual((await read(page, "checks")).slice(0, 2), ["fail", "1 błąd"]);

    await page.evaluate(async () => {
      const { state, emit } = await import("/js/state.js");
      state.online = false;
      emit("conn", "offline");
    });
    assert.equal(await page.locator(".rest-work").isVisible(), false, "bez połączenia nie pokazuje starych danych");
    await page.locator(".rest").click();
    await page.locator("dialog[open]").waitFor({ state: "detached" });
    assert.equal(actions.length, 0);
  },
  { edit }
);

panelTest(
  "the rest screen stays a plain clock without work or when it is turned off",
  async ({ open }) => {
    const { page } = await open({ socket: () => {} });
    await withServers(page, []);
    await rest(page);
    assert.equal(await page.locator(".rest-work").isVisible(), false);
    await page.keyboard.press("Escape");
    await page.locator("dialog[open]").waitFor({ state: "detached" });
    let asked = 0;
    await page.route("**/api/devservers", (route) => (asked++, route.fulfill({ json: { ok: true, servers } })));
    await live(page, { claude: agent([session(1, "Zwroty", "busy")]) }, "live:claude");
    await page.evaluate(async () => (await import("/js/state.js")).setPref("restWork", false));
    await rest(page);
    await page.waitForTimeout(300);
    assert.equal(await page.locator(".rest-work").isVisible(), false);
    assert.equal(asked, 0);
  },
  { edit }
);

for (const [name, device] of [["a small phone", PHONE], ["a phone on its side", { ...PHONE, viewport: { width: 667, height: 375 } }], ["a tablet", { viewport: { width: 1024, height: 768 } }]]) {
  panelTest(
    `the rest screen fits on ${name}`,
    async ({ open }) => {
      const { page } = await open({ device, socket: () => {} });
      await withServers(page, servers);
      await live(page, { claude: agent([session(1, "Bardzo długa nazwa sesji o zwrotach i koszyku", "waiting"), session(3, "Koszyk", "busy"), session(4, "Blog", "busy")]), tasks: [task("tests", "ok"), task("build", "fail")], github: github("run"), stats: { cpu: 12, ram: 40, gpu: { util: 5 } } }, "live:claude");
      await rest(page);
      await part(page, "servers").waitFor();
      await page.waitForTimeout(1000);
      const out = await page.locator(".rest-time, .rest-part, .rest-line:not([hidden]), .rest-row").evaluateAll((all) =>
        all.filter((x) => x.offsetParent).map((x) => [x.className, x.getBoundingClientRect()]).filter(([, r]) => r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight).map(([c]) => c)
      );
      assert.deepEqual(out, []);
    },
    { edit }
  );
}
