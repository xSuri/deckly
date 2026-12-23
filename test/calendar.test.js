"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parseCalendar, expand } = require("../lib/ical");
const { Calendar, calendarUrl } = require("../lib/calendar");
const { FocusMode } = require("../lib/focus");

const MIN = 60e3;
const DAY = 24 * 3600e3;
const at = (s) => Date.parse(s);
const ics = (...events) => ["BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Praca", ...events.flatMap((e) => ["BEGIN:VEVENT", ...e, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");
const list = (text, from, to, zone = "Europe/Warsaw") => expand(parseCalendar(text, { zone }).events, at(from), at(to));
const iso = (events) => events.map((e) => new Date(e.start).toISOString().slice(0, 16));

test("iCal: spotkanie co tydzień przechodzi przez zmianę czasu i pomija odwołany dzień", () => {
  const text = ics(["UID:a", "SUMMARY:Planowanie", "DTSTART;TZID=Europe/Warsaw:20261012T100000", "DTEND;TZID=Europe/Warsaw:20261012T110000", "RRULE:FREQ=WEEKLY;BYDAY=MO", "EXDATE;TZID=Europe/Warsaw:20261102T100000"]);
  assert.deepEqual(iso(list(text, "2026-10-19T00:00:00Z", "2026-11-10T00:00:00Z")), ["2026-10-19T08:00", "2026-10-26T09:00", "2026-11-09T09:00"]);
});

test("iCal: przeniesiony termin z serii, strefy Windows i dzień miesiąca", () => {
  const moved = ics(
    ["UID:a", "SUMMARY:Status", "DTSTART:20261201T090000Z", "DTEND:20261201T093000Z", "RRULE:FREQ=DAILY;COUNT=4"],
    ["UID:a", "SUMMARY:Status później", "RECURRENCE-ID:20261202T090000Z", "DTSTART:20261202T140000Z", "DTEND:20261202T143000Z"]
  );
  const found = list(moved, "2026-12-01T00:00:00Z", "2026-12-10T00:00:00Z");
  assert.deepEqual(iso(found), ["2026-12-01T09:00", "2026-12-02T14:00", "2026-12-03T09:00", "2026-12-04T09:00"]);
  assert.equal(found[1].title, "Status później");
  const windows = ics(["UID:b", "SUMMARY:X", "DTSTART;TZID=Central European Standard Time:20261223T120000", "DURATION:PT30M"]);
  assert.deepEqual(iso(list(windows, "2026-12-23T00:00:00Z", "2026-12-24T00:00:00Z", "America/New_York")), ["2026-12-23T11:00"]);
  const third = ics(["UID:c", "SUMMARY:X", "DTSTART:20260116T120000Z", "DTEND:20260116T130000Z", "RRULE:FREQ=MONTHLY;BYDAY=3FR"]);
  assert.deepEqual(iso(list(third, "2026-02-01T00:00:00Z", "2026-05-01T00:00:00Z")), ["2026-02-20T12:00", "2026-03-20T12:00", "2026-04-17T12:00"]);
});

test("iCal: cały dzień, odwołane, zawinięte linie i link do rozmowy", () => {
  const text = ics(
    ["UID:d", "SUMMARY:Święto", "DTSTART;VALUE=DATE:20261225", "DTEND;VALUE=DATE:20261226"],
    ["UID:e", "STATUS:CANCELLED", "SUMMARY:Nie będzie", "DTSTART:20261225T100000Z", "DTEND:20261225T110000Z"],
    ["UID:f", "SUMMARY:Rozmowa z klie", " ntem\\, etap 2", "DTSTART:20261225T120000Z", "DTEND:20261225T123000Z", "DESCRIPTION:Dołącz: https://meet.google.com/abc-defg-hij\\nDo zobaczenia"],
    ["UID:g", "SUMMARY:Zły link", "DTSTART:20261225T130000Z", "DTEND:20261225T133000Z", "DESCRIPTION:https://meet.google.com.zly.example/abc javascript:alert(1)"]
  );
  const found = list(text, "2026-12-25T00:00:00Z", "2026-12-26T00:00:00Z");
  assert.deepEqual(found.map((e) => e.title), ["Święto", "Rozmowa z klientem, etap 2", "Zły link"]);
  assert.deepEqual(found.map((e) => [e.allDay, e.link]), [[true, ""], [false, "https://meet.google.com/abc-defg-hij"], [false, ""]]);
});

test("iCal: śmieci zamiast kalendarza i reguła bez końca nie zatrzymują programu", () => {
  assert.equal(parseCalendar("<html>"), null);
  const wild = ics(["UID:x", "SUMMARY:X", "DTSTART:19700101T000000Z", "DTEND:19700101T000100Z", "RRULE:FREQ=DAILY;INTERVAL=1"], ["UID:y", "SUMMARY:Y", "DTSTART:zepsute"], ["UID:z", "SUMMARY:Z", "DTSTART:20261225T100000Z", "RRULE:FREQ=MONTHLY;BYMONTHDAY=31;BYMONTH=2"]);
  const from = Date.now();
  const found = list(wild, "2026-12-25T00:00:00Z", "2026-12-27T12:00:00Z");
  assert.ok(Date.now() - from < 1500, "liczenie trwa chwilę");
  assert.ok(found.filter((e) => e.title === "X").length === 3);
});

test("Kalendarz: złośliwy plik nie zatrzymuje serwera", () => {
  const many = (n, lines) => Array.from({ length: n }, (_, i) => `BEGIN:VEVENT\r\nUID:${i}\r\n${lines(i).join("\r\n")}\r\nEND:VEVENT\r\n`).join("");
  const old = "DTSTART;TZID=Europe/Warsaw:19250101T100000";
  const stamp = (ms) => `${new Date(ms).toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const dates = (key, day) => Array.from({ length: 40 }, (_, i) => `${key}:${Array.from({ length: 1000 }, (_, k) => stamp(at("2026-12-23T09:00:00Z") + day * 864e5 + (i * 1000 + k) * 1000)).join()}`).join("\r\n");
  const files = {
    liczba: many(4000, () => [old, "RRULE:FREQ=YEARLY;COUNT=99999"]),
    wybor: many(400, () => [old, "RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=99999"]),
    dni: many(200, () => [old, `RRULE:FREQ=MONTHLY;COUNT=99999;BYDAY=${Array(4000).fill("5SU").join()}`]),
    dlugie: many(500, (i) => [`DTSTART;TZID=Europe/Warsaw:19300101T1${i % 10}0000`, "DURATION:P40000D", "RRULE:FREQ=DAILY;UNTIL=20990101T000000Z"]),
    wyjatki: many(1, () => ["DTSTART:20261224T100000Z", dates("RDATE", 1), dates("EXDATE", 3)]),
    strefa: many(200, () => [`DTSTART;TZID=${"a.".repeat(9000)}:20261224T100000`]),
  };
  const from = at("2026-12-23T09:00:00Z");
  for (const [name, body] of Object.entries(files)) {
    const began = process.cpuUsage();
    expand(parseCalendar(`BEGIN:VCALENDAR\r\n${body}END:VCALENDAR`).events, from, from + 8 * 864e5);
    const ms = Math.round(process.cpuUsage(began).user / 1000);
    assert.ok(ms < 3000, `${name}: ${ms} ms`);
  }
});

test("Kalendarz: zepsute wartości nie psują wiadomości do panelu", async () => {
  let seed = 7;
  const roll = (n) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
  const pick = (...list) => list[roll(list.length)];
  const num = () => pick("0", "-1", "7", "999999", "9".repeat(20), "9".repeat(400), "NaN", "");
  const date = () => pick("20261224T100000Z", "20261224", "20261224T100000", "00000000", "99999999T999999Z", "00010101T000000", "20261332T256199", "x");
  const zone = () => pick("", ";TZID=Europe/Warsaw", ";TZID=__proto__", ";VALUE=DATE");
  const line = () =>
    pick(
      () => `DTEND${zone()}:${date()}`,
      () => `DURATION:${pick(`P${num()}D`, `PT${num()}H`, `P${num()}W`)}`,
      () => `RRULE:FREQ=${pick("DAILY", "WEEKLY", "MONTHLY", "YEARLY")};COUNT=${num()};INTERVAL=${num()};BYMONTHDAY=${num()};UNTIL=${date()}`,
      () => `EXDATE${zone()}:${date()}`,
      () => `RDATE${zone()}:${date()},${date()}`,
      () => `RECURRENCE-ID${zone()}:${date()}`
    )();
  const files = Array.from({ length: 3000 }, () => ["UID:1", `DTSTART${zone()}:${date()}`, line(), line(), line()]);
  files.push(["UID:1", "DTSTART;VALUE=DATE:20261224", `DURATION:P${"9".repeat(400)}D`]);
  let shown = 0;
  for (const lines of files) {
    const c = calendar();
    c.body = ics(lines);
    await c.cal.add({ url: "https://a.example/x.ics" });
    c.cal.remind();
    const snap = c.cal.snapshot();
    shown += snap.events.length;
    assert.equal(snap.calendars[0].problem, "", lines.join(" | ").slice(0, 300));
    for (const e of snap.events) assert.ok(Number.isFinite(e.start) && Number.isFinite(e.end) && e.end >= e.start, lines.join(" | ").slice(0, 300));
  }
  assert.ok(shown > 500);

  const c = calendar();
  await c.cal.add({ url: "https://a.example/x.ics" });
  c.cal.plans.clear();
  c.cal.data.get(c.cal.list[0].id).events = [null];
  assert.deepEqual([c.cal.snapshot().calendars[0].problem, c.cal.snapshot().events], ["bad", []], "błąd jednego kalendarza nie zatrzymuje reszty");
});

function calendar({ dir = "", ...extra } = {}) {
  const box = { prefs: { on: true, lead: 5 }, at: at("2026-12-23T09:00:00Z"), body: ics(["UID:m", "SUMMARY:Rozmowa", "DTSTART:20261223T100000Z", "DTEND:20261223T103000Z", "LOCATION:https://zoom.us/j/123456"]), status: 200, asked: [], events: [], sent: [] };
  box.cal = new Calendar({
    dir,
    prefs: () => box.prefs,
    now: () => box.at,
    onEvent: (e) => box.events.push(e),
    broadcast: (m) => box.sent.push(m),
    fetchImpl: async (url, options) => {
      box.asked.push({ url, headers: options.headers });
      if (box.status === 0) throw new TypeError("fetch failed");
      return new Response(box.status === 304 ? null : box.body, { status: box.status, headers: { etag: '"1"' } });
    },
    ...extra,
  });
  return box;
}

test("Kalendarz: adres zostaje na komputerze i nie wychodzi do panelu", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-cal-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const c = calendar({ dir });
  await c.cal.add({ url: "webcal://calendar.example/private-tajny/basic.ics", name: "" });
  const snap = c.cal.snapshot();
  assert.equal(c.asked[0].url, "https://calendar.example/private-tajny/basic.ics");
  assert.deepEqual([snap.calendars[0].name, snap.calendars[0].host, snap.events[0].title, snap.events[0].link], ["Praca", "calendar.example", "Rozmowa", "https://zoom.us/j/123456"]);
  assert.equal(JSON.stringify([snap, c.sent]).includes("tajny"), false);
  assert.equal(calendar({ dir }).cal.list.length, 1, "lista wraca po ponownym uruchomieniu");
  await assert.rejects(c.cal.add({ url: "https://calendar.example/private-tajny/basic.ics" }), { status: 409 });
  c.cal.remove(snap.calendars[0].id);
  assert.equal(fs.readFileSync(path.join(dir, "calendars.json"), "utf8").includes("tajny"), false);
});

test("Kalendarz: zły adres mówi, co jest nie tak, i nie zostaje zapisany", async () => {
  assert.throws(() => calendarUrl("http://calendar.example/a.ics"), { status: 400 });
  assert.throws(() => calendarUrl("file:///c:/a.ics"), { status: 400 });
  const c = calendar();
  for (const [status, body, code] of [[200, "<html>", 400], [404, "", 400], [500, "", 502], [0, "", 502]]) {
    Object.assign(c, { status, body });
    await assert.rejects(c.cal.add({ url: "https://calendar.example/a.ics" }), { status: code });
  }
  assert.equal(c.cal.list.length, 0);
});

test("Kalendarz: jedno przypomnienie przed spotkaniem, także po odświeżeniu", async () => {
  const c = calendar();
  await c.cal.add({ url: "https://calendar.example/a.ics" });
  for (let i = 0; i < 62; i++) {
    await c.cal.tick();
    c.at += MIN;
  }
  assert.deepEqual(c.events.map((e) => [e.minutes, e.event.title]), [[5, "Rozmowa"]]);
  c.prefs.lead = 0;
  c.at = at("2026-12-23T09:58:00Z");
  c.cal.told.clear();
  await c.cal.tick();
  assert.equal(c.events.length, 1, "bez przypomnień");
});

test("Kalendarz: przy braku sieci zostają ostatnie spotkania, a wyłączony o nic nie pyta", async () => {
  const c = calendar();
  await c.cal.add({ url: "https://calendar.example/a.ics" });
  c.status = 0;
  c.at += 11 * MIN;
  await c.cal.tick();
  assert.deepEqual([c.cal.snapshot().events.length, c.cal.snapshot().calendars[0].problem], [1, "offline"]);
  c.status = 304;
  c.at += 11 * MIN;
  await c.cal.tick();
  assert.equal(c.asked.at(-1).headers["if-none-match"], '"1"');
  assert.deepEqual([c.cal.snapshot().events.length, c.cal.snapshot().calendars[0].problem], [1, ""]);
  c.prefs.on = false;
  await c.cal.toggled();
  const n = c.asked.length;
  c.at += DAY;
  await c.cal.tick();
  assert.deepEqual([c.asked.length, c.cal.snapshot().events], [n, []]);
});

test("Skupienie przepuszcza przypomnienie o spotkaniu", () => {
  const f = new FocusMode({});
  f.start({ minutes: 25, project: "  sklep\n<b> " });
  assert.equal(f.hold({ id: "1", kind: "meeting", title: "x", at: 1 }), false);
  assert.equal(f.hold({ id: "2", kind: "site-down", title: "x", at: 1 }), true);
  assert.equal(f.snapshot().session.project, "sklep b");
  f.finish();
});
