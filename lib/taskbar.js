"use strict";

const { limitShort, rateText } = require("./fmt");
const { tr, comma } = require("./i18n");

const GAUGE = { cpu: "#22d3ee", ram: "#a78bfa", gpu: "#f472b6", vram: "#c084fc", down: "#22d3ee", up: "#a78bfa", warm: "#fb923c", hot: "#fb7185" };
const SINGLE = { cyan: "#22d3ee", violet: "#a78bfa", green: "#4ade80", amber: "#fbbf24", rose: "#f472b6" };
const TASKBAR = { rows: ["cpu", "gpu"], chart: "area", motion: "roll", color: "multi", temp: true, claude: false, codex: false, agent: "claude", peek: true };
const AGENTS = { claude: { name: "Claude", tone: "#e0875f" }, codex: { name: "Codex", tone: "#8b9cff" } };

const DONE_TONE = "#4ade80";

const agentReady = (snap) => Boolean(snap?.installed && snap.on !== false);

function shownAgents(prefs, snaps) {
  const list = Object.keys(AGENTS).filter((id) => prefs?.[id] && agentReady(snaps?.[id]));
  return { list, active: list.includes(prefs?.agent) ? prefs.agent : list[0] || "" };
}

function agentSwap({ list, active }) {
  return list.length > 1 ? { active, list: list.map((id) => ({ id, name: AGENTS[id].name, color: AGENTS[id].tone })) } : null;
}

function agentGaugeItems(snap, agent = "claude", { keep = false } = {}) {
  if (!agentReady(snap)) return null;
  const base = AGENTS[agent].tone;
  const c = snap.counts || { busy: 0, waiting: 0, idle: 0 };
  const total = c.busy + c.waiting + c.idle;
  const tone = (v) => (v >= 90 ? GAUGE.hot : v >= 75 ? GAUGE.warm : base);
  const rows = [];
  const u = snap.usage;
  const lims = [u?.week && { label: limitShort(u.week.span, true), pct: u.week.pct }, u?.five && { label: limitShort(u.five.span, false), pct: u.five.pct }].filter(Boolean);
  if (lims.length) {
    const l = lims.reduce((a, b) => (b.pct > a.pct ? b : a));
    rows.push({ label: l.label, value: l.pct, max: 100, text: `${l.pct}%`, color: tone(l.pct) });
  }
  if (total || rows.length || keep) {
    rows.push({
      label: tr("SESJE"),
      text: String(total),
      value: c.busy + c.waiting,
      max: Math.max(1, total),
      color: c.waiting ? GAUGE.hot : base,
      counts: [
        { icon: "dot", n: c.waiting, color: GAUGE.hot, strong: true },
        { icon: "spin", n: c.busy, color: base },
        { icon: "check", n: c.idle, color: DONE_TONE },
      ],
    });
  }
  return rows.length ? rows : null;
}

function gaugeItems(stats, prefs = {}, net = null) {
  if (!stats || !Number.isFinite(stats.cpu)) return null;
  const p = { ...TASKBAR, ...(prefs || {}) };
  const single = Object.hasOwn(SINGLE, p.color) ? SINGLE[p.color] : /^#[0-9a-f]{6}$/i.test(String(p.color)) ? String(p.color).toLowerCase() : null;
  const base = (k) => single || GAUGE[k];
  const tone = (v, color, warm, hot) => (v >= hot ? GAUGE.hot : v >= warm ? GAUGE.warm : color);
  const pct = (label, v, color) => {
    const n = Math.max(0, Math.min(100, Math.round(v)));
    return { label, value: n, max: 100, text: `${n}%`, color: tone(n, color, 75, 90), spark: true };
  };
  const temp = (item, v, warm, hot) => {
    if (p.temp === false || !Number.isFinite(v)) return item;
    const t = Math.max(0, Math.min(150, Math.round(v)));
    const color = tone(t, null, warm, hot);
    return { ...item, extra: { text: `${t}°`, value: t, ...(color && { color }) } };
  };
  const gb = (v) => `${(Math.round(v * 10) / 10).toFixed(1).replace(".", comma())}G`;
  const g = stats.gpu;
  const hasGpu = Boolean(g && Number.isFinite(g.util));
  const rows = Array.isArray(p.rows) && p.rows.length ? p.rows : TASKBAR.rows;
  const items = [];
  const add = (item) => item && !items.some((i) => i.label === item.label) && items.push(item);
  const ram = () => ({ ...pct("RAM", stats.ram, base("ram")), ...(Number.isFinite(stats.ramUsed) && { extra: { text: gb(stats.ramUsed), value: stats.ramUsed } }) });
  for (const row of rows) {
    if (row === "cpu") add(temp(pct("CPU", stats.cpu, base("cpu")), stats.cpuTemp, 80, 90));
    else if (row === "gpu") {
      if (hasGpu) add(temp(pct("GPU", g.util, base("gpu")), g.temp, 70, 83));
      else if (Number.isFinite(stats.ram) && !rows.includes("ram")) add(ram());
    } else if (row === "ram" && Number.isFinite(stats.ram)) add(ram());
    else if (row === "vram" && hasGpu && g.memTotal > 0 && Number.isFinite(g.memUsed)) {
      add({ ...pct("VRAM", (100 * g.memUsed) / g.memTotal, base("vram")), extra: { text: gb(g.memUsed), value: g.memUsed } });
    } else if (row === "net" && net && Number.isFinite(net.rx) && Number.isFinite(net.tx)) {
      const up = single ? "#94a3b8" : GAUGE.up;
      add({
        label: tr("SIEĆ"),
        value: Math.round(net.rx),
        value2: Math.round(net.tx),
        max: 1,
        auto: true,
        text: `↓${rateText(net.rx)}`,
        color: base("down"),
        color2: up,
        spark: true,
        extra: { text: `↑${rateText(net.tx)}`, value: Math.round(net.tx), color: up },
      });
    }
  }
  return items.length ? items.slice(0, 4) : null;
}

function gaugeLook(prefs = {}) {
  const p = { ...TASKBAR, ...(prefs || {}) };
  return { chart: p.chart, motion: p.motion };
}

module.exports = {
  GAUGE,
  AGENTS,
  agentGaugeItems,
  agentSwap,
  shownAgents,
  gaugeItems,
  gaugeLook,
};
