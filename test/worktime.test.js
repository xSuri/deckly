"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { WorkTime } = require("../lib/worktime");

const MIN = 60e3;

function work(extra = {}) {
  const box = { on: true, at: new Date(2026, 11, 23, 10, 0).getTime(), active: [], sent: [] };
  box.time = new WorkTime({ enabled: () => box.on, active: () => box.active, now: () => box.at, broadcast: (m) => box.sent.push(m), ...extra });
  box.pass = (minutes, active) => {
    if (active) box.active = active;
    for (let i = 0; i < minutes * 2; i++) {
      box.at += MIN / 2;
      box.time.tick();
    }
  };
  box.today = () => Object.fromEntries(box.time.snapshot().today.map((p) => [p.name, p.ms / MIN]));
  box.time.tick();
  return box;
}

test("Czas pracy: liczy projekt z pracującej sesji, a krótka przerwa się wlicza", () => {
  const w = work();
  w.pass(20.5, ["sklep"]);
  assert.deepEqual(w.today(), { sklep: 20 });
  w.pass(6, []);
  w.pass(10, ["sklep"]);
  assert.deepEqual(w.today(), { sklep: 36 }, "sześć minut na przeczytanie odpowiedzi to też praca");
  w.pass(30, []);
  w.pass(10.5, ["sklep"]);
  assert.deepEqual(w.today(), { sklep: 46 }, "pół godziny ciszy już nie");
});

test("Czas pracy: dwa projekty naraz liczą się osobno, a uśpienie nie", () => {
  const w = work();
  w.pass(10.5, ["a", "b", "a"]);
  assert.deepEqual(w.today(), { a: 10, b: 10 });
  w.at += 8 * MIN;
  w.time.tick();
  w.pass(1);
  assert.deepEqual(w.today(), { a: 11, b: 11 });
});

test("Czas pracy: północ dzieli czas między dni", () => {
  const w = work();
  w.at = new Date(2026, 11, 23, 23, 50).getTime();
  w.time.tick();
  w.pass(20.5, ["a"]);
  const [p] = w.time.report("2026-12-23", "2026-12-24");
  assert.deepEqual(Object.entries(p.days).map(([d, ms]) => [d, ms / MIN]), [["2026-12-23", 9.5], ["2026-12-24", 10.5]]);
});

test("Czas pracy: zmiana nazwy łączy projekty i działa dla następnych sesji", () => {
  const w = work();
  w.pass(10.5, ["sklep-v2"]);
  w.pass(5, ["Klient A"]);
  w.time.rename("sklep-v2", "Klient A");
  assert.deepEqual(Object.keys(w.today()), ["Klient A"]);
  w.pass(5, ["sklep-v2"]);
  assert.deepEqual(Object.keys(w.today()), ["Klient A"]);
  w.time.rename("Klient A", "sklep-v2");
  w.pass(5, ["sklep-v2"]);
  assert.deepEqual(Object.keys(w.today()), ["sklep-v2"], "powrót do starej nazwy nie robi pętli");
  assert.throws(() => w.time.rename("nie ma", "x"), { status: 404 });
  assert.throws(() => w.time.rename("sklep-v2", "  "), { status: 400 });
});

test("Czas pracy: poprawka dnia, usunięcie i złe dane", () => {
  const w = work();
  w.time.set("Klient A", "2026-12-22", 90);
  assert.equal(w.time.report("2026-12-01", "2026-12-31")[0].ms, 90 * MIN);
  w.time.set("Klient A", "2026-12-22", 0);
  assert.deepEqual(w.time.report("2026-12-01", "2026-12-31"), []);
  for (const args of [["", "2026-12-22", 5], ["a", "2026-12-24", 5], ["a", "wczoraj", 5], ["a", "2026-12-22", -1], ["a", "2026-12-22", 1441], ["a", "2026-12-22", "x"]]) assert.throws(() => w.time.set(...args), { status: 400 });
  assert.throws(() => w.time.report("2026-12-31", "2026-12-01"), { status: 400 });
  w.time.set("a", "2026-12-22", 5);
  w.time.drop("a");
  assert.throws(() => w.time.drop("a"), { status: 404 });
});

test("Czas pracy: projekt może się nazywać jak wbudowana właściwość", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-work-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ["constructor", "__proto__", "toString"]) {
    const w = work({ dir });
    w.pass(10.5, [name]);
    w.time.stop();
    const again = work({ dir }).time;
    assert.deepEqual(again.report("2026-12-01", "2026-12-31").map((p) => [p.name, p.ms / MIN]), [[name, 10]]);
    again.rename(name, "Klient");
    assert.equal(again.nameOf(name), "Klient");
    again.set(name, "2026-12-22", 5);
    again.drop(name);
    again.drop("Klient");
  }
  assert.equal({}.Klient, undefined);
});

test("Czas pracy: wyłączony nie liczy, a plik wraca po ponownym uruchomieniu", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-work-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const w = work({ dir });
  w.on = false;
  w.pass(10, ["a"]);
  assert.deepEqual(w.time.report("2026-12-01", "2026-12-31"), []);
  w.on = true;
  w.pass(10.5, ["a"]);
  w.time.rename("a", "b");
  w.time.stop();
  const again = work({ dir });
  assert.deepEqual(again.today(), { b: 10 });
  assert.equal(again.time.nameOf("a"), "b");
});
