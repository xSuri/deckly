"use strict";

const { assert, panelTest } = require("./harness");

const step = (key) => ({ action: { type: "media", key }, delay: 0 });
const tile = (id, icon, action) => ({ id, label: id, icon, color: "cyan", size: "1x1", action });

function pages(config) {
  config.pages = [
    {
      id: "p-one", name: "Pierwsza", icon: "zap",
      buttons: [
        tile("mute", "volume-x", { type: "volume", key: "mute" }),
        tile("play", "play", { type: "media", key: "playpause" }),
        tile("tea", "timer", { type: "timer", minutes: 5, then: "none" }),
        tile("go", "layers", { type: "page", page: "p-two" }),
        tile("set", "workflow", { type: "macro", steps: ["pause", "next", "prev", "stop", "pause", "next", "prev"].map(step) }),
      ],
    },
    { id: "p-two", name: "Druga", icon: "bot", buttons: [tile("w-claude", "bot", { type: "widget", widget: "claude" })] },
  ];
  config.pages[1].buttons[0].size = "2x2";
}

const change = (page, live, event) =>
  page.evaluate(async ([patch, name]) => {
    const { state, emit } = await import("/js/state.js");
    Object.assign(state.live, patch);
    emit(name);
  }, [live, event]);
const progress = (page, detail) => page.evaluate(async (d) => (await import("/js/state.js")).emit("ws:progress", d), { buttonId: "set", total: 7, ...detail });
const session = (status) => ({ claude: { installed: true, on: true, sessions: [{ pid: 4321, name: "Refunds", project: "shop", status, startedAt: Date.now() }], counts: { busy: 0, waiting: status === "waiting" ? 1 : 0, idle: 0 }, usage: null, tokens: null, account: "off", statusLine: "ours" } });

panelTest(
  "tiles show mute, a running timer and a page with a waiting session",
  async ({ open }) => {
    const { page } = await open({ socket: () => {} });
    const at = (id) => page.locator(`.tile[data-id="${id}"]`);
    const sub = (id) => at(id).locator(".tile-sub").textContent();
    const lit = (id) => at(id).evaluate((el) => el.classList.contains("is-on"));

    await change(page, { volume: { level: 40, muted: true } }, "live:volume");
    assert.deepEqual([await lit("mute"), await sub("mute")], [true, "Wyciszony"]);
    await change(page, { volume: { level: 40, muted: false } }, "live:volume");
    assert.equal(await lit("mute"), false);

    assert.equal(await at("play").locator(".tile-icon svg").count(), 2, "ikona ma też wersję pauzy");

    const ends = Date.now() + 90e3;
    await change(page, { clockOffset: 0, timers: [{ id: "t1", from: "other", ends, total: 90 }, { id: "t2", from: "tea", ends, total: 90 }] }, "live:timers");
    assert.equal(await lit("tea"), true);
    const first = await sub("tea");
    assert.match(first, /^1:\d\d$/);
    await page.waitForFunction((was) => document.querySelector('.tile[data-id="tea"] .tile-sub').textContent !== was, first);
    await change(page, { timers: [] }, "live:timers");
    assert.equal(await lit("tea"), false);

    await change(page, session("waiting"), "live:claude");
    assert.equal(await sub("go"), "1 sesja czeka");
    const tab = page.locator(".side .tab").nth(1);
    assert.equal(await tab.getAttribute("aria-label"), "Druga, 1 sesja czeka");
    assert.equal(await tab.locator(".tab-wait.is-shown").count(), 1);
    await change(page, session("idle"), "live:claude");
    assert.equal(await tab.locator(".tab-wait.is-shown").count(), 0);
    assert.equal(await tab.getAttribute("aria-label"), "Druga");
  },
  { edit: pages }
);

panelTest(
  "a preset lights its steps and stops on the one that failed",
  async ({ open }) => {
    const { page } = await open({ socket: () => {} });
    const preset = page.locator('.tile[data-id="set"]');
    const steps = () => preset.locator(".ts-step").evaluateAll((els) => els.map((el) => el.dataset.s));
    await progress(page, { step: 4 });
    assert.deepEqual(await steps(), ["done", "done", "done", "done", "now", "todo", "todo"]);
    assert.equal(await preset.evaluate((el) => el.classList.contains("is-running")), true);
    await progress(page, { step: 4, failed: true });
    assert.equal((await steps())[4], "failed");
    assert.equal(await preset.evaluate((el) => el.classList.contains("is-running")), false);
    await page.waitForTimeout(500);
    const inside = await preset.locator(".ts-step").nth(4).evaluate((el) => {
      const dot = el.getBoundingClientRect();
      const strip = el.closest(".tile-steps").getBoundingClientRect();
      return dot.left >= strip.left - 2 && dot.right <= strip.right + 2;
    });
    assert.equal(inside, true, "nieudany krok widać na pasku");
    await progress(page, { step: 7 });
    assert.ok((await steps()).every((s) => s === "done"));
    await preset.locator(".tile-steps").waitFor({ state: "detached", timeout: 4000 });
  },
  { edit: pages }
);

panelTest(
  "a session row asks the computer to show its window",
  async ({ open }) => {
    const { page } = await open({ socket: () => {} });
    const asked = [];
    await page.route("**/api/sys/act", (route) => {
      asked.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true, result: "ok" } });
    });
    await page.locator(".side .tab").nth(1).click();
    await change(page, session("waiting"), "live:claude");
    await page.getByRole("button", { name: /Refunds/ }).click();
    await page.waitForTimeout(200);
    assert.deepEqual(asked, [{ id: "fly:s:4321" }]);
  },
  { edit: pages }
);

panelTest(
  "decorative motion rests while the window is in the background",
  async ({ open }) => {
    const { page } = await open({ socket: () => {} });
    await page.evaluate(async () => {
      const { marquee } = await import("/js/ui/marquee.js");
      const line = document.createElement("div");
      line.id = "long-line";
      line.style.cssText = "position:fixed;left:0;top:0;width:90px;white-space:nowrap";
      line.textContent = "A title that does not fit";
      document.body.append(line);
      window.line = marquee(line);
      document.documentElement.classList.add("is-playing");
      document.querySelector(".player-btn").classList.add("is-live");
      const seek = document.createElement("div");
      seek.className = "seek";
      seek.innerHTML = '<i class="seek-fill"></i><i class="seek-rail"></i>';
      document.body.append(seek);
    });
    const motion = () =>
      page.evaluate(() => ({
        bars: getComputedStyle(document.querySelector('.tile[data-id="play"] .eq i')).animationPlayState,
        disc: getComputedStyle(document.querySelector(".player-btn svg.i")).animationPlayState,
        seek: [".seek-fill", ".seek-rail"].map((s) => getComputedStyle(document.querySelector(`body > .seek ${s}`)).transitionDuration),
        line: [...new Set(document.querySelector("#long-line .mq-track").getAnimations().map((a) => a.playState))],
      }));
    const moving = { bars: "running", disc: "running", seek: ["0.5s", "0.5s"], line: ["running"] };
    await page.waitForFunction(() => document.querySelector("#long-line .mq-track").getAnimations().length === 1);
    assert.deepEqual(await motion(), moving);

    await page.evaluate(() => {
      document.hasFocus = () => false;
      dispatchEvent(new Event("blur"));
    });
    await page.waitForFunction(() => document.documentElement.classList.contains("is-calm"));
    await page.waitForFunction(() => document.querySelector("#long-line .mq-track").getAnimations()[0]?.playState === "paused");
    assert.deepEqual(await motion(), { bars: "paused", disc: "paused", seek: ["0s", "0s"], line: ["paused"] });
    assert.equal(await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector("#long-line .mq-track")).transform).e), 0, "tekst staje na początku");

    await page.mouse.move(400, 400);
    await page.mouse.move(420, 410);
    await page.waitForFunction(() => !document.documentElement.classList.contains("is-calm"));
    assert.deepEqual(await motion(), moving);
    await page.evaluate(() => window.line.destroy());
  },
  { edit: pages }
);
