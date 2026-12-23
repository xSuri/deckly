"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { GitHub, readAnswer, readChecks, findGh, problemOf } = require("../lib/github");
const { guestMessage } = require("../lib/security");

const run = (name, status, conclusion = null, extra = {}) => ({ __typename: "CheckRun", name, status, conclusion, startedAt: "2026-12-23T10:00:00Z", completedAt: status === "COMPLETED" ? "2026-12-23T10:02:00Z" : null, detailsUrl: `https://github.com/o/r/actions/runs/1/job/${name}`, ...extra });
const rollup = (state, nodes, totalCount = nodes.length) => ({ state, contexts: { totalCount, nodes } });
const pull = (oid, checks, extra = {}) => ({ id: "PR_1", number: 7, title: "Koszyk", url: "https://github.com/o/r/pull/7", isDraft: false, updatedAt: "2026-12-23T10:00:00Z", mergeable: "MERGEABLE", reviewDecision: null, author: { login: "ada" }, repository: { nameWithOwner: "o/r" }, commits: { nodes: [{ commit: { oid, statusCheckRollup: checks } }] }, ...extra });
const answer = (mine = [], review = [], repos = []) => ({ viewer: { login: "ada", pullRequests: { nodes: mine }, repositories: { nodes: repos } }, search: { nodes: review } });
const RUN = rollup("PENDING", [run("a", "COMPLETED", "SUCCESS"), run("b", "IN_PROGRESS")]);
const OK = rollup("SUCCESS", [run("a", "COMPLETED", "SUCCESS"), run("b", "COMPLETED", "SKIPPED")]);
const FAIL = rollup("FAILURE", [run("a", "COMPLETED", "SUCCESS"), run("b", "COMPLETED", "FAILURE")]);

test("GitHub: stan testów z odpowiedzi API", () => {
  assert.equal(readChecks(null), null);
  assert.deepEqual(readChecks(RUN), { state: "run", total: 2, done: 1, failed: [], ms: 0, at: Date.parse("2026-12-23T10:02:00Z"), url: "" });
  assert.deepEqual(readChecks(OK), { state: "ok", total: 2, done: 2, failed: [], ms: 120000, at: Date.parse("2026-12-23T10:02:00Z"), url: "" });
  assert.deepEqual(readChecks(FAIL), { state: "fail", total: 2, done: 2, failed: ["b"], ms: 120000, at: Date.parse("2026-12-23T10:02:00Z"), url: "https://github.com/o/r/actions/runs/1/job/b" });
  assert.equal(readChecks(rollup("PENDING", [run("a", "COMPLETED", "SUCCESS")], 80)).state, "run", "więcej testów niż na liście");
  assert.equal(readChecks(rollup("PENDING", [{ __typename: "StatusContext", context: "ci", state: "PENDING", targetUrl: "https://ci.example" }])).state, "run");
  assert.equal(readChecks(rollup("FAILURE", [{ __typename: "StatusContext", context: "ci", state: "FAILURE", createdAt: "2026-12-23T10:02:00Z" }])).at, Date.parse("2026-12-23T10:02:00Z"), "stary błąd da się poznać po czasie");
  assert.equal(readChecks(rollup("FAILURE", [run("x", "COMPLETED", "FAILURE", { detailsUrl: "javascript:alert(1)" })])).url, "");
});

test("GitHub: do panelu idzie tylko lista pól, bez podwójnych PR-ów i bez obcych adresów", () => {
  const repo = { id: "R_1", nameWithOwner: "o/r", url: "https://github.com/o/r", defaultBranchRef: { name: "main", target: { oid: "x", statusCheckRollup: OK } } };
  const data = readAnswer(answer([pull("a", OK, { mergeable: "CONFLICTING", reviewDecision: "CHANGES_REQUESTED" })], [pull("a", OK), pull("b", null, { id: "PR_2" }), pull("c", null, { id: "PR_3", url: "file:///c:/x" })], [repo, { id: "R_2", nameWithOwner: "o/empty", url: "https://github.com/o/empty", defaultBranchRef: null }]));
  assert.deepEqual([data.mine.length, data.review.map((p) => p.id), data.repos.map((r) => r.repo)], [1, ["PR_2"], ["o/r"]]);
  assert.deepEqual([data.mine[0].conflict, data.mine[0].review], [true, "fix"]);
  assert.throws(() => readAnswer({}));
});

test("GitHub: wyłączony nie pyta, a po wyłączeniu niczego nie pamięta", async () => {
  let on = false;
  let asked = 0;
  const sent = [];
  const g = new GitHub({ enabled: () => on, ask: async () => (asked++, answer([pull("a", OK)])), broadcast: (m) => sent.push(m) });
  await g.tick();
  assert.equal(asked, 0);
  on = true;
  await g.toggled();
  assert.equal(asked, 1);
  assert.equal(g.snapshot().mine.length, 1);
  assert.equal("oid" in g.snapshot().mine[0], false);
  on = false;
  await g.toggled();
  assert.deepEqual([g.snapshot().mine, g.snapshot().login, sent.at(-1).on], [[], "", false]);
  assert.equal(asked, 1);
});

test("GitHub: odpowiedź, która przyszła po wyłączeniu, przepada", async () => {
  let on = true;
  let give;
  const g = new GitHub({ enabled: () => on, ask: () => new Promise((resolve) => (give = resolve)) });
  const first = g.read();
  await Promise.resolve();
  on = false;
  g.toggled();
  give(answer([pull("a", OK)]));
  await first;
  on = true;
  assert.equal(g.snapshot().ready, false);
});

test("GitHub: powiadomienie dopiero po drugim zgodnym odczycie i tylko raz", async () => {
  const events = [];
  let next;
  const g = new GitHub({ enabled: () => true, notify: () => true, ask: async () => next, onEvent: (e) => events.push(`${e.kind} ${e.pull.id}`) });
  const read = (data) => ((next = data), g.read());
  await read(answer([pull("a", OK)]));
  await read(answer([pull("a", OK)]));
  assert.deepEqual(events, [], "stan zastany przy włączeniu to nie nowość");
  await read(answer([pull("b", RUN)]));
  await read(answer([pull("b", OK)]));
  assert.deepEqual(events, [], "reszta testów mogła się jeszcze nie zacząć");
  await read(answer([pull("b", RUN)]));
  await read(answer([pull("b", FAIL)]));
  assert.equal(g.every(), 20e3);
  await read(answer([pull("b", FAIL)]));
  await read(answer([pull("b", FAIL)]));
  assert.deepEqual(events, ["fail PR_1"]);
  await read(answer([pull("c", OK)]));
  await read(answer([pull("c", OK)], [pull("z", null, { id: "PR_9" })]));
  assert.deepEqual(events, ["fail PR_1", "ok PR_1", "review PR_9"], "nowy commit z szybkimi testami też się liczy");
});

test("GitHub: jak często pyta", async () => {
  let watched = true;
  let notify = false;
  let fail = "";
  let next = answer([pull("a", OK)]);
  const g = new GitHub({ enabled: () => true, notify: () => notify, wanted: () => watched, ask: async () => { if (fail) throw Object.assign(new Error("gh"), { problem: fail }); return next; } });
  await g.read();
  assert.equal(g.every(), 60e3);
  watched = false;
  assert.equal(g.every(), Infinity, "nikt nie patrzy i nikt nie czeka na powiadomienie");
  notify = true;
  assert.equal(g.every(), 180e3);
  next = answer([pull("a", RUN)]);
  await g.read();
  assert.equal(g.every(), 20e3);
  watched = true;
  fail = "offline";
  await g.read();
  assert.deepEqual([g.every(), g.snapshot().problem, g.snapshot().mine.length], [60e3, "offline", 1], "chwilowy brak sieci zostawia ostatnie dane");
  fail = "login";
  await g.read();
  assert.equal(g.every(), 300e3);
});

test("GitHub: skąd bierze program gh i jak rozpoznaje kłopot", () => {
  const env = { PATH: "C:\\bin;.;relative", ProgramFiles: "C:\\Program Files" };
  assert.equal(findGh({ env, platform: "win32", has: (f) => f === "C:\\Program Files\\GitHub CLI\\gh.exe" }), "C:\\Program Files\\GitHub CLI\\gh.exe");
  const seen = [];
  assert.equal(findGh({ env, platform: "win32", has: (f) => (seen.push(f), false) }), "");
  assert.ok(seen.every((f) => /^C:\\/.test(f)), "bez folderu bieżącego i ścieżek względnych");
  assert.equal(findGh({ platform: "linux", which: (name) => `/usr/bin/${name}` }), "/usr/bin/gh");
  assert.equal(problemOf({ code: 4 }), "login");
  assert.equal(problemOf({ code: 1 }, "gh: Bad credentials (HTTP 401)"), "login");
  assert.equal(problemOf({ code: 1 }, "gh: API rate limit exceeded"), "limit");
  assert.equal(problemOf({ code: 1 }, "error connecting to api.github.com"), "offline");
});

test("GitHub: gość nie dostaje niczego", () => {
  assert.equal(guestMessage({ type: "github", mine: [] }, () => new Set()), null);
});
