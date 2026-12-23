"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { FocusMode } = require("../lib/focus");
const { validateAction } = require("../lib/validate");
const { guestMessage } = require("../lib/security");
const { PresetMemory } = require("../lib/presets");

const MIN = 60e3;
const T0 = Date.UTC(2026, 11, 23, 9, 0);

function setup(t, dir = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-focus-"))) {
  const clock = { t: T0 };
  const ends = [];
  const changes = [];
  const make = () => new FocusMode({ dir, now: () => clock.t, onEnd: (r) => ends.push(r), onChange: (s) => changes.push(s) });
  const focus = make();
  t.after(() => {
    clearTimeout(focus.timer);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const pass = (minutes, f = focus) => {
    for (let i = 0; i < minutes * 4; i++) {
      clock.t += 15e3;
      f.tick();
    }
  };
  return { focus, make, clock, ends, changes, pass, dir };
}

const note = (id, kind, extra = {}) => ({ id, at: T0, kind, title: id, text: "", ...extra });

test("notices wait until the end, except what cannot wait", (t) => {
  const { focus, ends, pass } = setup(t);
  assert.equal(focus.hold(note("a", "claude-done")), false, "bez skupienia nic nie czeka");
  focus.start({ minutes: 25 });
  assert.equal(focus.hold(note("b", "claude-done")), true);
  assert.equal(focus.hold(note("c", "claude-wait")), false);
  assert.equal(focus.hold(note("d", "codex-wait")), false);
  assert.equal(focus.hold(note("e", "pin")), false);
  assert.equal(focus.hold(note("f", "timer")), false);
  assert.equal(focus.hold(note("g", "automation", { urgent: true })), false);
  assert.equal(focus.hold(note("h", "github-fail")), true);
  assert.equal(focus.snapshot().session.held, 2);
  pass(25);
  assert.equal(focus.session, null);
  assert.equal(ends.length, 1);
  assert.equal(ends[0].done, true);
  assert.equal(ends[0].ms, 25 * MIN);
  assert.deepEqual(ends[0].held.map((n) => n.id), ["b", "h"]);
  assert.deepEqual(focus.snapshot().log, [{ at: T0, ms: 25 * MIN }]);
});

test("a waiting agent can be held too, and only the newest notices are kept", (t) => {
  const { focus } = setup(t);
  focus.start({ minutes: 10, waiting: false });
  assert.equal(focus.hold(note("w", "claude-wait")), true);
  for (let i = 0; i < 60; i++) focus.hold(note(`n${i}`, "task"));
  assert.equal(focus.session.held.length, 50);
  assert.equal(focus.session.held.at(-1).id, "n59");
});

test("wrong times and a second start are refused", (t) => {
  const { focus, clock } = setup(t);
  for (const minutes of [0, -5, 481, NaN, "x", undefined]) assert.throws(() => focus.start({ minutes }), { status: 400 });
  assert.throws(() => focus.extend(300), { status: 404 });
  focus.start({ minutes: 25 });
  assert.throws(() => focus.start({ minutes: 25 }), { status: 409 });
  focus.extend(300);
  assert.equal(focus.session.ends, T0 + 30 * MIN);
  clock.t += MIN;
  for (const seconds of [0, NaN, -29 * 60, 480 * 60]) assert.throws(() => focus.extend(seconds), { status: 400 });
});

test("ending early counts only the time that passed, and under a minute counts nothing", (t) => {
  const { focus, ends, pass } = setup(t);
  focus.start({ minutes: 50 });
  pass(12);
  focus.finish();
  assert.equal(ends[0].done, false);
  assert.equal(ends[0].ms, 12 * MIN);
  focus.start({ minutes: 50 });
  focus.finish();
  assert.equal(focus.log.length, 1);
  assert.equal(focus.finish(), null);
});

test("time when the computer slept is not work", (t) => {
  const { focus, clock, ends, pass } = setup(t);
  focus.start({ minutes: 60 });
  pass(10);
  clock.t += 20 * MIN;
  focus.tick();
  pass(5);
  focus.finish();
  assert.equal(ends[0].ms, 15 * MIN);
  focus.start({ minutes: 30 });
  pass(10);
  clock.t += 10 * 60 * MIN;
  focus.tick();
  assert.equal(ends[1].done, true);
  assert.equal(ends[1].ms, 10 * MIN);
});

test("a restart keeps the session, its notices and what to bring back", (t) => {
  const { focus, make, clock, ends, pass } = setup(t);
  focus.mark(focus.start({ minutes: 30, mute: true, from: "b-1" }), { muted: true });
  focus.hold(note("x", "task"));
  pass(5);
  focus.stop();
  clock.t += 20e3;
  const next = make();
  next.load();
  t.after(() => clearTimeout(next.timer));
  assert.equal(next.session.muted, true);
  assert.equal(next.session.from, "b-1");
  assert.equal(next.snapshot().session.held, 1);
  next.stop();
  clock.t += 60 * MIN;
  const late = make();
  late.load();
  assert.equal(late.session, null);
  assert.equal(ends.at(-1).session.muted, true);
  assert.ok(ends.at(-1).ms < 6 * MIN, "czas, gdy Deckly nie działał, się nie liczy");
  assert.equal(late.log.length, 1);
});

test("a broken file starts empty and old sessions are dropped", (t) => {
  const { focus, make, clock, dir } = setup(t);
  const file = path.join(dir, "focus.json");
  for (const text of ["", "{", "null", "[]", JSON.stringify({ session: { started: "x" }, log: [{ at: 1 }, null, 5] })]) {
    fs.writeFileSync(file, text);
    const f = make();
    f.load();
    assert.equal(f.session, null);
    assert.deepEqual(f.log, []);
  }
  focus.log = [{ at: T0 - 15 * 24 * 60 * MIN, ms: MIN }, { at: T0 - MIN, ms: MIN }];
  clock.t = T0;
  focus.save();
  assert.equal(focus.log.length, 1);
});

test("the action is checked, stays out of presets and never reaches a guest", () => {
  assert.deepEqual(validateAction({ type: "focus", minutes: 50, mute: true, preset: "b-1", other: 1 }), { type: "focus", minutes: 50, mute: true, preset: "b-1" });
  assert.deepEqual(validateAction({ type: "focus", minutes: 9999 }), { type: "focus", minutes: 480 });
  assert.throws(() => validateAction({ type: "focus" }));
  assert.throws(() => validateAction({ type: "focus", minutes: 5, preset: "../x" }));
  assert.throws(() => validateAction({ type: "macro", steps: [{ action: { type: "focus", minutes: 5 } }] }));
  for (const type of ["focus-mode", "focus-done"]) assert.equal(guestMessage({ type }, () => new Set()), null);
});

test("the end of focus never closes programs the preset opened", async () => {
  const states = [{ volume: { level: 80, muted: false }, windows: new Set() }, { volume: { level: 20, muted: false }, windows: new Set(["spotify"]) }];
  const presets = new PresetMemory({ readState: async () => states.shift() });
  const action = { type: "macro", steps: [{ action: { type: "open", target: "spotify.exe" } }, { action: { type: "volume", key: "set", level: 20 } }] };
  await presets.after(await presets.before("p", action));
  assert.ok(presets.active.get("p").actions.some((x) => x.action.close), "zwykły powrót zamyka program");
  const ran = [];
  await presets.restore("p", { execute: async (a) => ran.push(a), keepPrograms: true });
  assert.deepEqual(ran, [{ type: "volume", key: "set", level: 80 }]);
});
