"use strict";

const os = require("os");
const { clip, dayTime, hhmmOf, limitName, limitTitle, plural, rateLong, resetWhen, sizeText, tokText, uptimeText } = require("./fmt");
const { AGENTS, GAUGE } = require("./taskbar");
const { tr, N, comma, locale } = require("./i18n");

const ROW_K = 14;
const ROW_V = 13;
const row = (k, v, c, act = null) => ({ k: String(k).slice(0, ROW_K), v: String(v).slice(0, ROW_V), ...(c && { c }), ...(act && { id: act.id, tip: String(act.tip).slice(0, 55) }) });

const FLY_ID_RE = /^fly:([pdvsx]):([a-z0-9_-]{1,32})$/;
function parseFlyId(id) {
  const m = FLY_ID_RE.exec(String(id ?? ""));
  if (!m) return null;
  const [, kind, key] = m;
  if (kind === "d") return /^[a-z]$/.test(key) ? { kind, key } : null;
  if (kind === "v" || kind === "s" || kind === "x") {
    const n = Number(key);
    return /^\d{1,7}$/.test(key) && n > 0 && (kind !== "v" || n <= 65535) ? { kind, key: n } : null;
  }
  return { kind, key };
}
const procKey = (name) => {
  const k = String(name || "").toLowerCase();
  return /^[a-z0-9_-]{1,32}$/.test(k) ? k : null;
};

const PROC_ALIAS = {
  "visual studio code": "VS Code",
  "desktop window manager": N("Menedżer okien"),
  "antimalware service executable": "Defender",
  "windows explorer": N("Eksplorator"),
  "eksplorator windows": N("Eksplorator"),
  "host process for windows services": N("Host usług"),
  "windows powershell": "PowerShell",
};

function procName(p, max = ROW_K) {
  const raw = String(p?.desc || p?.name || "").replace(/\s+/g, " ").trim().replace(/ v?\d+(\.\d+)+$/i, "");
  const low = raw.toLowerCase();
  const alias = tr(PROC_ALIAS[low] || PROC_ALIAS[low.replace(/^microsoft\s+/, "")] || "");
  return clip(alias || raw.replace(/^(Microsoft|Google|NVIDIA|Intel\(R\)|Intel|AMD)\s+(?=\S)/i, ""), max);
}

const placeName = (r) => (r.key === "cc-desktop" ? tr("Aplikacja") : r.name);
const gpuName = (g) => String(g?.name || "").replace(/^NVIDIA\s+/i, "").replace(/^GeForce\s+/i, "").trim();

const VOICE = {
  claude: {
    title: "Claude Code",
    open: N("Kafelek pokaże więcej, nagłówek otworzy Claude"),
    work: N("Udział w pracy Claude Code z 7 dni"),
    sessions: N("Otwarte sesje Claude Code"),
    tones: ["#a78bfa", "#60a5fa"],
    flyId: (x) => Number.isInteger(x.pid) && x.pid > 0 && `fly:s:${x.pid}`,
  },
  codex: {
    title: "Codex",
    open: N("Kafelek pokaże więcej, nagłówek otworzy Codex"),
    work: N("Udział w pracy Codexa z 7 dni"),
    sessions: N("Otwarte sesje Codexa"),
    tones: ["#22d3ee", "#4ade80"],
    flyId: (x) => Number.isInteger(x.key) && x.key > 0 && `fly:x:${x.key}`,
  },
};

function agentDetail(snap, { agent = "claude", other = "", now = Date.now() } = {}) {
  if (!snap?.installed || snap.on === false) return null;
  const voice = VOICE[agent];
  const base = AGENTS[agent].tone;
  const u = snap.usage || null;
  const tk = snap.tokens || null;
  const c = snap.counts || { busy: 0, waiting: 0, idle: 0 };
  const meter = u?.meter || { warning: 75, critical: 90 };
  const tone = (v) => (v >= meter.critical ? GAUGE.hot : v >= meter.warning ? GAUGE.warm : base);
  const until = (ms) => tr`za ${uptimeText(Math.max(60, (ms - now) / 1000))}`;
  const tiles = [];
  const more = agentMore(snap, { agent, now });
  const limit = (label, w, span = 0, extra = null) => {
    const days = Math.round(span / 864e5);
    const left = w.resets ? w.resets - now : 0;
    let hint = "";
    if (w.renewed) hint = tr("Limit odnowiony, nowe okno od następnej wiadomości");
    else if (w.resets && span && left > 0 && left <= span) {
      const d = new Date(w.resets);
      const date = `${d.toLocaleDateString(locale(), { weekday: "short" })} ${d.getDate()} ${d.toLocaleDateString(locale(), { month: "short" }).replace(/\.$/, "")}`;
      hint = tr`Dzień ${Math.min(days, Math.floor((span - left) / 864e5) + 1)} z ${days}, odnowa ${until(w.resets)} (${date})`;
    } else if (w.resets) hint = tr`Odnowa ${until(w.resets)} (${resetWhen(w.resets, now)})`;
    if (extra?.hint) hint = extra.hint;
    tiles.push({
      label,
      value: `${w.pct}%`,
      num: w.pct,
      sub: w.renewed ? tr("odnowiony") : w.resets ? tr`od nowa ${resetWhen(w.resets, now)}` : "",
      color: tone(w.pct),
      pct: Math.max(0, Math.min(1, w.pct / 100)),
      ...(hint && { hint: hint.slice(0, 60) }),
      ...(extra?.more?.length && { more: extra.more }),
    });
  };
  if (u?.week) limit(limitTitle(u.week.span, true), u.week, u.week.span || 7 * 864e5, more.week);
  if (u?.five) limit(limitTitle(u.five.span, false), u.five, 0, more.five);
  const sc = u?.scoped?.[0];
  if (sc) limit(`${clip(sc.name, 12).toUpperCase()} · ${limitTitle(sc.span, true)}`, sc, sc.span || 7 * 864e5, more.scoped);
  if (tk) {
    const top = Math.max(1, ...(tk.hours || []));
    tiles.push({
      label: tr("TOKENY DZIŚ"),
      value: tokText(tk.today?.total),
      num: Math.round((tk.today?.total || 0) / 1e5),
      sub: tr`wyjście ${tokText(tk.today?.out)}`,
      color: base,
      spark: (tk.hours || []).map((v) => Math.round((Math.max(0, v) / top) * 1000) / 1000),
      hint: more.today.hint || tr("Ostatnie 24 godziny na wykresie"),
      ...(more.today.more && { more: more.today.more }),
    });
    tiles.push({ label: tr("TOKENY 7 DNI"), value: tokText(tk.week?.total), num: Math.round((tk.week?.total || 0) / 1e6), sub: tr`wyjście ${tokText(tk.week?.out)}`, color: voice.tones[0], ...more.week7 });
    if (tk.month) {
      const m = new Date(tk.month.start || now).toLocaleDateString(locale(), { month: "long" }).toUpperCase();
      const d = tk.month.days || 0;
      tiles.push({
        label: m.slice(0, 14),
        value: tokText(tk.month.total),
        num: Math.round((tk.month.total || 0) / 1e6),
        sub: tr`wyjście ${tokText(tk.month.out)} · ${d} ${plural(d, "dzień", "dni", "dni")}`,
        color: voice.tones[1],
        hint: more.month.hint || tr("Tokeny w tym miesiącu, z plików na komputerze"),
        ...(more.month.more && { more: more.month.more }),
      });
    }
    const [m1, m2] = tk.models || [];
    if (m1) tiles.push({ label: tr("NAJCZĘŚCIEJ"), value: clip(m1.name, 16), num: m1.pct, sub: m2 ? `${m1.pct}% · ${clip(m2.name, 16)} ${m2.pct}%` : tr`${m1.pct}% wyjścia z 7 dni`, color: base, pct: m1.pct / 100, ...more.models });
  }
  const total = c.busy + c.waiting + c.idle;
  const parts = [];
  if (c.busy) parts.push(`${c.busy} ${plural(c.busy, "pracuje", "pracują", "pracuje")}`);
  if (c.waiting) parts.push(tr`${c.waiting} czeka`);
  if (c.idle) parts.push(`${c.idle} ${plural(c.idle, "gotowa", "gotowe", "gotowych")}`);
  const sessions = { label: tr("Sesje").toUpperCase(), value: String(total), num: total, sub: parts.join(" · ") || tr("brak otwartych"), color: c.waiting ? GAUGE.hot : base, ...(c.waiting && { subColor: GAUGE.hot }), ...more.sessions };
  const where = snap.where || null;
  const [w1, ...wRest] = where?.rows || [];
  if (w1 && tiles.length < 7) {
    const short = (r) => `${placeName(r)} ${r.pct}%`;
    let sub = where.basis === "account" ? tr`${w1.pct}% limitu` : tr`${w1.pct}% pracy`;
    for (const r of wRest) if (`${sub} · ${short(r)}`.length <= 30) sub += ` · ${short(r)}`;
    tiles.push({
      label: where.basis === "account" ? tr("GDZIE POSZEDŁ LIMIT") : tr("GDZIE PRACOWAŁ"),
      value: String(w1.name).slice(0, 16),
      num: w1.pct,
      sub,
      color: base,
      pct: Math.max(0, Math.min(1, w1.pct / 100)),
      hint: (where.basis === "account" && where.cc !== null ? tr`Claude Code ${where.cc}% limitu, podział z plików na komputerze` : tr(voice.work)).slice(0, 60),
      ...(more.where.more && { more: more.where.more }),
    });
  }
  tiles.push(sessions);
  const plan = u?.plan ? tr`Plan ${u.plan}` : "";
  const fresh = u?.at && new Date(u.at).toDateString() === new Date(now).toDateString();
  const read = u?.at ? tr`odczyt ${fresh ? hhmmOf(u.at) : dayTime(u.at, now)}` : "";
  return {
    title: voice.title,
    sub: [plan, read].filter(Boolean).join(" · ") || (snap.account && snap.account !== "ok" ? tr("Limity: brak odczytu z konta") : tr("Limity, tokeny i sesje")),
    hint: other ? tr`Dwuklik albo 5 sekund na wskaźniku pokaże ${AGENTS[other].name}` : tr(voice.open),
    tiles: tiles.slice(0, 8),
    notes: more.warn,
    art: agent,
  };
}

const NOTE_MAX = 60;

function agentMore(snap, { agent = "claude", now = Date.now() } = {}) {
  const voice = VOICE[agent];
  const base = AGENTS[agent].tone;
  const out = { week: null, five: null, scoped: null, today: {}, week7: {}, month: {}, models: {}, where: {}, sessions: {}, warn: [] };
  const u = snap?.usage || null;
  const tk = snap?.tokens || null;
  const pace = (w, long, name = limitName(w?.span, long)) => {
    if (!w || !Number.isFinite(w.pct)) return null;
    const win = w.span || (long ? 7 * 864e5 : 5 * 3600e3);
    const days = Math.round(win / 864e5);
    const minEl = Math.max(30 * 60e3, win / 14);
    const rows = [];
    let hint = "";
    const left = w.resets ? w.resets - now : 0;
    if (w.resets && !w.renewed && left > 0) {
      if (win >= 864e5 && left <= win) rows.push(row(tr("Dzień"), tr`${Math.min(days, Math.floor((win - left) / 864e5) + 1)} z ${days}`));
      rows.push(row(tr("Odnowa"), dayTime(w.resets, now)));
      const elapsed = win - left;
      if (w.pct >= 100) out.warn.push(tr`${name} wyczerpany, odnowa ${resetWhen(w.resets, now)}`);
      else if (elapsed >= minEl && w.pct > 0) {
        const rate = w.pct / elapsed;
        const end = w.pct + rate * left;
        if (end >= 100) {
          const at = now + (100 - w.pct) / rate;
          rows.push(row(tr("Koniec limitu"), dayTime(at, now), GAUGE.warm));
          hint = tr`W tym tempie limit skończy się ${resetWhen(at, now)}`;
        } else {
          rows.push(row(tr("Na koniec"), tr`ok. ${Math.round(end)}%`));
          hint = tr`W tym tempie limit wystarczy, na koniec ok. ${Math.round(end)}%`;
        }
      }
    }
    return { more: rows.slice(0, 3), hint };
  };
  out.week = pace(u?.week, true);
  out.five = pace(u?.five, false);
  if (out.five) {
    if (tk?.five?.total > 0 && out.five.more.length < 3) out.five.more.push(row(tr("Tokeny"), tokText(tk.five.total)));
    out.five.hint = "";
  }
  out.scoped = pace(u?.scoped?.[0], true, tr("Limit modelu"));
  if (out.scoped) out.scoped.hint = "";
  if (tk) {
    const hours = Array.isArray(tk.hours) ? tk.hours.map((v) => Number(v) || 0) : [];
    const top = Math.max(0, ...hours);
    const rows = [];
    if (top > 0) {
      const at = new Date(now - (hours.length - 1 - hours.indexOf(top)) * 3600e3);
      const when = `${at.getHours()}:00`;
      rows.push(row(tr`Szczyt ${when}`, tokText(top)));
      const today = at.toDateString() === new Date(now).toDateString();
      out.today.hint = today ? tr`24 godziny, najwięcej o ${when}: ${tokText(top)}` : tr`24 godziny, najwięcej wczoraj o ${when}: ${tokText(top)}`;
    }
    if (hours.length) rows.push(row(tr("Ta godzina"), tokText(hours.at(-1))));
    if (tk.five?.total > 0 && !u?.five) rows.push(row(tr("5 godzin"), tokText(tk.five.total)));
    if (rows.length) out.today.more = rows.slice(0, 3);
    if (tk.week?.total > 0) {
      out.week7 = {
        hint: tr`Średnio ${tokText(tk.week.total / 7)} tokenów dziennie przez 7 dni`,
        more: [row(tr("Dziennie"), tr`ok. ${tokText(tk.week.total / 7)}`), row(tr("Na godzinę"), tr`ok. ${tokText(tk.week.total / 168)}`)],
      };
    }
    const m = tk.month;
    const days = m?.start ? (now - m.start) / 864e5 : 0;
    if (m?.total > 0 && days >= 2 && (m.days ?? 3) >= 3) {
      const d = new Date(now);
      const all = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      const fc = (m.total / days) * all;
      out.month = {
        hint: tr`Ten miesiąc w tym tempie: ok. ${tokText(fc)} tokenów`,
        more: [row(tr("Prognoza"), tr`ok. ${tokText(fc)}`), row(tr("Dziennie"), tr`ok. ${tokText(m.total / days)}`), row(tr("Zostało dni"), String(Math.max(0, Math.ceil(all - days))))],
      };
    }
    const models = (Array.isArray(tk.models) ? tk.models : []).filter((x) => x && x.name);
    if (models.length) out.models = { hint: tr("Udział modeli w wyjściu z 7 dni"), more: models.slice(0, 3).map((x) => row(clip(x.name, ROW_K), `${x.pct}%`)) };
  }
  const where = snap?.where?.rows || [];
  if (where.length) out.where.more = where.slice(0, 3).map((r) => row(placeName(r), `${r.pct}%`));
  const list = (Array.isArray(snap?.sessions) ? snap.sessions : []).filter((x) => x && (x.project || x.name));
  if (list.length) {
    const state = { waiting: [tr("czeka"), GAUGE.hot], busy: [tr("pracuje"), base], idle: [tr("gotowa"), null] };
    out.sessions.more = list.slice(0, 3).map((x) => {
      const [t, c] = x.bg > 0 ? [x.bg > 1 ? tr`${x.bg} w tle` : tr("w tle"), base] : state[x.status] || state.idle;
      const id = voice.flyId(x);
      const act = id ? { id, tip: tr`Przejdź do sesji ${String(x.project || x.name).slice(0, 36)}` } : null;
      return row(procName({ name: x.project || x.name }), t, c, act);
    });
    const wait = list.find((x) => x.status === "waiting");
    out.sessions.hint = wait ? tr`Czeka na Ciebie: ${String(wait.project || wait.name).slice(0, 30)}` : list.length > 3 ? tr`Otwartych sesji: ${list.length}, tu najnowsze` : tr(voice.sessions);
  }
  for (const k of ["today", "week7", "month", "models", "where", "sessions"]) {
    if (out[k].hint) out[k].hint = out[k].hint.slice(0, NOTE_MAX);
    if (!out[k].more?.length) delete out[k].more;
  }
  out.warn = out.warn.slice(0, 2).map((x) => x.slice(0, NOTE_MAX));
  return out;
}

function diskList(volumes) {
  return (Array.isArray(volumes) ? volumes : [])
    .filter((v) => v && v.type === 3 && v.size > 0 && Number.isFinite(v.free) && /^[A-Z]:$/.test(v.id))
    .sort((a, b) => a.free / a.size - b.free / b.size);
}

function orderDisks(vols, want = []) {
  const letters = (Array.isArray(want) ? want : [want]).filter((d) => /^[A-Z]$/.test(String(d)));
  const first = letters.map((d) => vols.find((v) => v.id === `${d}:`)).filter(Boolean);
  return [...new Set([...first, ...vols])];
}

function hourSeries(long, key, now = Date.now()) {
  const start = now - 3600e3;
  const sum = new Array(60).fill(0);
  const cnt = new Array(60).fill(0);
  let top = null;
  let all = 0;
  let n = 0;
  for (const x of Array.isArray(long) ? long : []) {
    const v = x?.[key];
    if (!x || !(x.t > start && x.t <= now) || !Number.isFinite(v)) continue;
    const i = Math.min(59, Math.floor((x.t - start) / 60e3));
    sum[i] += v;
    cnt[i] += 1;
    all += v;
    n += 1;
    if (!top || v > top.v) top = { v, t: x.t };
  }
  const spark = [];
  for (let i = 0; i < 60; i++) if (cnt[i]) spark.push(Math.round(Math.max(0, Math.min(100, sum[i] / cnt[i])) * 10) / 1000);
  if (spark.length < 5) return null;
  return { spark, avg: Math.round(all / n), top };
}

function gaugeMore({ stats = null, cores = [], long = [], sys = null, volumes = null, dev = null, windowed = null, netHist = null, disks = [], now = Date.now() } = {}) {
  const out = { cpu: {}, gpu: {}, ram: {}, vram: {}, net: {}, disk: {}, dev: {}, temp: {}, warn: [] };
  const focusAct = (p) => {
    const key = procKey(p.name);
    return key && windowed?.has(key) ? { id: `fly:p:${key}`, tip: tr`Przełącz na okno: ${procName(p, 30)}` } : null;
  };
  const num = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d).replace(".", comma());
  const procs = Array.isArray(sys?.procs) ? sys.procs.filter((p) => p && (p.desc || p.name)) : [];
  const hour = (Array.isArray(long) ? long : []).filter((x) => x && now - x.t <= 3600e3);
  const peak = (key) => {
    const h = hour.filter((x) => Number.isFinite(x[key]));
    if (!h.length || now - h[0].t < 10 * 60e3) return null;
    const top = h.reduce((a, b) => (b[key] > a[key] ? b : a));
    return top[key] >= 15 ? top : null;
  };
  {
    const rows = [];
    const busy = procs.filter((p) => p.cpu >= 1).sort((a, b) => b.cpu - a.cpu);
    for (const p of busy.slice(0, 2)) rows.push(row(procName(p), `${Math.round(p.cpu)}%`, null, focusAct(p)));
    const top = peak("cpu");
    if (top) rows.push(row(tr`Szczyt o ${hhmmOf(top.t)}`, `${Math.round(top.cpu)}%`));
    const loads = (Array.isArray(cores) ? cores : []).filter(Number.isFinite);
    const max = loads.length > 1 ? Math.max(...loads) : null;
    const avg = loads.length > 1 ? Math.round(loads.reduce((a, b) => a + b, 0) / loads.length) : null;
    if (max !== null && max >= 20 && max - avg >= 15) rows.push(row(tr("Wątek maks."), `${max}%`));
    if (rows.length) out.cpu.more = rows.slice(0, 3);
    if (busy[0]) out.cpu.hint = tr`Najwięcej procesora: ${procName(busy[0], 24)}, ${Math.round(busy[0].cpu)}%`;
    else if (top) out.cpu.hint = tr`Szczyt procesora w ostatniej godzinie: ${Math.round(top.cpu)}% o ${hhmmOf(top.t)}`;
  }
  const g = stats?.gpu;
  if (g && Number.isFinite(g.util)) {
    const rows = [];
    if (Number.isFinite(g.fan)) rows.push(row(tr("Wentylator"), `${Math.round(g.fan)}%`));
    if (Number.isFinite(g.clock) && g.clock > 0) rows.push(row(tr("Taktowanie"), `${Math.round(g.clock)} MHz`));
    const top = peak("gpu");
    if (top) rows.push(row(tr`Szczyt o ${hhmmOf(top.t)}`, `${Math.round(top.gpu)}%`));
    if (rows.length) out.gpu.more = rows.slice(0, 3);
    const nm = gpuName(g);
    if (nm) out.gpu.hint = Number.isFinite(g.power) ? tr`Karta ${nm}, teraz ${Math.round(g.power)} W` : tr`Karta ${nm}`;
    if (g.memTotal > 0 && Number.isFinite(g.memUsed)) {
      const free = Math.max(0, g.memTotal - g.memUsed);
      out.vram.more = [row(tr("Wolne"), `${num(free)} GB`), row(tr("Razem"), `${num(g.memTotal, 0)} GB`), ...(nm ? [row(tr("Karta"), clip(nm, ROW_V))] : [])];
      out.vram.hint = tr`Wolne ${num(free)} GB pamięci karty`;
    }
  }
  {
    const rows = [];
    const heavy = procs.filter((p) => p.mem >= 256 * 1024 ** 2).sort((a, b) => b.mem - a.mem);
    for (const p of heavy.slice(0, 2)) rows.push(row(procName(p), sizeText(p.mem), null, focusAct(p)));
    const free = Number.isFinite(stats?.ramTotal) && Number.isFinite(stats?.ramUsed) ? Math.max(0, stats.ramTotal - stats.ramUsed) : null;
    if (free !== null) rows.push(row(tr("Wolne"), `${num(free)} GB`));
    if (rows.length) out.ram.more = rows.slice(0, 3);
    if (heavy[0]) out.ram.hint = tr`Najwięcej pamięci: ${procName(heavy[0], 24)}, ${sizeText(heavy[0].mem)}`;
    else if (free !== null) out.ram.hint = tr`Wolne ${num(free)} GB z ${num(stats.ramTotal, 0)} GB`;
  }
  {
    const rx = (netHist?.rx || []).filter(Number.isFinite);
    const tx = (netHist?.tx || []).filter(Number.isFinite);
    if (rx.length >= 5 && tx.length >= 5) {
      const maxRx = Math.max(...rx);
      const maxTx = Math.max(...tx);
      out.net.more = [row(tr("Szczyt ↓"), rateLong(maxRx)), row(tr("Szczyt ↑"), rateLong(maxTx)), row(tr("Średnio ↓"), rateLong(rx.reduce((a, b) => a + b, 0) / rx.length))];
      out.net.hint = tr`Ostatnia minuta: szczyt ↓ ${rateLong(maxRx)}, ↑ ${rateLong(maxTx)}`;
    }
  }
  const vols = diskList(volumes || sys?.volumes);
  const tight = vols[0];
  if (tight) {
    const order = orderDisks(vols, disks);
    const shown = order[0];
    out.disk.more = order.slice(0, 3).map((v) => {
      const p = v.free / v.size;
      return row(tr`Dysk ${v.id}`, tr`${sizeText(v.free)} wolne`, p < 0.05 ? GAUGE.hot : p < 0.12 ? GAUGE.warm : null, { id: `fly:d:${v.id[0].toLowerCase()}`, tip: tr`Otwórz dysk ${v.id} w Eksploratorze` });
    });
    out.disk.hint =
      shown === tight && !(Array.isArray(disks) ? disks : [disks]).includes(tight.id[0])
        ? tr`Najmniej miejsca ma dysk ${tight.id}, wolne ${sizeText(tight.free)} z ${sizeText(tight.size)}`
        : tr`Na dysku ${shown.id} wolne ${sizeText(shown.free)} z ${sizeText(shown.size)}`;
    if (tight.free / tight.size < 0.12) out.warn.push(tr`Mało miejsca na dysku ${tight.id} ${sizeText(tight.free)} z ${sizeText(tight.size)}`);
  }
  if (Array.isArray(dev)) {
    const devs = dev.filter((x) => x && x.kind !== "service");
    if (dev.length) {
      out.dev.more = dev.slice(0, 3).map((x) => row(procName({ desc: x.label || x.app }), `:${x.port}`, null, x.kind === "service" ? null : { id: `fly:v:${x.port}`, tip: tr`Otwórz localhost:${x.port} w przeglądarce` }));
    }
    const names = [...new Set(devs.map((x) => String(x.label || x.app)))];
    out.dev.hint = devs.length
      ? `${devs.length} ${plural(devs.length, "serwer", "serwery", "serwerów")}: ${names.join(", ")}`
      : dev.length
        ? tr`Działa ${[...new Set(dev.map((x) => x.app))].join(", ")}`
        : tr("Nic nie nasłuchuje na portach programisty");
  }
  {
    const rows = [];
    const ct = Number.isFinite(stats?.cpuTemp) ? Math.round(stats.cpuTemp) : null;
    const gt = Number.isFinite(g?.temp) ? Math.round(g.temp) : null;
    const tone = (v, warm, hot) => (v >= hot ? GAUGE.hot : v >= warm ? GAUGE.warm : null);
    if (ct !== null) rows.push(row(tr("Procesor"), `${ct}°C`, tone(ct, 80, 90)));
    if (gt !== null) rows.push(row(tr("Karta"), `${gt}°C`, tone(gt, 70, 83)));
    if (Number.isFinite(g?.fan)) rows.push(row(tr("Wentylator"), `${Math.round(g.fan)}%`));
    if (rows.length) out.temp.more = rows;
    if (ct !== null || gt !== null) out.temp.hint = ct !== null && gt !== null ? tr`Procesor ${ct}°C, karta ${gt}°C` : ct !== null ? tr`Procesor ${ct}°C` : tr`Karta ${gt}°C`;
  }
  for (const k of ["cpu", "gpu", "ram", "vram", "net", "disk", "dev", "temp"]) if (out[k].hint) out[k].hint = out[k].hint.slice(0, NOTE_MAX);
  out.warn = out.warn.map((x) => x.slice(0, NOTE_MAX));
  return out;
}

function gaugeDetail({ stats, series = {}, net = null, netHist = null, name = os.hostname(), app = "Deckly", cores = [], long = [], sys = null, volumes = null, dev = null, windowed = null, disks = [], now = Date.now() } = {}) {
  if (!stats || !Number.isFinite(stats.cpu)) return null;
  const tone = (v, color, warm, hot) => (v >= hot ? GAUGE.hot : v >= warm ? GAUGE.warm : color);
  const pctOf = (arr) => (Array.isArray(arr) ? arr.slice(-60).map((v) => Math.round(Math.max(0, Math.min(100, Number(v) || 0)) * 10) / 1000) : []);
  const num = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d).replace(".", comma());
  const more = gaugeMore({ stats, cores, long, sys, volumes, dev, windowed, netHist, disks, now });
  const hour = (key) => {
    const hs = hourSeries(long, key, now);
    if (!hs) return {};
    return { sparkH: hs.spark, hintH: tr`Ostatnia godzina: średnio ${hs.avg}%, szczyt ${Math.round(hs.top.v)}% o ${hhmmOf(hs.top.t)}` };
  };
  const tiles = [];
  const cpu = Math.round(stats.cpu);
  const ct = Number.isFinite(stats.cpuTemp) ? Math.round(stats.cpuTemp) : null;
  tiles.push({
    label: tr("PROCESOR"),
    value: `${cpu}%`,
    num: cpu,
    sub: [ct != null && `${ct}°C`, stats.cores && tr`${stats.cores} wątków`].filter(Boolean).join(" · "),
    ...(ct != null && ct >= 80 && { subColor: tone(ct, null, 80, 90) }),
    color: tone(cpu, GAUGE.cpu, 75, 90),
    spark: pctOf(series.cpu),
    ...hour("cpu"),
    ...more.cpu,
  });
  const g = stats.gpu;
  if (g && Number.isFinite(g.util)) {
    const u = Math.round(g.util);
    const t = Number.isFinite(g.temp) ? Math.round(g.temp) : null;
    tiles.push({
      label: tr("KARTA GRAFICZNA"),
      value: `${u}%`,
      num: u,
      sub: [t != null && `${t}°C`, Number.isFinite(g.power) && `${Math.round(g.power)} W`].filter(Boolean).join(" · "),
      ...(t != null && t >= 70 && { subColor: tone(t, null, 70, 83) }),
      color: tone(u, GAUGE.gpu, 75, 90),
      spark: pctOf(series.gpu),
      ...hour("gpu"),
      ...more.gpu,
    });
  }
  if (Number.isFinite(stats.ram)) {
    const r = Math.round(stats.ram);
    tiles.push({
      label: tr("PAMIĘĆ RAM"),
      value: Number.isFinite(stats.ramUsed) ? `${num(stats.ramUsed)} GB` : `${r}%`,
      num: Number.isFinite(stats.ramUsed) ? stats.ramUsed : r,
      sub: Number.isFinite(stats.ramTotal) ? tr`z ${num(stats.ramTotal, 0)} GB · ${r}%` : "",
      color: tone(r, GAUGE.ram, 80, 92),
      pct: Math.max(0, Math.min(1, r / 100)),
      ...more.ram,
    });
  }
  if (g && g.memTotal > 0 && Number.isFinite(g.memUsed)) {
    const p = Math.max(0, Math.min(1, g.memUsed / g.memTotal));
    tiles.push({
      label: tr("PAMIĘĆ KARTY"),
      value: `${num(g.memUsed)} GB`,
      num: g.memUsed,
      sub: tr`z ${num(g.memTotal, 0)} GB · ${Math.round(p * 100)}%`,
      color: tone(p * 100, GAUGE.vram, 85, 95),
      pct: Math.round(p * 1000) / 1000,
      ...more.vram,
    });
  }
  {
    const v = orderDisks(diskList(volumes || sys?.volumes), disks)[0];
    if (v) {
      const used = 1 - v.free / v.size;
      tiles.push({ label: tr("DYSKI"), value: sizeText(v.free), num: Math.round(v.free / 1024 ** 3), sub: tr`wolne na ${v.id} z ${sizeText(v.size)}`, color: tone(used * 100, "#60a5fa", 88, 95), pct: Math.round(used * 1000) / 1000, ...more.disk });
    } else tiles.push({ label: tr("DYSKI"), value: "", num: 0, sub: tr("Odczyt za chwilę"), color: "#60a5fa" });
  }
  if (Array.isArray(dev)) {
    let sub = "";
    for (const x of dev) {
      const part = `:${x.port}`;
      if (`${sub}${sub ? " · " : ""}${part}`.length > 30) break;
      sub += `${sub ? " · " : ""}${part}`;
    }
    tiles.push({ label: tr("SERWERY"), value: String(dev.length), num: dev.length, sub: sub || tr("nic nie nasłuchuje"), color: "#4ade80", ...more.dev });
  } else tiles.push({ label: tr("SERWERY"), value: "", num: 0, sub: tr("Odczyt za chwilę"), color: "#4ade80" });
  {
    const rx = netHist?.rx || [];
    const tx = netHist?.tx || [];
    const top = Math.max(1, ...rx, ...tx) * 1.15;
    const norm = (arr) => arr.slice(-60).map((v) => Math.round((Math.max(0, v) / top) * 1000) / 1000);
    tiles.push(
      net && Number.isFinite(net.rx)
        ? { label: tr("SIEĆ"), value: `↓ ${rateLong(net.rx)}`, num: net.rx, sub: tr`↑ ${rateLong(net.tx)} wysyłanie`, color: GAUGE.down, color2: GAUGE.up, spark: norm(rx), spark2: norm(tx), ...more.net }
        : { label: tr("SIEĆ"), value: "", num: 0, sub: tr("Odczyt za chwilę"), color: GAUGE.down }
    );
  }
  return {
    title: String(name || tr("Komputer")).slice(0, 40),
    sub: Number.isFinite(stats.uptime) ? tr`Włączony od ${uptimeText(stats.uptime)}` : app,
    hint: tr("Klik pokaże szczegóły, kółko zmieni zakres wykresu"),
    tiles: tiles.slice(0, 8),
    notes: more.warn,
    art: "pc",
  };
}

module.exports = {
  gaugeDetail,
  gaugeMore,
  agentDetail,
  agentMore,
  diskList,
  orderDisks,
  hourSeries,
  parseFlyId,
  procName,
};
