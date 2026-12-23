import { h, icon, swapIcon, setText, syncChildren, plural, animate, flip, EASE } from "./utils.js";
import { state, on, isGuest } from "./state.js";
import { api } from "./api.js";
import { buttonOf, checksText, taskText } from "./tasks.js";
import { waitingText } from "./page-marks.js";
import { describeAction } from "./action-types.js";
import { tr } from "./i18n.js";

const SERVERS_MS = 15000;
const RECENT_MS = 12 * 3600e3;
const STALE_MS = 30 * 60e3;
const MAX_ROWS = 3;
const CHECK_ORDER = { fail: 0, run: 1, ok: 2 };
const SESSION_ORDER = { waiting: 0, busy: 1, idle: 2 };
const SESSION_NOTE = { waiting: tr("czeka na Ciebie"), busy: tr("pracuje"), idle: tr("gotowe") };

const count = (list, key, value) => list.filter((x) => x[key] === value).length;
const byOrder = (order, key) => (a, b) => order[a[key]] - order[b[key]];

function sessionsPart(now) {
  const fresh = (s) => s.status !== "idle" || !s.lastAt || now - s.lastAt < STALE_MS;
  const list = ["claude", "codex"]
    .flatMap((id) => (state.live[id]?.sessions || []).map((s) => ({ ...s, status: SESSION_NOTE[s.status] ? s.status : "idle", id: `${id}:${s.key ?? s.pid}` })))
    .filter(fresh)
    .sort(byOrder(SESSION_ORDER, "status"));
  if (!list.length) return null;
  const waiting = count(list, "status", "waiting");
  const busy = count(list, "status", "busy");
  const n = list.length;
  return {
    icon: "bot",
    tone: waiting ? "wait" : busy ? "run" : "ok",
    title: waiting ? waitingText(waiting) : busy ? `${busy} ${plural(busy, "sesja pracuje", "sesje pracują", "sesji pracuje")}` : `${n} ${plural(n, "sesja gotowa", "sesje gotowe", "sesji gotowych")}`,
    rows: list.map((s) => ({ id: s.id, name: s.name || s.project, note: SESSION_NOTE[s.status], tone: s.status === "waiting" ? "wait" : "" })),
  };
}

function checksPart(now) {
  const worth = (what, ended) => what === "run" || (CHECK_ORDER[what] !== undefined && now - ended < RECENT_MS);
  const tasks = state.live.tasks
    .filter((t) => worth(t.state, t.startedAt + t.ms))
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((t) => ({ id: t.id, state: t.state, button: buttonOf(t.id), note: taskText(t) }))
    .filter((t) => t.button)
    .map((t) => ({ ...t, name: t.button.label || describeAction(t.button.action) }));
  const git = state.live.github?.on ? [...state.live.github.mine, ...state.live.github.repos] : [];
  const pulls = git
    .filter((x) => x.checks && worth(x.checks.state, x.checks.at))
    .map((x) => ({ id: `gh:${x.id}`, state: x.checks.state, name: `${x.repo.split("/").pop()} ${x.number ? `#${x.number}` : x.branch}`, note: checksText(x.checks) }));
  const sites = (state.live.sites?.on ? state.live.sites.sites : [])
    .filter((s) => s.state === "down" && worth("fail", s.at))
    .map((s) => ({ id: `site:${s.id}`, state: "fail", name: s.name || new URL(s.url).hostname, note: s.status ? tr`błąd ${s.status}` : tr("nie działa") }));
  const list = [...sites, ...tasks, ...pulls].sort(byOrder(CHECK_ORDER, "state"));
  if (!list.length) return null;
  const bad = count(list, "state", "fail");
  const running = count(list, "state", "run");
  return {
    icon: bad ? "circle-x" : running ? "loader-circle" : "circle-check",
    tone: bad ? "fail" : running ? "run" : "ok",
    title: bad ? `${bad} ${plural(bad, "błąd", "błędy", "błędów")}` : running ? `${running} ${plural(running, "zadanie w toku", "zadania w toku", "zadań w toku")}` : tr("Bez błędów"),
    rows: list.map((x) => ({ id: x.id, name: x.name, note: x.note, tone: x.state === "fail" ? "fail" : "" })),
  };
}

function serversPart(servers) {
  const n = servers.length;
  if (!n) return null;
  return {
    icon: "server",
    tone: "ok",
    title: `${n} ${plural(n, "serwer", "serwery", "serwerów")}`,
    rows: servers.map((s) => ({ id: `${s.pid}:${s.port}`, name: s.label, note: String(s.port), tone: "" })),
  };
}

function partView(key) {
  const mark = h("span", { class: "rest-mark" });
  const title = h("b", { class: "rest-title" });
  const list = h("div", { class: "rest-rows" });
  const el = h("section", { class: "rest-part", dataset: { part: key } }, h("div", { class: "rest-head" }, mark, title), list);
  const rows = new Map();

  function row({ id, name, note, tone }) {
    if (!rows.has(id)) {
      const parts = [h("span", { class: "rest-name" }), h("span", { class: "rest-note" })];
      rows.set(id, { el: h("div", { class: "rest-row" }, parts), parts });
    }
    const r = rows.get(id);
    setText(r.parts[0], name);
    setText(r.parts[1], note);
    r.el.dataset.tone = tone;
    return r.el;
  }

  return {
    el,
    paint(data) {
      const called = el.dataset.tone && el.dataset.tone !== data.tone && ["wait", "fail"].includes(data.tone);
      el.dataset.tone = data.tone;
      swapIcon(mark, data.icon);
      setText(title, data.title);
      const shown = data.rows.slice(0, MAX_ROWS);
      for (const id of rows.keys()) if (!shown.some((x) => x.id === id)) rows.delete(id);
      syncChildren(list, shown.map(row));
      return called;
    },
  };
}

function callOut(el) {
  const ring = h("span", { class: "rest-call", "aria-hidden": "true" });
  el.append(ring);
  const a = animate(ring, [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0.25, offset: 0.5 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 2600, easing: "ease-in-out" });
  Promise.resolve(a.finished).catch(() => {}).then(() => ring.remove());
}

export function restWork(neighbours) {
  const views = new Map(["sessions", "checks", "servers"].map((key) => [key, partView(key)]));
  const el = h("div", { class: "rest-work", hidden: true });
  const wanted = () => state.prefs.restWork !== false && !isGuest() && state.online !== false;
  let servers = [];
  let alive = true;
  let busy = false;

  function paint() {
    const now = Date.now() + (state.live.clockOffset || 0);
    const data = wanted() ? { sessions: sessionsPart(now), checks: checksPart(now), servers: serversPart(servers) } : {};
    const shown = [...views].filter(([key]) => data[key]);
    const called = shown.filter(([key, view]) => view.paint(data[key])).map(([, view]) => view.el);
    const els = shown.map(([, view]) => view.el);
    const fresh = els.filter((x) => !x.isConnected);
    const change = () => {
      el.hidden = !els.length;
      syncChildren(el, els);
    };
    if (fresh.length || el.children.length !== els.length) flip(el.isConnected ? [...neighbours(), ...el.children] : [], change, { duration: 620 });
    if (el.isConnected) for (const x of fresh) animate(x, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 520, easing: EASE.out });
    called.forEach(callOut);
  }

  async function load() {
    if (busy || !wanted() || document.visibilityState !== "visible") return;
    busy = true;
    try {
      const res = await api("/devservers");
      servers = Array.isArray(res.servers) ? res.servers : [];
    } catch {
      servers = [];
    }
    busy = false;
    if (alive) paint();
  }

  const timer = setInterval(load, SERVERS_MS);
  const offs = ["live:claude", "live:codex", "live:github", "live:sites", "live:tasks", "conn"].map((name) => on(name, paint));
  paint();
  load();
  return {
    el,
    paint,
    destroy() {
      alive = false;
      clearInterval(timer);
      offs.forEach((off) => off());
    },
  };
}
