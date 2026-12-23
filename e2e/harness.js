"use strict";

const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const playwright = require("playwright");
const { withServer } = require("../scripts/smoke");

const ROOT = path.join(__dirname, "..");
const PREFS = { tourDone: true, iconsV: 2, pushHint: true, editHint: true };
const CHANGES = ["/api/config", "/api/pin", "/api/guest", "/api/auth", "/api/backups", "/api/backups/restore", "/api/lang", "/api/devices/", "/api/sites", "/api/sites/", "/api/calendar", "/api/worktime", "/api/worktime/", "/api/smarthome/ha"];
const EXPECTED_ERRORS = /interactive-widget|Failed to load resource/;

const engines = new Map();
function engine(name) {
  if (!engines.has(name)) engines.set(name, playwright[name].launch());
  return engines.get(name);
}
test.after(async () => {
  for (const browser of engines.values()) await (await browser).close();
});

async function call(base, method, url, body, { pin, rev } = {}) {
  const headers = { "content-type": "application/json", ...(pin && { "x-pin": pin }), ...(rev && { "x-config-rev": rev }) };
  const response = await fetch(`${base}/api${url}`, { method, headers, body: body && JSON.stringify(body) });
  const data = await response.json();
  assert.ok(response.ok, `${method} ${url}: ${response.status} ${data.error || ""}`);
  return data;
}

async function editConfig(base, change, options) {
  const { config, rev } = await call(base, "GET", "/config", undefined, options);
  change(config);
  return call(base, "PUT", "/config", config, { ...options, rev });
}

async function openPanel(base, opened, { on = "chromium", device = { viewport: { width: 1280, height: 800 } }, wait = ".tile", socket } = {}) {
  const browser = await engine(on);
  const context = await browser.newContext({ locale: "pl-PL", ...(typeof device === "string" ? playwright.devices[device] : device) });
  context.setDefaultTimeout(10000);
  context.setDefaultNavigationTimeout(30000);
  await context.addInitScript((prefs) => {
    if (!localStorage.getItem("deckly-prefs")) localStorage.setItem("deckly-prefs", JSON.stringify(prefs));
  }, PREFS);
  const page = await context.newPage();
  const problems = [];
  const actions = [];
  opened.push({ problems, close: () => context.close() });
  page.on("pageerror", (err) => problems.push(`wyjątek: ${err.message}`));
  page.on("console", (msg) => msg.type() === "error" && !EXPECTED_ERRORS.test(msg.text()) && problems.push(`konsola: ${msg.text()}`));
  await page.route("**/api/**", (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (request.method() === "GET") return route.continue();
    if (pathname === "/api/action") {
      actions.push(request.postDataJSON());
      return route.fulfill({ json: { ok: true } });
    }
    if (CHANGES.some((allowed) => (allowed.endsWith("/") ? pathname.startsWith(allowed) : pathname === allowed))) return route.continue();
    problems.push(`nieoczekiwane ${request.method()} ${pathname}`);
    return route.abort();
  });
  if (socket) await page.routeWebSocket(/\/ws$/, socket);
  await page.goto(base);
  await page.locator(wait).first().waitFor();
  return { page, actions };
}

function panelTest(name, work, { lang = "pl", onboarded = true, edit = () => {} } = {}) {
  test(name, { timeout: 60000 }, () =>
    withServer({ dir: ROOT }, async ({ base }) => {
      await call(base, "POST", "/lang", { lang });
      await editConfig(base, (config) => {
        config.settings.onboarded = onboarded;
        edit(config);
      });
      const opened = [];
      const problems = () => opened.flatMap((panel) => panel.problems);
      try {
        await work({ base, open: (options) => openPanel(base, opened, options) });
        assert.deepEqual(problems(), []);
      } catch (err) {
        throw problems().length ? new Error(`${problems().join("\n")}\n${err.message}`) : err;
      } finally {
        await Promise.all(opened.map((panel) => panel.close()));
      }
    })
  );
}

async function openSettings(page, tab) {
  const tabs = page.locator(".set-nav-item, .set-menu button");
  await page.locator(".act-settings").click();
  await tabs.first().waitFor();
  if (tab) await tabs.filter({ hasText: tab }).first().click();
}

async function waitForActions(actions, count) {
  for (const end = Date.now() + 10000; actions.length < count && Date.now() < end; ) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(actions.length, count, "liczba wysłanych akcji");
}

const topDialog = (page) => page.locator("dialog[open]").last();

module.exports = { assert, call, editConfig, openSettings, panelTest, topDialog, waitForActions };
