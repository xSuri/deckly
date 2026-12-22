"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const { withServer } = require("../scripts/smoke");
const { createDemo } = require("./demo");

const ROOT = path.join(__dirname, "..");
const PREFS = { tourDone: true, iconsV: 2, pushHint: true, editHint: true, theme: "dark" };
const DESKTOP = { viewport: { width: 1600, height: 1000 } };
const PHONE = { viewport: { width: 362, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const FPS = 15;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const ffmpeg = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: "inherit", windowsHide: true });

const CURSOR = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 24 24"><path d="M5 2l14 13-7 .5L8.5 22z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
function showCursor(svg) {
  const place = () => {
    const el = document.createElement("div");
    el.innerHTML = svg;
    el.popover = "manual";
    el.style.cssText = "position:fixed;left:0;top:0;margin:0;padding:0;border:0;background:none;overflow:visible;pointer-events:none;transform:translate(1200px,900px)";
    document.documentElement.append(el);
    el.showPopover();
    const raise = () => {
      el.hidePopover();
      el.showPopover();
    };
    new MutationObserver(raise).observe(document.body, { childList: true });
    addEventListener("mousemove", (e) => (el.style.transform = `translate(${e.clientX - 5}px,${e.clientY - 2}px)`), true);
  };
  if (document.body) place();
  else addEventListener("DOMContentLoaded", place);
}

async function openDemo(browser, base, device, { cursor = false } = {}) {
  const demo = createDemo();
  const context = await browser.newContext({ locale: "en-GB", ...device });
  await context.addInitScript((prefs) => localStorage.setItem("deckly-prefs", JSON.stringify(prefs)), PREFS);
  if (cursor) await context.addInitScript(showCursor, CURSOR);
  const page = await context.newPage();
  page.on("pageerror", (err) => console.error(`page: ${err.message}`));
  let send = () => {};
  await page.routeWebSocket(/\/ws$/, (ws) => {
    const server = ws.connectToServer();
    send = (msg) => ws.send(JSON.stringify(msg));
    server.onMessage((raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === "hello") send({ ...msg, ...demo.hello() });
      else if (msg.type === "config") ws.send(raw);
    });
    ws.onMessage((raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === "ping") send({ ...msg, type: "pong" });
      else if (msg.type !== "input") server.send(raw);
    });
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === "/api/action") {
      for (const msg of demo.act(request.postDataJSON())) send(msg);
      return route.fulfill({ json: { ok: true, result: "" } });
    }
    const reply = demo.replies[pathname];
    if (reply) return route.fulfill({ json: { ok: true, ...reply(pathname === "/api/info" ? await (await route.fetch()).json() : null) } });
    return request.method() === "GET" || pathname === "/api/config" || pathname.startsWith("/api/devices/") ? route.continue() : route.fulfill({ json: { ok: true } });
  });
  const stats = setInterval(() => send({ type: "stats", now: Date.now(), ...demo.stats() }), 1500);
  const bars = setInterval(() => send({ type: "viz", b: demo.bars() }), 66);
  context.on("close", () => (clearInterval(stats), clearInterval(bars)));
  await page.goto(base);
  await page.locator(".tile").first().waitFor();
  await wait(1800);
  return { context, page };
}

async function record(page, file, scene) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-film-"));
  const session = await page.context().newCDPSession(page);
  const frames = [];
  session.on("Page.screencastFrame", ({ data, sessionId, metadata }) => {
    const name = `${String(frames.length).padStart(5, "0")}.jpg`;
    fs.writeFileSync(path.join(dir, name), Buffer.from(data, "base64"));
    frames.push({ name, at: metadata.timestamp });
    session.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await session.send("Page.startScreencast", { format: "jpeg", quality: 95 });
  await scene();
  await session.send("Page.stopScreencast");
  const list = frames.flatMap(({ name, at }, i) => [`file '${name}'`, `duration ${Math.max(0.01, (frames[i + 1]?.at ?? at + 0.6) - at).toFixed(4)}`]);
  fs.writeFileSync(path.join(dir, "list.txt"), [...list, `file '${frames.at(-1).name}'`].join("\n"));
  ffmpeg("-f", "concat", "-i", path.join(dir, "list.txt"), "-vf", `fps=${FPS},scale=960:-1:flags=lanczos`, "-c:v", "libwebp_anim", "-q:v", "62", "-compression_level", "5", "-loop", "0", file);
  fs.rmSync(dir, { recursive: true, force: true });
}

const goTo = (page, index) => page.evaluate(async (i) => (await import("/js/deck.js")).goToPage(i), index);
const call = (page, module, name, ...args) => page.evaluate(async ([m, n, a]) => void (await import(`/js/${m}.js`))[n](...a), [module, name, args]);
const center = async (target) => {
  const box = await target.boundingBox();
  return [box.x + box.width / 2, box.y + box.height / 2];
};
async function moveTo(page, target, steps = 22) {
  const [x, y] = Array.isArray(target) ? target : await center(target);
  await page.mouse.move(x, y, { steps });
  return [x, y];
}
async function click(page, target) {
  await moveTo(page, target);
  await wait(220);
  await page.mouse.down();
  await wait(70);
  await page.mouse.up();
}

async function still(page, file, scale) {
  const png = `${file}.png`;
  await page.evaluate(() => document.activeElement?.blur());
  await page.screenshot({ path: png });
  ffmpeg("-i", png, ...(scale ? ["-vf", `scale=${scale}`] : []), "-c:v", "libwebp", "-q:v", "86", "-compression_level", "6", file);
  fs.rmSync(png);
}

const SCENES = {
  async claude(open, out) {
    const { page } = await open(DESKTOP);
    await call(page, "agents", "openAgent", "claude");
    await wait(1500);
    await still(page, out("claude.webp"));
  },
  async editor(open, out) {
    const { page } = await open(DESKTOP);
    await call(page, "editor", "openButtonEditor", { pageId: "work" });
    await wait(1500);
    await still(page, out("editor.webp"));
  },
  async player(open, out) {
    const { page } = await open(DESKTOP);
    await call(page, "player", "openPlayer");
    await wait(2600);
    await still(page, out("player.webp"));
  },
  async settings(open, out) {
    const { page } = await open(DESKTOP);
    await call(page, "settings", "openSettings", "look");
    await wait(1500);
    await still(page, out("settings.webp"));
  },
  async phones(open, out, tmp) {
    const { page } = await open(PHONE);
    const shots = [];
    const shoot = async () => {
      const file = path.join(tmp, `phone-${shots.length}.png`);
      await page.screenshot({ path: file });
      shots.push(`data:image/png;base64,${fs.readFileSync(file).toString("base64")}`);
    };
    await shoot();
    await goTo(page, 1);
    await wait(1200);
    await shoot();
    await call(page, "player", "openPlayer");
    await wait(2200);
    await shoot();
    await page.keyboard.press("Escape");
    await wait(900);
    await call(page, "agents", "openAgent", "claude");
    await wait(1500);
    await shoot();
    await page.setViewportSize({ width: 1660, height: 860 });
    await page.setContent(`<style>body{margin:0;background:#000;height:860px;display:flex;align-items:center;justify-content:center;gap:42px}img{width:362px;height:780px;border-radius:44px;outline:1px solid #4a4d5a}</style>${shots.map((s) => `<img src="${s}">`).join("")}`);
    await wait(300);
    await still(page, out("phones.webp"), "1660:860");
  },
  async tour(open, out) {
    const { page } = await open(DESKTOP, { cursor: true });
    await record(page, out("tour-desktop.webp"), async () => {
      await wait(900);
      await moveTo(page, page.locator("[data-id=code]"));
      await wait(900);
      await click(page, page.locator("[data-id=focus]"));
      await wait(1500);
      await click(page, page.locator(".side .tab").nth(1));
      await wait(1700);
      await click(page, page.locator("[data-id=next]"));
      await wait(1700);
      await click(page, page.locator("[data-id=m-nowplaying] .w-expand"));
      await wait(2300);
      await click(page, page.locator("dialog[open] .pl-btn", { has: page.locator("[data-i=skip-forward]") }));
      await wait(2600);
      await page.keyboard.press("Escape");
      await wait(900);
      await click(page, page.locator(".side .tab").nth(0));
      await wait(1900);
    });
  },
  async arrange(open, out) {
    const { page } = await open(DESKTOP, { cursor: true });
    await record(page, out("arrange.webp"), async () => {
      await wait(700);
      await click(page, page.locator(".edit-btn"));
      await wait(1300);
      await moveTo(page, page.locator("[data-id=snip]"));
      await wait(300);
      await page.mouse.down();
      await wait(250);
      await moveTo(page, page.locator("[data-id=lock]"), 45);
      await wait(700);
      await page.mouse.up();
      await wait(1300);
      await click(page, page.locator(".edit-bar .btn-primary"));
      await wait(1500);
    });
  },
  async monitor(open, out) {
    const { page } = await open(DESKTOP, { cursor: true });
    await call(page, "sysmon", "openSysMonitor", "live");
    await wait(2500);
    await record(page, out("monitor-live.webp"), async () => {
      await wait(1600);
      await moveTo(page, [560, 335], 40);
      await wait(1800);
      await click(page, page.locator("dialog[open] .sm-tabs [role=radio]").nth(1));
      await wait(2800);
      await click(page, page.locator("dialog[open] .sm-tabs [role=radio]").nth(0));
      await wait(2600);
    });
  },
};

async function main() {
  const [target = path.join(ROOT, "docs", "media", "en"), only = ""] = process.argv.slice(2);
  const names = Object.keys(SCENES).filter((name) => !only || only.split(",").includes(name));
  fs.mkdirSync(target, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-pictures-"));
  await withServer({ dir: ROOT }, async ({ base }) => {
    const post = (url, body, headers = {}, method = "POST") => fetch(`${base}/api${url}`, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    await post("/lang", { lang: "en" });
    const { config, rev } = await (await fetch(`${base}/api/config`)).json();
    Object.assign(config, { pages: createDemo().PAGES, schedules: [] });
    Object.assign(config.settings, { name: "Deckly", onboarded: true });
    const saved = await post("/config", config, { "x-config-rev": rev }, "PUT");
    if (!saved.ok) throw new Error(`demo pages: ${(await saved.json()).error}`);
    const browser = await chromium.launch({ channel: process.env.PICTURES_BROWSER || undefined });
    try {
      for (const name of names) {
        const opened = [];
        await SCENES[name](async (device, options) => {
          const demo = await openDemo(browser, base, device, options);
          opened.push(demo.context);
          return demo;
        }, (file) => path.join(target, file), tmp);
        await Promise.all(opened.map((context) => context.close()));
        console.log(name);
      }
    } finally {
      await browser.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
