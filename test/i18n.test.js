"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const i18n = require("../lib/i18n");
const flyout = require("../lib/flyout");
const taskbar = require("../lib/taskbar");
const desktop = require("../lib/desktop");
const { check } = require("../scripts/i18n");

const FOREIGN = i18n.LANGS.filter((x) => x !== "pl");

function inLang(code, fn) {
  i18n.setLang(code);
  try {
    return fn();
  } finally {
    i18n.setLang("pl");
  }
}

function cuts(fn) {
  const slice = String.prototype.slice;
  const found = [];
  String.prototype.slice = function (from, to) {
    const text = String(this);
    if (from === 0 && to >= 10 && text.length > to) found.push(`${to}: ${text}`);
    return slice.call(this, from, to);
  };
  try {
    return { value: fn(), found };
  } finally {
    String.prototype.slice = slice;
  }
}

const now = Date.parse("2026-12-14T12:00:00");
const GB = 1024 ** 3;

function pcSamples() {
  const long = Array.from({ length: 1700 }, (_, i) => ({ t: now - (1700 - i) * 2000, cpu: i === 900 ? 100 : 40, gpu: i === 900 ? 100 : 30, ram: 40 }));
  const full = {
    name: "PC",
    now,
    long,
    cores: [100, 20, 20, 20],
    stats: { cpu: 100, ram: 100, ramUsed: 127.9, ramTotal: 128, uptime: 400 * 86400, cores: 128, cpuTemp: 100, gpu: { name: "NVIDIA GeForce RTX 4070", util: 100, temp: 100, power: 450, memUsed: 23.9, memTotal: 24, fan: 100, clock: 2950 } },
    sys: {
      procs: [
        { name: "chrome", desc: "Google Chrome", cpu: 100, mem: 12.4 * GB },
        { name: "dwm", desc: "Desktop Window Manager", cpu: 88, mem: 10 * GB },
      ],
      volumes: [
        { id: "C:", type: 3, size: 1900 * GB, free: 123.4 * GB },
        { id: "D:", type: 3, size: 1900 * GB, free: 100.4 * GB },
      ],
    },
    dev: [{ port: 65535, app: "node", label: "dashboard" }],
    windowed: new Set(["chrome", "dwm"]),
    net: { rx: 123.4 * 1024 ** 2, tx: 123.4 * 1024 ** 2 },
    netHist: { rx: Array(60).fill(123.4 * 1024 ** 2), tx: Array(60).fill(123.4 * 1024 ** 2) },
  };
  const calm = { ...full, long: [], sys: { procs: [{ name: "a", desc: "Desktop Window Manager", cpu: 0, mem: 0 }], volumes: full.sys.volumes }, dev: [], netHist: null, disks: ["C"] };
  const busyHour = { ...calm, long };
  const services = { ...full, dev: [{ port: 5432, app: "PostgreSQL", kind: "service" }], stats: { ...full.stats, gpu: { ...full.stats.gpu, power: NaN } } };
  return [full, calm, busyHour, services, { stats: { cpu: 5, ram: 20 }, now }];
}

function claudeSamples() {
  const week = { pct: 85, resets: Date.parse("2026-12-16T05:00:00") };
  const five = { pct: 42, resets: now + 3 * 3600e3 };
  const base = {
    installed: true,
    counts: { busy: 2, waiting: 3, idle: 4 },
    account: "ok",
    sessions: [
      { project: "deckly", status: "waiting", pid: 123 },
      { project: "deckly", status: "busy", pid: 124, bg: 12 },
      { project: "deckly", status: "idle", pid: 125 },
      { project: "deckly", status: "busy", pid: 126, bg: 1 },
    ],
    usage: { plan: "Max 20x", at: now, week, five, scoped: [{ name: "Opus", pct: 33, resets: week.resets }], meter: { warning: 75, critical: 90 } },
    tokens: {
      today: { total: 155_231_469, out: 793_626 },
      five: { total: 123_400_000, out: 1 },
      week: { total: 3_447_352_900, out: 170_266_191 },
      month: { total: 9_800_000_000, out: 440_000_000, days: 12, start: Date.parse("2026-12-01T00:00:00") },
      models: [{ name: "Opus 5.5", pct: 95 }, { name: "Sonnet 5.5", pct: 4 }],
      hours: [0, 155_000_000, 10],
    },
    where: { basis: "account", cc: 83, rows: [{ key: "cc-vscode", name: "VS Code", pct: 66 }, { key: "cc-desktop", name: "Claude", pct: 17 }, { key: "chat", name: "Chats", pct: 1 }] },
  };
  const { usage, tokens } = base;
  return [
    base,
    { ...base, usage: { ...usage, five: null, week: { pct: 20, resets: week.resets } } },
    { ...base, usage: { ...usage, week: { pct: 100, resets: week.resets }, five: { pct: 100, resets: five.resets }, scoped: null }, sessions: base.sessions.slice(1) },
    { ...base, usage: { ...usage, week: { pct: 0, renewed: true }, scoped: null, five: null }, where: { ...base.where, basis: "tokens", cc: null } },
    { ...base, usage: { ...usage, week: { pct: 3, resets: now + 7 * 864e5 - 3600e3 }, five: null }, tokens: { ...tokens, hours: [0, 5], models: [tokens.models[0]] }, counts: { busy: 1, waiting: 0, idle: 1 }, sessions: base.sessions.slice(2, 3) },
    { installed: true, account: "denied", counts: { busy: 0, waiting: 0, idle: 0 }, sessions: [] },
  ];
}

function codexSamples() {
  const [base] = claudeSamples();
  const { week, five } = base.usage;
  const D = 864e5;
  const usage = { plan: "Enterprise", model: "GPT-6.3 Astra", at: now, scoped: [{ name: "GPT-6 Mini", pct: 12, resets: week.resets, span: 14 * D }], five: { ...five, span: D / 4.8 }, week: { ...week, span: 7 * D } };
  const tokens = { ...base.tokens, models: [{ name: "GPT-6.3 Astra", pct: 95 }, { name: "GPT-6 Mini", pct: 5 }] };
  const common = { ...base, on: true, sessions: base.sessions.map(({ pid, ...s }, i) => ({ ...s, key: i + 1, bg: 0 })), tokens, where: { basis: "tokens", cc: null, rows: [{ key: "cc-vscode", name: "VS Code", pct: 60 }, { key: "cc-desktop", name: i18n.tr("Aplikacja Codex"), pct: 40 }] } };
  return [
    { ...common, usage },
    { ...common, usage: { ...usage, week: { ...week, span: 30 * D }, five: null } },
    { ...common, usage: { ...usage, week: { ...week, pct: 100, span: 14 * D }, five: { ...five, pct: 100, span: D } }, tokens: { ...tokens, month: { ...tokens.month, days: 1 } } },
    { ...common, usage: null, tokens: null, sessions: [], counts: { busy: 0, waiting: 0, idle: 0 }, where: null },
  ];
}

test("languages: every text is translated, placeholders match", () => {
  assert.deepEqual(check(), []);
});

for (const code of i18n.LANGS) {
  test(`flyouts fit without cutting: ${code}`, () => {
    const details = inLang(code, () => [...pcSamples().map((s) => cuts(() => flyout.gaugeDetail(s))), ...claudeSamples().map((s) => cuts(() => flyout.agentDetail(s, { now, other: "codex" }))), ...codexSamples().map((s) => cuts(() => flyout.agentDetail(s, { agent: "codex", other: "claude", now })))]);
    const bad = new Set();
    for (const { value, found } of details) {
      for (const f of found) bad.add(`cut at ${f}`);
      for (const t of value.tiles) {
        if (t.label.length > 24) bad.add(`label ${t.label.length}: ${t.label}`);
        if (t.sub.length > 30) bad.add(`sub ${t.sub.length}: ${t.sub}`);
        for (const h of [t.hint, t.hintH]) if (h?.length > 55) bad.add(`hint ${h.length}: ${h}`);
        for (const r of t.more || []) if (/undefined|NaN/.test(`${r.k} ${r.v}`)) bad.add(`row ${r.k} ${r.v}`);
      }
      if (value.hint.length > 55) bad.add(`footer ${value.hint.length}: ${value.hint}`);
      for (const n of value.notes || []) if (n.length > 60) bad.add(`note ${n.length}: ${n}`);
    }
    assert.deepEqual([...bad], []);
  });

  test(`icon menu, jump list and taskbar labels are short: ${code}`, () => {
    const bad = [];
    inLang(code, () => {
      for (const admin of ["off", "starting", "on"]) {
        const menu = desktop.hostMenu({ taskbar: true, tbClaude: true, tbCodex: true, admin, adminMode: "uac", quick: [{ id: "quick:1", text: "X" }], sponsor: "https://github.com/sponsors/x" });
        for (const i of menu) {
          if (typeof i !== "object") continue;
          if ((i.text || i.section).length > 24) bad.push(i.text || i.section);
          if (i.id === "admin" && i.hint?.length > 17) bad.push(i.hint);
        }
      }
      for (const t of desktop.jumpList({ admin: "on" }).tasks) if (t.title.length > 24) bad.push(t.title);
      for (const i of taskbar.agentGaugeItems(claudeSamples()[0])) if (i.label.length > 6) bad.push(i.label);
      for (const i of taskbar.agentGaugeItems(claudeSamples()[1])) if (i.label.length > 6) bad.push(i.label);
      for (const s of codexSamples()) for (const i of taskbar.agentGaugeItems(s, "codex", { keep: true })) if (i.label.length > 6) bad.push(i.label);
      const net = taskbar.gaugeItems({ cpu: 1, ram: 1 }, { rows: ["net"] }, { rx: 123.4 * 1024 ** 2, tx: 5 });
      for (const i of net) {
        if (i.label.length > 6) bad.push(i.label);
        if (i.text.length > 8) bad.push(i.text);
      }
      const tip = cuts(() => desktop.tipText({ addr: "192.168.100.100:7788", count: 12 }));
      bad.push(...tip.found);
    });
    assert.deepEqual(bad, []);
  });
}

test("Claude Code status line works in every language", () => {
  const { statusLineScript } = require("../lib/claude");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-lang-"));
  try {
    const seen = new Set();
    for (const code of i18n.LANGS) {
      const file = path.join(dir, `${code}.js`);
      fs.writeFileSync(file, inLang(code, () => statusLineScript()));
      const input = JSON.stringify({ model: { display_name: "Opus" }, workspace: { current_dir: dir }, context_window: { used_percentage: 12 }, rate_limits: { seven_day: { used_percentage: 40, resets_at: Math.round(Date.now() / 1000) + 86400 } } });
      const out = execFileSync(process.execPath, [file], { input, encoding: "utf8", env: { ...process.env, USERPROFILE: dir, HOME: dir } });
      assert.ok(out.trim(), `status line in ${code}`);
      seen.add(out);
    }
    assert.equal(seen.size, i18n.LANGS.length, "each language says it differently");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("built-in pages change language, own names stay", () => {
  const { relabelConfig } = require("../lib/seed");
  const label = i18n.relabeler([i18n.N("Szybkie akcje")]);
  const en = inLang("en", () => label("Szybkie akcje"));
  assert.equal(en, "Quick actions");
  assert.equal(inLang("de", () => label(en)), inLang("de", () => i18n.tr("Szybkie akcje")), "from any language to the current one");
  assert.equal(inLang("en", () => label("Moja strona")), "Moja strona");
  assert.equal(typeof relabelConfig, "function");
});

test("panel dictionary script is safe to load as a script", () => {
  for (const code of FOREIGN) {
    const js = inLang(code, () => i18n.panelScript());
    assert.ok(!/<\//.test(js), "no closing tags inside");
    const window = {};
    new Function("window", js)(window);
    assert.equal(window.DECKLY_LANG.lang, code);
    assert.ok(Object.keys(window.DECKLY_LANG.dict).length > 2000);
  }
  i18n.setLang("pl");
});
