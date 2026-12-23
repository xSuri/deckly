"use strict";

const http = require("node:http");
const { assert, call, openSettings, panelTest, topDialog, waitForActions } = require("./harness");

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const TOKEN = "test-token-for-a-fake-home-assistant";
const widget = (name) => ({ id: `w-${name}`, label: "", icon: "globe", color: "blue", size: "2x2", action: { type: "widget", widget: name } });
const edit = (config) => {
  config.pages = [{ id: "p-one", name: "Praca", icon: "code", buttons: ["sites", "calendar", "worktime"].map(widget) }];
};
const show = (page, type, data) => page.evaluate(async ([t, d]) => (await import("/js/state.js")).emit(`ws:${t}`, { type: t, ...d }), [type, data]);

async function fakeSite(work) {
  const site = { status: 200, asked: 0 };
  const server = http.createServer((req, res) => {
    if (req.url === "/") site.asked++;
    res.writeHead(site.status).end("ok");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  site.url = `http://127.0.0.1:${server.address().port}/`;
  try {
    await work(site);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

panelTest(
  "the site monitor set to click only checks when asked and shows what broke",
  ({ open }) =>
    fakeSite(async (site) => {
      const { page, actions } = await open();
      const tile = page.locator(".w-st");
      await tile.getByRole("button", { name: "Włącz" }).click();
      await tile.getByRole("button", { name: "Dodaj stronę" }).click();
      const win = topDialog(page);
      await win.getByRole("button", { name: "Kiedy sprawdzać" }).click();
      await page.getByRole("option", { name: "Tylko po kliknięciu" }).click();
      await win.getByLabel("Adres", { exact: true }).fill(site.url);
      await win.getByLabel("Nazwa (opcjonalnie)").fill("Sklep");
      await win.getByRole("button", { name: "Dodaj", exact: true }).click();
      await win.locator('.st-row[data-s="ok"]').waitFor();
      assert.equal(site.asked, 1, "nowa strona sprawdza się od razu");

      site.status = 500;
      await win.getByRole("button", { name: "Sprawdź wszystkie" }).click();
      await win.locator('.st-row[data-s="fail"]').waitFor();
      assert.match(await win.locator(".st-row .pj-branch").textContent(), /^błąd 500 · od \d\d:\d\d$/);
      assert.match(await page.locator(".toast").last().textContent(), /Sklep: strona nie działa/);
      assert.equal(site.asked, 3, "błąd sprawdza się drugi raz, zanim się go pokaże");
      await page.keyboard.press("Escape");

      site.status = 200;
      await tile.getByRole("button", { name: "Sprawdź teraz: Sklep" }).click();
      await tile.locator('.st-row[data-s="ok"]').waitFor();
      await tile.locator(".st-row .pj-main").click();
      await waitForActions(actions, 1);
      assert.equal(actions[0].action.target, site.url);
    }),
  { edit }
);

panelTest(
  "the calendar shows what is next and joins the call on the computer",
  async ({ open }) => {
    const { page, actions } = await open({ socket: () => {} });
    const now = Date.now();
    const event = (id, extra) => ({ id, calendar: "c1", color: "cyan", title: id, where: "", link: "", start: now + 12 * 60e3, end: now + 42 * 60e3, allDay: false, ...extra });
    const cal = { on: true, lead: 5, max: 5, calendars: [{ id: "c1", name: "Praca", color: "cyan", host: "calendar.example", ready: true, problem: "" }], events: [event("Dawno", { start: now - 9e6, end: now - 6e6 }), event("Rozmowa", { link: "https://meet.google.com/abc-defg-hij" }), event("Lunch", { start: now + 5 * 24 * 3600e3, end: now + 5 * 24 * 3600e3 + 1 })] };
    await show(page, "calendar", cal);
    const tile = page.locator(".w-cl");
    await tile.locator(".pj-name").first().waitFor();
    assert.deepEqual(await tile.locator(".pj-name").allTextContents(), ["Rozmowa", "Lunch"]);
    assert.match(await tile.locator(".pj-branch").first().textContent(), /^za 12 min, \d\d:\d\d$/);
    await tile.getByRole("button", { name: "Dołącz na komputerze: Rozmowa" }).click();
    await waitForActions(actions, 1);
    assert.equal(actions[0].action.target, "https://meet.google.com/abc-defg-hij");

    await show(page, "notify", { id: "n1", kind: "meeting", icon: "calendar-clock", title: "Rozmowa", text: "Zaczyna się za 5 min", link: "https://meet.google.com/abc-defg-hij" });
    await page.locator(".toast").getByRole("button", { name: "Dołącz" }).click();
    await waitForActions(actions, 2);

    await page.evaluate(async () => void (await import("/js/rest.js")).openRest());
    assert.match(await page.locator(".rest-meeting").textContent(), /^Rozmowa\s+·\s+za 12 min$/);
  },
  { edit }
);

panelTest(
  "work time can be corrected, merged and copied",
  async ({ base, open }) => {
    await call(base, "POST", "/worktime", { on: true });
    const { page } = await open({ device: PHONE });
    await page.evaluate(async () => void (await import("/js/worktime.js")).openWorktime());
    const add = async (project, time) => {
      await topDialog(page).getByRole("button", { name: "Dodaj czas" }).click();
      await topDialog(page).getByLabel("Projekt").fill(project);
      await topDialog(page).getByLabel("Czas w tym dniu").fill(time);
      await topDialog(page).getByRole("button", { name: "Zapisz" }).click();
      await page.locator(".dlg-worktime .pj-name", { hasText: project }).waitFor();
    };
    await add("sklep-v2", "1:30");
    await add("Klient A", "45");
    const win = page.locator(".dlg-worktime");
    assert.equal(await win.locator(".wt-total").textContent(), "2 h 15 min");
    await win.getByRole("button", { name: "Więcej: sklep-v2" }).click();
    await page.getByRole("menuitem", { name: "Zmień nazwę albo połącz" }).click();
    await topDialog(page).getByLabel("Nazwa").fill("Klient A");
    await topDialog(page).getByRole("button", { name: "Zapisz" }).click();
    await win.locator(".pj-name", { hasText: "sklep-v2" }).waitFor({ state: "detached" });
    assert.deepEqual(await win.locator(".wt-time").allTextContents(), ["2 h 15 min"]);
    assert.equal(await win.evaluate((el) => el.scrollWidth <= el.clientWidth), true);
  },
  { edit }
);

panelTest(
  "Home Assistant connects in Settings and its devices can be controlled",
  async ({ base, open }) => {
    const calls = [];
    const states = [
      { entity_id: "light.salon", state: "off", attributes: { friendly_name: "Salon", supported_color_modes: ["brightness"] } },
      { entity_id: "cover.brama", state: "closed", attributes: { friendly_name: "Brama" } },
      { entity_id: "lock.drzwi", state: "locked", attributes: { friendly_name: "Drzwi" } },
    ];
    const server = http.createServer(async (req, res) => {
      let body = "";
      for await (const part of req) body += part;
      const known = req.headers.authorization === `Bearer ${TOKEN}`;
      if (known && req.method === "POST") calls.push([req.url, JSON.parse(body)]);
      const found = states.find((s) => req.url === `/api/states/${s.entity_id}`);
      res.writeHead(known ? 200 : 401, { "content-type": "application/json" }).end(JSON.stringify(known ? found || states : {}));
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { page } = await open();
      await openSettings(page, "Smarthome");
      const win = topDialog(page);
      await win.getByRole("radio", { name: "Home Assistant" }).click();
      await win.getByLabel("Adres Home Assistant").fill(`127.0.0.1:${server.address().port}`);
      await win.getByLabel("Token dostępu").fill(TOKEN);
      await win.getByRole("button", { name: "Połącz", exact: true }).click();
      await win.getByText("Połączono: Home Assistant").waitFor();
      assert.deepEqual(await win.locator(".sh-dev .li-title").allTextContents(), ["Salon", "Brama"]);
      const status = await call(base, "GET", "/smarthome");
      assert.equal(JSON.stringify(status).includes(TOKEN), false);
      await call(base, "POST", "/action", { action: { type: "smart", device: "ha-cover-brama", op: "open" } });
      await call(base, "POST", "/action", { action: { type: "smart", device: "ha-light-salon", op: "toggle" } });
      assert.deepEqual(calls, [["/api/services/cover/open_cover", { entity_id: "cover.brama" }], ["/api/services/light/turn_on", { entity_id: "light.salon" }]]);
      await win.getByRole("button", { name: "Odłącz: Home Assistant" }).click();
      await topDialog(page).getByRole("button", { name: "Odłącz", exact: true }).click();
      await win.getByRole("radio", { name: "Home Assistant" }).waitFor();
    } finally {
      server.close();
      server.closeAllConnections();
    }
  },
  { edit }
);
