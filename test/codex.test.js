"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { CodexLog, codexModelName, codexPlace, approvalWait } = require("../lib/codex-log");
const { CodexAgents } = require("../lib/codex");
const { validateTaskbar } = require("../lib/validate");
const sec = require("../lib/security");
const taskbar = require("../lib/taskbar");
const flyout = require("../lib/flyout");

const SECRET = "SECRET-CONVERSATION-TEXT";
const NOW = new Date(2026, 11, 14, 12, 0).getTime();
const ID = "0199aaaa-bbbb-7ccc-8ddd-000000000001";
const ID2 = "0199aaaa-bbbb-7ccc-8ddd-000000000002";
const HOME = "C:\\Users\\someone\\work\\deckly";

function home(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-codex-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "sessions", "2026", "12", "14"), { recursive: true });
  fs.mkdirSync(path.join(root, "archived_sessions"));
  fs.mkdirSync(path.join(root, "thread-writer-locks"));
  fs.writeFileSync(path.join(root, "auth.json"), JSON.stringify({ tokens: { access_token: "SECRET-LOGIN" } }));
  const clock = { now: NOW };
  const iso = (at) => new Date(at).toISOString();
  const entry = (type, payload, at = clock.now) => `${JSON.stringify({ timestamp: iso(at), type, payload })}\n`;
  const file = (id = ID, dir = path.join("sessions", "2026", "12", "14")) => path.join(root, dir, `rollout-2026-12-14T11-00-00-${id}.jsonl`);
  const add = (id, ...lines) => fs.appendFileSync(file(id), lines.join(""));
  const meta = (id, more = {}) => entry("session_meta", { id, timestamp: iso(NOW - 60e3), cwd: HOME, originator: "codex_vscode", source: "vscode", base_instructions: { text: SECRET }, ...more }, NOW - 60e3);
  const context = (more = {}) => entry("turn_context", { cwd: HOME, approval_policy: "on-request", model: "gpt-6.3-astra", ...more });
  const event = (type, more = {}) => entry("event_msg", { type, ...more });
  const call = (name, id, args = {}) => entry("response_item", { type: "function_call", name, call_id: id, arguments: JSON.stringify({ text: SECRET, ...args }) });
  const output = (id) => entry("response_item", { type: "function_call_output", call_id: id, output: SECRET });
  const usage = (input, cached, output, total) => ({ last_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output, reasoning_output_tokens: 0 }, total_token_usage: { total_tokens: total } });
  const limits = (five, week, more = {}) => ({
    limit_id: "codex",
    plan_type: "plus",
    primary: { used_percent: five, window_minutes: 300, resets_at: Math.round((NOW + 2 * 3600e3) / 1000) },
    secondary: { used_percent: week, window_minutes: 10080, resets_at: Math.round((NOW + 3 * 864e5) / 1000) },
    ...more,
  });
  const lock = (id) => fs.writeFileSync(path.join(root, "thread-writer-locks", `${id}.lock`), "");
  const log = (cacheFile = "") => new CodexLog({ root, cacheFile, now: () => clock.now });
  return { root, clock, entry, file, add, meta, context, event, call, output, usage, limits, lock, log };
}

test("Codex: limits, tokens and sessions come from local files", async (t) => {
  const x = home(t);
  fs.writeFileSync(path.join(x.root, "session_index.jsonl"), `${JSON.stringify({ id: ID, thread_name: "Landing page" })}\n`);
  x.add(ID, x.meta(ID), x.context(), x.event("task_started"), x.event("user_message", { message: SECRET }), x.event("token_count", { info: x.usage(1000, 600, 50, 1050), rate_limits: x.limits(34, 12) }));
  x.lock(ID);
  const log = x.log();
  await log.refresh();

  const u = log.usage(NOW);
  assert.equal(u.plan, "Plus");
  assert.equal(u.model, "GPT-6.3 Astra");
  assert.deepEqual([u.five.pct, u.week.pct], [34, 12]);
  assert.equal(u.five.span, 5 * 3600e3);
  assert.ok(Math.abs(u.five.resets - (NOW + 2 * 3600e3)) < 1000);
  assert.equal(log.usage(NOW + 2.5 * 3600e3).five.renewed, true, "a window that has already reset is not shown as used");

  assert.equal(log.tokens(NOW).today.total, 1050);
  assert.equal(log.tokens(NOW).today.out, 50);

  const [s, ...rest] = log.sessions({ locks: await log.locks(), now: NOW });
  assert.equal(rest.length, 0);
  assert.deepEqual([s.name, s.project, s.status, s.place], ["Landing page", "deckly", "busy", "vscode"]);
});

test("Codex: repeated token events and a copy in the archive count once", async (t) => {
  const x = home(t);
  const count = x.event("token_count", { info: x.usage(1000, 600, 50, 1050), rate_limits: x.limits(1, 1) });
  x.add(ID, x.meta(ID), x.context(), count, count);
  const log = x.log();
  await log.refresh();
  assert.equal(log.tokens(NOW).today.total, 1050);

  x.add(ID2, x.meta(ID2, { forked_from_id: ID }), x.context(), count, x.event("token_count", { info: x.usage(2000, 0, 10, 3060) }));
  log.countedAt = 0;
  await log.refresh();
  assert.equal(log.tokens(NOW).today.total, 1050 + 2010, "a forked session repeats the history of the first one");

  fs.renameSync(x.file(ID), x.file(ID, "archived_sessions"));
  log.walkedAt = 0;
  log.countedAt = 0;
  await log.refresh();
  assert.equal(log.tokens(NOW).today.total, 3060);
  assert.equal(log.sessions({ now: NOW }).length, 1, "an archived session is not open");
});

test("Codex: only new bytes are read and a half written line waits for its end", async (t) => {
  const x = home(t);
  x.add(ID, x.meta(ID), x.context());
  const log = x.log();
  await log.refresh();
  const line = x.event("token_count", { info: x.usage(100, 0, 5, 105), rate_limits: x.limits(50, 20) });
  fs.appendFileSync(x.file(), line.slice(0, 60));
  await log.refresh();
  assert.equal(log.usage(NOW), null);
  fs.appendFileSync(x.file(), line.slice(60));
  await log.refresh();
  assert.equal(log.usage(NOW).five.pct, 50);
  assert.equal(log.files.values().next().value.off, fs.statSync(x.file()).size);
});

test("Codex: what counts as waiting for you", async (t) => {
  const asks = { policy: "on-request", reviewer: "" };
  assert.equal(approvalWait("exec_command", "{}", asks), null, "a plain command just runs");
  assert.equal(approvalWait("exec_command", '{"sandbox_permissions":"require_escalated"}', asks).why, "approval");
  assert.equal(approvalWait("exec_command", '{"sandbox_permissions":"require_escalated"}', { policy: "never" }), null);
  assert.equal(approvalWait("exec_command", "{}", { policy: "untrusted" }).why, "approval");
  assert.equal(approvalWait("request_user_input", "{}", { policy: "never" }).why, "answer");

  const x = home(t);
  x.add(ID, x.meta(ID), x.context(), x.event("task_started"), x.call("exec_command", "c1", { sandbox_permissions: "require_escalated" }));
  x.lock(ID);
  const log = x.log();
  const state = async (at) => {
    x.clock.now = at;
    await log.refresh();
    return log.sessions({ locks: await log.locks(), now: at })[0];
  };
  assert.equal((await state(NOW + 1000)).status, "busy", "the command may still start by itself");
  const s = await state(NOW + 13e3);
  assert.equal(s.status, "waiting");
  assert.equal(s.waiting, "czeka na zgodę");
  x.add(ID, x.output("c1"));
  assert.equal((await state(NOW + 14e3)).status, "busy");
  x.add(ID, x.event("task_complete", { last_agent_message: SECRET }));
  assert.equal((await state(NOW + 15e3)).status, "idle");
});

test("Codex: sub-agents are not sessions, closed sessions disappear", async (t) => {
  const x = home(t);
  x.add(ID, x.meta(ID), x.context(), x.event("task_started"), x.event("task_complete"));
  x.add(ID2, x.meta(ID2, { source: { subagent: { other: "review" } } }), x.context(), x.event("task_started"));
  x.lock(ID);
  const log = x.log();
  await log.refresh();
  assert.equal(log.sessions({ locks: await log.locks(), now: NOW }).length, 1);
  const hour = NOW + 3600e3;
  assert.equal(log.sessions({ locks: new Set([ID]), now: hour }).length, 1, "open in the app");
  assert.equal(log.sessions({ locks: new Set(), now: hour }).length, 0, "closed");
});

test("Codex: nothing private leaves the reader or reaches the disk", async (t) => {
  const x = home(t);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-codex-data-"));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  x.add(ID, x.meta(ID), x.context(), x.event("task_started"), x.event("user_message", { message: SECRET }), x.call("exec_command", "c1"), x.output("c1"), x.event("token_count", { info: x.usage(1000, 0, 50, 1050), rate_limits: x.limits(34, 12) }));
  x.lock(ID);
  let on = true;
  const sent = [];
  const agents = new CodexAgents({ root: x.root, dataDir, enabled: () => on, broadcast: (m) => sent.push(m), pids: async () => [1], now: () => x.clock.now });
  await agents.poll();
  agents.log.save(true);
  const panel = JSON.stringify([agents.snapshot(), sent]);
  for (const bad of [SECRET, "SECRET-LOGIN", ID, "someone"]) assert.ok(!panel.includes(bad), `panel: ${bad}`);
  const cache = path.join(dataDir, "codex-log.json");
  const saved = fs.readFileSync(cache, "utf8");
  for (const bad of [SECRET, "SECRET-LOGIN"]) assert.ok(!saved.includes(bad), `file: ${bad}`);

  on = false;
  await agents.toggled();
  assert.equal(agents.snapshot().usage, null);
  assert.deepEqual(agents.snapshot().sessions, []);
  assert.equal(sent.at(-1).on, false);
  for (const until = Date.now() + 5000; fs.existsSync(cache) && Date.now() < until; ) await new Promise((r) => setTimeout(r, 10));
  assert.ok(!fs.existsSync(cache), "turning it off removes the counts");
});

test("Codex: waiting at once, finished after a short pause, the first reading stays quiet", async (t) => {
  const x = home(t);
  const events = [];
  const agents = new CodexAgents({ root: x.root, enabled: () => true, onEvent: (e) => events.push(`${e.kind}:${e.session.project}`), now: () => x.clock.now });
  const one = (status) => [{ key: 1, project: "deckly", status, lastAt: x.clock.now }];
  agents.update(one("waiting"));
  assert.deepEqual(events, []);
  agents.update(one("busy"));
  agents.update(one("waiting"));
  agents.update(one("waiting"));
  assert.deepEqual(events, ["waiting:deckly"]);
  agents.update(one("busy"));
  agents.update(one("idle"), NOW);
  agents.update(one("idle"), NOW + 2000);
  assert.equal(events.length, 1);
  agents.update(one("busy"), NOW + 3000);
  agents.update(one("idle"), NOW + 4000);
  agents.update(one("idle"), NOW + 8000);
  agents.update(one("idle"), NOW + 12000);
  assert.deepEqual(events, ["waiting:deckly", "done:deckly"]);
});

test("Codex: a closed program does not leave old sessions behind", async (t) => {
  const x = home(t);
  x.add(ID, x.meta(ID), x.context(), x.event("task_started"));
  x.lock(ID);
  let pids = [1];
  const agents = new CodexAgents({ root: x.root, enabled: () => true, pids: async () => pids, now: () => x.clock.now });
  await agents.poll();
  assert.equal(agents.snapshot().counts.busy, 1);
  pids = [];
  x.clock.now = NOW + 90e3;
  await agents.poll();
  assert.equal(agents.snapshot().sessions.length, 0);
});

test("Codex: model and place names", () => {
  assert.equal(codexModelName("gpt-6.3-astra"), "GPT-6.3 Astra");
  assert.equal(codexModelName("gpt-5-codex"), "GPT-5 Codex");
  assert.equal(codexModelName("<b>"), "");
  assert.equal(codexPlace("codex_vscode", "vscode"), "vscode");
  assert.equal(codexPlace("codex_cli_rs", "cli"), "cli");
  assert.equal(codexPlace("codex_exec", "exec"), "sdk");
  assert.equal(codexPlace("Codex Desktop", "vscode"), "vscode");
});

test("taskbar: one assistant or two, the double click has something to switch", () => {
  const claude = { installed: true, counts: { busy: 1, waiting: 0, idle: 0 } };
  const codex = { installed: true, on: true, counts: { busy: 0, waiting: 0, idle: 0 } };
  const both = { claude: true, codex: true, agent: "codex" };
  assert.deepEqual(taskbar.shownAgents(both, { claude, codex }), { list: ["claude", "codex"], active: "codex" });
  assert.deepEqual(taskbar.agentSwap(taskbar.shownAgents(both, { claude, codex })).list.map((a) => a.id), ["claude", "codex"]);

  const off = taskbar.shownAgents(both, { claude, codex: { ...codex, on: false } });
  assert.deepEqual(off, { list: ["claude"], active: "claude" });
  assert.equal(taskbar.agentSwap(off), null);
  assert.deepEqual(taskbar.shownAgents({ claude: false, codex: true, agent: "claude" }, { claude, codex }), { list: ["codex"], active: "codex" });
  assert.deepEqual(taskbar.shownAgents({}, { claude, codex }), { list: [], active: "" });

  assert.equal(taskbar.agentGaugeItems(codex, "codex"), null);
  assert.equal(taskbar.agentGaugeItems(codex, "codex", { keep: true })[0].text, "0", "stays on the bar without limits and sessions");
  assert.equal(flyout.agentDetail({ ...codex, on: false }, { agent: "codex" }), null);
});

test("taskbar settings and the guest filter know Codex", () => {
  const next = validateTaskbar({ codex: true, agent: "codex" }, { claude: true });
  assert.deepEqual([next.claude, next.codex, next.agent], [true, true, "codex"]);
  assert.equal(validateTaskbar({}, { agent: "other" }).agent, "claude");
  assert.throws(() => validateTaskbar({ agent: "other" }, {}));
  assert.equal(sec.guestMessage({ type: "codex", sessions: [] }, () => new Set()), null);
});
