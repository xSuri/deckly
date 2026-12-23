"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { Sites, checkSite, visit, readSites, siteUrl, problemOf } = require("../lib/sites");
const { isPrivate, fetchSecure, readText } = require("../lib/outside");
const { guestMessage } = require("../lib/security");

const MIN = 60e3;
const DAY = 24 * 3600e3;
const good = (extra = {}) => ({ good: true, status: 200, ms: 120, cert: 0, problem: "", ...extra });
const bad = (extra = {}) => ({ good: false, status: 503, ms: 90, cert: 0, problem: "status", ...extra });

function monitor({ every = 5, list = [{ id: "s0001", url: "https://sklep.example/", name: "Sklep" }], ...extra } = {}) {
  const box = { prefs: { on: true, every, notify: true, list }, at: 1e12, answer: good(), asked: 0, events: [], sent: [] };
  box.sites = new Sites({
    prefs: () => box.prefs,
    now: () => box.at,
    again: 0,
    online: async () => true,
    check: async () => (box.asked++, typeof box.answer === "function" ? box.answer(box.asked) : box.answer),
    onEvent: (e) => box.events.push(e),
    broadcast: (m) => box.sent.push(m),
    ...extra,
  });
  return box;
}

test("Strony: adres bez https, bez hasła i tylko http albo https", () => {
  assert.equal(siteUrl(" example.com "), "https://example.com/");
  assert.equal(siteUrl("http://example.com/a#b"), "http://example.com/a");
  for (const wrong of ["", "file:///c:/x", "javascript:alert(1)", "https://jan:tajne@example.com", "ftp://example.com"]) assert.throws(() => siteUrl(wrong), { status: 400 }, wrong);
  assert.deepEqual(readSites([{ id: "s0001", url: "example.com", name: "A" }, { id: "s0001", url: "b.example" }, { id: "../x", url: "c.example" }, { id: "s0002", url: "file:///x" }]).map((s) => s.id), ["s0001"]);
});

test("Strony: tylko po kliknięciu nie sprawdza niczego samo", async () => {
  const m = monitor({ every: 0 });
  for (let i = 0; i < 5; i++) {
    await m.sites.tick();
    m.at += DAY;
  }
  assert.equal(m.asked, 0);
  await m.sites.checkNow();
  assert.equal(m.asked, 1);
  assert.equal(m.sites.snapshot().sites[0].state, "ok");
  m.answer = bad();
  await m.sites.checkNow("s0001");
  assert.equal(m.asked, 3, "błąd przy ręcznym sprawdzeniu powtarza jeden raz od razu");
  assert.equal(m.sites.snapshot().sites[0].state, "down");
  assert.deepEqual(m.events, [], "wynik widać na ekranie, więc bez powiadomienia");
  await assert.rejects(m.sites.checkNow("s9999"), { status: 404 });
});

test("Strony: alarm dopiero po drugim błędzie, a potem wiadomość o powrocie", async () => {
  const m = monitor();
  await m.sites.tick();
  assert.equal(m.asked, 1);
  m.at += 4 * MIN;
  await m.sites.tick();
  assert.equal(m.asked, 1, "jeszcze nie pora");
  m.at += 2 * MIN;
  m.answer = bad();
  await m.sites.tick();
  assert.equal(m.events.length, 0);
  assert.equal(m.sites.snapshot().sites[0].state, "ok");
  m.at += MIN;
  await m.sites.tick();
  assert.deepEqual(m.events.map((e) => [e.kind, e.status]), [["down", 503]]);
  m.at += 6 * MIN;
  await m.sites.tick();
  assert.equal(m.events.length, 1, "trwająca awaria nie dzwoni drugi raz");
  m.at += 6 * MIN;
  m.answer = good();
  await m.sites.tick();
  assert.equal(m.events.at(-1).kind, "up");
  assert.deepEqual(m.sites.snapshot().sites[0].history, [120, -1, -1, 120]);
});

test("Strony: jeden zły wynik i od razu dobry to nie awaria", async () => {
  const m = monitor();
  m.answer = bad();
  await m.sites.tick();
  m.at += MIN;
  m.answer = good();
  await m.sites.tick();
  assert.deepEqual([m.events, m.sites.snapshot().sites[0].state], [[], "ok"]);
});

test("Strony: brak internetu na komputerze to nie awaria stron", async () => {
  let net = false;
  const m = monitor({ online: async () => net });
  m.answer = bad({ status: 0, problem: "dns" });
  for (let i = 0; i < 4; i++) {
    await m.sites.tick();
    m.at += 6 * MIN;
  }
  assert.deepEqual([m.events, m.sites.snapshot().noNet, m.sites.snapshot().sites[0].state], [[], true, ""]);
  net = true;
  m.answer = good();
  await m.sites.tick();
  assert.deepEqual([m.sites.snapshot().noNet, m.sites.snapshot().sites[0].state], [false, "ok"]);
});

test("Strony: certyfikat przypomina się raz na każdym progu", async () => {
  const m = monitor();
  const ends = m.at + 20 * DAY;
  m.answer = () => good({ cert: ends });
  const days = [];
  for (let i = 0; i < 21; i++) {
    await m.sites.tick();
    days.push(...m.events.splice(0).map((e) => e.days));
    m.at += DAY;
  }
  assert.deepEqual(days, [14, 3]);
});

test("Strony: zmieniony adres zaczyna od nowa, usunięta i wyłączona niczego nie zostawia", async () => {
  const m = monitor();
  await m.sites.tick();
  m.prefs.list = [{ id: "s0001", url: "https://inna.example/", name: "" }];
  m.sites.changed();
  assert.equal(m.sites.snapshot().sites[0].state, "");
  let give;
  m.sites.check = () => new Promise((r) => (give = r));
  const work = m.sites.checkNow();
  m.prefs.on = false;
  give(good());
  await work;
  assert.equal(m.sites.known.size, 0, "wynik po wyłączeniu przepada");
  await assert.rejects(m.sites.checkNow(), { status: 409 });
});

test("Strony: stan przeżywa ponowne uruchomienie", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-sites-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const m = monitor({ dir });
  await m.sites.tick();
  const again = monitor({ dir });
  again.sites.load();
  assert.equal(again.sites.snapshot().sites[0].state, "ok");
  fs.writeFileSync(path.join(dir, "sites.json"), "{zepsute");
  const broken = monitor({ dir });
  broken.sites.load();
  assert.equal(broken.sites.snapshot().sites[0].state, "");
});

test("Strony: prawdziwe zapytania, przekierowania i błędy", async (t) => {
  const server = http.createServer((req, res) => {
    if (req.url === "/hop") return res.writeHead(302, { location: "/ok" }).end();
    if (req.url === "/loop") return res.writeHead(302, { location: "/loop" }).end();
    if (req.url === "/file") return res.writeHead(302, { location: "file:///c:/x" }).end();
    res.writeHead({ "/ok": 200, "/login": 401, "/gone": 404, "/err": 500 }[req.url] || 200).end("x");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const look = async (url) => {
    const r = await checkSite(base + url);
    return [r.good, r.status, r.problem];
  };
  assert.deepEqual(await look("/hop"), [true, 200, ""]);
  assert.deepEqual(await look("/login"), [true, 401, ""], "strona z logowaniem działa");
  assert.deepEqual(await look("/gone"), [false, 404, "status"]);
  assert.deepEqual(await look("/err"), [false, 500, "status"]);
  assert.deepEqual(await look("/loop"), [false, 0, "loop"]);
  assert.deepEqual(await look("/file"), [false, 0, "loop"]);
  assert.equal((await checkSite("http://127.0.0.1:1/")).problem, "offline");
  assert.equal(problemOf({ code: "CERT_HAS_EXPIRED" }), "cert");
});

test("Przekierowanie z internetu nie prowadzi do sieci domowej", async (t) => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "[::1]", "fe80::1%4", "fd00::1", "::ffff:192.168.0.1", "::ffff:7f00:1"]) assert.equal(isPrivate(ip), true, ip);
  for (const ip of ["1.1.1.1", "172.32.0.1", "100.128.0.1", "2606:4700::1111", "::ffff:1.1.1.1", "example.com", ""]) assert.equal(isPrivate(ip), false, ip);

  let asked = 0;
  const server = http.createServer((req, res) => {
    asked++;
    res.end("x");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const { port } = server.address();
  for (const host of ["127.0.0.1", "localhost", "2130706433", "[::ffff:127.0.0.1]"]) await assert.rejects(visit(`http://${host}:${port}/`, { outside: true }), { code: "EPRIVATE" }, host);
  const from = (local) => (url, options) => (url.includes("start.example") ? Promise.resolve({ status: 302, to: `http://127.0.0.1:${port}/`, local }) : visit(url, options));
  assert.equal((await checkSite("https://start.example/", { open: from(false) })).problem, "error");
  assert.equal(asked, 0, "do domowej sieci nie wychodzi żadne zapytanie");
  assert.equal((await checkSite("https://start.example/", { open: from(true) })).good, true, "strona z domowej sieci może przekierować w jej obrębie");

  const seen = [];
  const answer = (statusCode, headers, local) => ({ res: { statusCode, headers, on() {}, destroy() {} }, local });
  const open = (to, local) => async (url, { outside }) => {
    seen.push([url, outside]);
    return url.endsWith("/start") ? answer(302, { location: to }, local) : answer(200, { etag: "1" }, local);
  };
  assert.equal((await fetchSecure("https://a.example/start", {}, open("/cal.ics", false))).headers.get("etag"), "1");
  await fetchSecure("https://nas.lan/start", {}, open("/cal.ics", true));
  assert.deepEqual(seen, [["https://a.example/start", false], ["https://a.example/cal.ics", true], ["https://nas.lan/start", false], ["https://nas.lan/cal.ics", false]]);
  await assert.rejects(fetchSecure("https://a.example/start", {}, open("http://a.example/cal.ics", false)), { code: "EPRIVATE" });
  await assert.rejects(fetchSecure("https://a.example/start", {}, open("/start", false)), { code: "ELOOP" });
});

test("Za duża odpowiedź jest przerywana w trakcie pobierania", async () => {
  let given = 0;
  const body = (async function* () {
    while (given < 1000) yield Buffer.alloc(100, 97 + (given++ % 3));
  })();
  await assert.rejects(readText({ body }, 1000), { code: "ETOOBIG" });
  assert.equal(given, 11);
  assert.equal(await readText(new Response("zażółć"), 1000), "zażółć");
});

test("Strony, kalendarz i czas pracy nie trafiają do gościa", () => {
  for (const type of ["sites", "calendar", "worktime"]) assert.equal(guestMessage({ type }, () => new Set()), null);
});
