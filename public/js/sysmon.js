import { h, icon, formatUptime, capFirst, setText, syncChildren, animate, EASE, reduceMotion, copyText } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on, isGuest } from "./state.js";
import { api, wsSend } from "./api.js";
import { openDialog } from "./ui/dialog.js";
import { createSegmented } from "./ui/controls.js";
import { toast } from "./ui/toast.js";
import { appIconEl } from "./app-icons.js";
import { createSpark, createBar, loadColor, fmtBytes, fmtRate, fmtGB, fmtNum } from "./charts.js";
import { fansTab } from "./fans.js";

const subs = new Set();
let timer = 0;
let inflight = false;
export const sysSeries = { rx: [], tx: [], read: [], write: [], t: [] };

async function tick() {
  clearTimeout(timer);
  if (!subs.size) return;
  if (document.visibilityState === "visible" && !inflight && state.online !== false) {
    inflight = true;
    try {
      const d = await api("/sys", { signal: AbortSignal.timeout(10000) });
      state.live.sys = d;
      for (const [k, v] of [["rx", d.net?.rx], ["tx", d.net?.tx], ["read", d.disk?.read], ["write", d.disk?.write], ["t", Date.now()]]) {
        sysSeries[k].push(Number(v) || 0);
        if (sysSeries[k].length > 40) sysSeries[k].shift();
      }
      for (const fn of subs) fn(d);
    } catch {
    } finally {
      inflight = false;
    }
  }
  if (subs.size) timer = setTimeout(tick, fastSubs.size ? 1000 : 2000);
}

const fastSubs = new Set();
let fastSent = false;
function syncFast() {
  const want = fastSubs.size > 0 && document.visibilityState === "visible";
  if (want === fastSent) return;
  if (wsSend({ type: "fast", on: want })) fastSent = want;
}
document.addEventListener("visibilitychange", syncFast);
on("conn", (s) => {
  fastSent = false;
  if (s === "online") syncFast();
});

let warmedAt = 0;
export function prewarmSys() {
  if (isGuest() || subs.size || inflight || Date.now() - warmedAt < 20000) return;
  warmedAt = Date.now();
  inflight = true;
  api("/sys", { signal: AbortSignal.timeout(10000) })
    .then((d) => {
      state.live.sys = d;
      for (const fn of subs) fn(d);
    })
    .catch(() => {})
    .finally(() => (inflight = false));
}

export function subscribeSys(fn, { fast = false } = {}) {
  subs.add(fn);
  if (fast) fastSubs.add(fn);
  syncFast();
  if (state.live.sys) fn(state.live.sys);
  if (subs.size === 1 || (fast && fastSubs.size === 1 && !inflight)) tick();
  return () => {
    subs.delete(fn);
    fastSubs.delete(fn);
    syncFast();
    if (!subs.size) clearTimeout(timer);
  };
}

let hwCache = null;
export async function loadHardware({ refresh = false } = {}) {
  if (hwCache && !refresh) return hwCache;
  const res = await api(`/hardware${refresh ? "?refresh=1" : ""}`);
  hwCache = res.hardware;
  return hwCache;
}

function card(iconName, title, sub, ...children) {
  return h(
    "section",
    { class: "sm-card fx-card" },
    h("header", { class: "sm-card-head" }, h("span", { class: "sm-card-icon", "aria-hidden": "true" }, icon(iconName)), h("div", { class: "sm-card-titles" }, h("h3", { text: title }), sub)),
    ...children
  );
}

function metric(label, cls = "") {
  const val = h("b");
  return { el: h("div", { class: `sm-metric ${cls}` }, h("small", { text: label }), val), set: (t) => setText(val, t) };
}

function bigValue(unit = "") {
  const val = h("span");
  const sub = h("small", { text: unit });
  const el = h("div", { class: "sm-big" }, val, sub);
  let color = "";
  return {
    el,
    set(text, subText, c) {
      rollText(val, text);
      if (subText !== undefined) setText(sub, subText);
      if (c && c !== color) el.style.setProperty("--sc", (color = c));
    },
  };
}

const pct = (v) => (Number.isFinite(v) ? `${Math.round(v)}%` : "-");

function tipOnce(el, text) {
  if ((el.dataset.tip || "") === text) return;
  if (text) el.dataset.tip = text;
  else delete el.dataset.tip;
}

function miniProcRow(p) {
  const name = h("span", { class: "sm-tname", text: p.desc || p.name });
  const val = h("span", { class: "sm-tval" });
  const el = h(
    "div",
    { class: "sm-trow", "data-tip": p.desc && p.desc !== p.name ? `${p.desc} (${p.name}.exe)` : `${p.name}.exe` },
    p.icon ? appIconEl({ proc: p.name }, { size: 32, fallback: "app-window", className: "sm-tico" }) : h("span", { class: "app-ico sm-tico is-missing", "aria-hidden": "true" }, icon("app-window")),
    name,
    val
  );
  return { el, set: (t) => setText(val, t) };
}

const RANGES = [
  { value: "60", label: "1 min", long: "Ostatnia minuta" },
  { value: "600", label: "10 min", long: "Ostatnie 10 min" },
  { value: "3600", label: "1 godz.", long: "Ostatnia godzina" },
];
let lastRange = "60";
const clockText = (t) => new Date(t).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });

async function loadHistory(range) {
  const d = await api(`/sys/history?range=${range}`, { signal: AbortSignal.timeout(8000) });
  const shift = Number.isFinite(d.now) ? d.now - Date.now() : 0;
  let prev = null;
  const gpu = (d.gpu || []).map((v) => (Number.isFinite(v) ? (prev = v) : prev ?? 0));
  const at = (p) => (p ? { v: p.v, t: p.t - shift } : null);
  return {
    range: Number(range),
    t: (d.t || []).map((t) => t - shift),
    cpu: d.cpu || [],
    ram: d.ram || [],
    gpu,
    from: d.from ? d.from - shift : null,
    avg: d.avg || {},
    peak: { cpu: at(d.peak?.cpu), ram: at(d.peak?.ram), gpu: at(d.peak?.gpu) },
  };
}

function peakText(hist, k) {
  const avg = hist.avg?.[k];
  const peak = hist.peak?.[k];
  if (!Number.isFinite(avg) || !peak) return "";
  const r = RANGES.find((x) => Number(x.value) === hist.range);
  const partial = hist.from && hist.from > Date.now() - hist.range * 1000 + 90000;
  const head = partial ? `Od ${clockText(hist.from)}` : r?.long || "";
  return `${head}: średnio ${pct(avg)}, najwięcej ${pct(peak.v)} o ${clockText(peak.t)}`;
}

function liveTab() {
  const offs = [];
  let range = lastRange;
  let hist = null;
  let histTimer = 0;
  let histReq = 0;
  const seriesOf = (k) => (range === "60" ? state.live.series[k] : hist?.[k] || []);
  const timesOf = (k) => (range === "60" ? state.live.seriesT[k] : hist?.t || []);

  const cpuModel = h("p", { class: "sm-sub" });
  const cpuBig = bigValue("obciążenia");
  const cpuSpark = createSpark({ className: "sm-spark", points: 120, inspect: { format: pct, label: "Procesor", times: () => timesOf("cpu") } });
  const cpuPeak = h("p", { class: "sm-peak", hidden: true });
  const cores = h("div", { class: "sm-cores", "aria-label": "Obciążenie rdzeni" });
  const cpuTemp = metric("Temperatura");
  cpuTemp.el.hidden = true;
  cpuTemp.el.dataset.tip = "Ciepło od 80°C, gorąco od 90°C";
  const cpuClock = metric("Taktowanie");
  const cpuThreads = metric("Wątki");
  const cpuProcs = metric("Procesy");
  const cpuUp = metric("Działa od");
  const cpuTop = h("div", { class: "sm-top" });
  const cpuCard = card(
    "cpu",
    "Procesor",
    cpuModel,
    h("div", { class: "sm-row" }, cpuBig.el, cpuSpark.el),
    cpuPeak,
    cores,
    h("div", { class: "sm-metrics" }, cpuTemp.el, cpuClock.el, cpuThreads.el, cpuProcs.el, cpuUp.el),
    h("div", { class: "sm-top-wrap" }, h("small", { class: "sm-label", text: "Najbardziej obciążają procesor" }), cpuTop)
  );
  cpuCard.style.setProperty("--sc", "var(--cyan)");

  const ramSub = h("p", { class: "sm-sub" });
  const ramBig = bigValue();
  const ramSpark = createSpark({ className: "sm-spark", points: 120, inspect: { format: pct, label: "Pamięć RAM", times: () => timesOf("ram") } });
  const ramPeak = h("p", { class: "sm-peak", hidden: true });
  const ramBar = createBar({ base: "var(--violet)" });
  const ramUsed = metric("Zajęte");
  const ramFree = metric("Wolne");
  const ramAll = metric("Razem");
  const ramTop = h("div", { class: "sm-top" });
  const ramCard = card(
    "memory-stick",
    "Pamięć RAM",
    ramSub,
    h("div", { class: "sm-row" }, ramBig.el, ramSpark.el),
    ramPeak,
    ramBar.el,
    h("div", { class: "sm-metrics three" }, ramUsed.el, ramFree.el, ramAll.el),
    h("div", { class: "sm-top-wrap" }, h("small", { class: "sm-label", text: "Najwięcej pamięci" }), ramTop)
  );
  ramCard.style.setProperty("--sc", "var(--violet)");

  const gpuSub = h("p", { class: "sm-sub" });
  const gpuBig = bigValue("obciążenia");
  const gpuSpark = createSpark({ className: "sm-spark", points: 120, inspect: { format: pct, label: "Karta graficzna", times: () => timesOf("gpu") } });
  const gpuPeak = h("p", { class: "sm-peak", hidden: true });
  const vramText = h("span");
  const vramBar = createBar({ base: "var(--pink)" });
  const gTemp = metric("Temperatura");
  gTemp.el.dataset.tip = "Ciepło od 70°C, gorąco od 83°C";
  const gPower = metric("Pobór mocy");
  const gFan = metric("Wentylator");
  const gClock = metric("Zegar rdzenia");
  const gpuBody = h("div", { class: "sm-gpu" }, h("div", { class: "sm-row" }, gpuBig.el, gpuSpark.el), gpuPeak, h("div", { class: "sm-line" }, h("small", { text: "VRAM" }), vramText), vramBar.el, h("div", { class: "sm-metrics" }, gTemp.el, gPower.el, gFan.el, gClock.el));
  const gpuNone = h("p", { class: "sm-empty", text: "Brak danych z karty graficznej (szczegóły są dostępne dla kart NVIDIA)." });
  const gpuCard = card("gpu", "Karta graficzna", gpuSub, gpuBody, gpuNone);
  gpuCard.style.setProperty("--sc", "var(--pink)");

  const dRead = metric("Odczyt");
  const dWrite = metric("Zapis");
  const dActive = metric("Aktywność");
  const sysTimes = () => sysSeries.t;
  const readSpark = createSpark({ max: "auto", className: "sm-spark sm-spark-sm", inspect: { format: fmtRate, label: "Odczyt", times: sysTimes } });
  const writeSpark = createSpark({ max: "auto", className: "sm-spark sm-spark-sm alt", inspect: { format: fmtRate, label: "Zapis", times: sysTimes } });
  const volumes = h("div", { class: "sm-volumes" });
  const diskCard = card("hard-drive", "Dyski", h("p", { class: "sm-sub", text: "Wszystkie dyski razem" }), h("div", { class: "sm-metrics three" }, dRead.el, dWrite.el, dActive.el), h("div", { class: "sm-sparks" }, readSpark.el, writeSpark.el), volumes);
  diskCard.style.setProperty("--sc", "var(--gold)");

  const netSub = h("p", { class: "sm-sub" });
  const nDown = metric("Pobieranie", "down");
  const nUp = metric("Wysyłanie", "up");
  const rxSpark = createSpark({ max: "auto", className: "sm-spark sm-spark-sm", inspect: { format: fmtRate, label: "Pobieranie", times: sysTimes } });
  const txSpark = createSpark({ max: "auto", className: "sm-spark sm-spark-sm alt", inspect: { format: fmtRate, label: "Wysyłanie", times: sysTimes } });
  const netCard = card("network", "Sieć", netSub, h("div", { class: "sm-metrics two" }, nDown.el, nUp.el), h("div", { class: "sm-sparks" }, rxSpark.el, txSpark.el));
  netCard.style.setProperty("--sc", "var(--green)");

  const coreBars = [];
  const cpuRows = new Map();
  const ramRows = new Map();
  const volRows = new Map();

  function ensureCores(n) {
    if (!n || coreBars.length === n) return;
    coreBars.length = 0;
    cores.replaceChildren(
      ...Array.from({ length: n }, (_, i) => {
        const fill = h("i");
        const el = h("span", { class: "sm-core", "data-tip": `Wątek ${i + 1}` }, fill);
        coreBars.push({ el, fill, p: -1, c: "" });
        return el;
      })
    );
  }

  function paintLive() {
    const s = state.live.stats;
    if (!s) return;
    ensureCores(s.cores);
    if (s.cores) cpuThreads.set(String(s.cores));
    cpuBig.set(pct(s.cpu), undefined, loadColor(s.cpu, "var(--cyan)"));
    cpuSpark.update(seriesOf("cpu"));
    ramBig.set(fmtGB(s.ramUsed), `z ${fmtGB(s.ramTotal)}`);
    setText(ramSub, `Zajęte ${pct(s.ram)}`);
    ramSpark.update(seriesOf("ram"));
    ramBar.set(s.ram);
    tipOnce(ramBar.el, Number.isFinite(s.ramUsed) ? `Zajęte ${fmtGB(s.ramUsed)} z ${fmtGB(s.ramTotal)} (${pct(s.ram)})` : "");
    ramUsed.set(pct(s.ram));
    ramFree.set(Number.isFinite(s.ramTotal) && Number.isFinite(s.ramUsed) ? fmtGB(Math.max(0, s.ramTotal - s.ramUsed)) : "-");
    ramAll.set(fmtGB(s.ramTotal));
    cpuUp.set(formatUptime(s.uptime));
    const t = s.cpuTemp;
    const hasT = Number.isFinite(t) && t > 0;
    cpuTemp.el.hidden = !hasT;
    if (hasT) {
      cpuTemp.set(`${Math.round(t)}°C`);
      const tone = t >= 90 ? "hot" : t >= 80 ? "warm" : "";
      if (cpuTemp.el.dataset.tone !== tone) cpuTemp.el.dataset.tone = tone;
    }
    const g = s.gpu;
    gpuBody.hidden = !g;
    gpuNone.hidden = Boolean(g);
    if (g) {
      setText(gpuSub, g.name || "");
      gpuBig.set(pct(g.util), undefined, loadColor(g.util, "var(--pink)"));
      gpuSpark.update(seriesOf("gpu"));
      setText(vramText, `${fmtGB(g.memUsed)} z ${fmtGB(g.memTotal)}`);
      vramBar.set(g.memTotal ? (100 * g.memUsed) / g.memTotal : NaN);
      tipOnce(vramBar.el, g.memTotal ? `Pamięć karty: zajęte ${fmtGB(g.memUsed)} z ${fmtGB(g.memTotal)} (${pct((100 * g.memUsed) / g.memTotal)})` : "");
      gTemp.set(Number.isFinite(g.temp) ? `${fmtNum(g.temp)}°C` : "-");
      const gt = Number.isFinite(g.temp) ? (g.temp >= 83 ? "hot" : g.temp >= 70 ? "warm" : "") : "";
      if (gTemp.el.dataset.tone !== gt) gTemp.el.dataset.tone = gt;
      gPower.set(Number.isFinite(g.power) ? `${fmtNum(g.power)}${g.powerLimit ? ` / ${fmtNum(g.powerLimit)}` : ""} W` : "-");
      gFan.set(Number.isFinite(g.fan) ? `${g.fan}%` : "-");
      gClock.set(Number.isFinite(g.clock) ? `${fmtNum(g.clock)} MHz` : "-");
    }
  }

  function paintTop(host, rows, list, fmt) {
    syncChildren(
      host,
      list.map((p) => {
        let r = rows.get(p.name);
        if (!r) rows.set(p.name, (r = miniProcRow(p)));
        r.set(fmt(p));
        return r.el;
      })
    );
    if (rows.size > 20) for (const k of rows.keys()) if (!list.some((p) => p.name === k)) rows.delete(k);
  }

  function paintSys(d) {
    setText(cpuModel, d.cpu?.model || "");
    cpuThreads.set(String(d.cpu?.threads || "-"));
    cpuProcs.set(fmtNum(d.procCount));
    const mhz = d.cpu?.mhz;
    cpuClock.set(Number.isFinite(d.cpu?.perf) && mhz ? `${fmtNum((mhz * d.cpu.perf) / 100000, 2)} GHz` : Number.isFinite(d.cpu?.perf) ? `${Math.round(d.cpu.perf)}% bazowego` : "-");
    const list = d.cpu?.cores || [];
    ensureCores(list.length);
    if (list.length) cores.classList.add("is-live");
    list.forEach((v, i) => {
      const b = coreBars[i];
      const p = Math.max(3, Math.round(v));
      if (p !== b.p) {
        b.p = p;
        b.fill.style.transform = `scaleY(${p / 100})`;
        b.el.dataset.tip = `Wątek ${i + 1}: ${Math.round(v)}%`;
      }
      const c = loadColor(v, "var(--cyan)");
      if (c !== b.c) b.el.style.setProperty("--sc", (b.c = c));
    });
    const procs = d.procs || [];
    paintTop(cpuTop, cpuRows, [...procs].sort((a, b) => b.cpu - a.cpu).slice(0, 5), (p) => `${fmtNum(p.cpu, 1)}%`);
    paintTop(ramTop, ramRows, [...procs].sort((a, b) => b.mem - a.mem).slice(0, 5), (p) => fmtBytes(p.mem));

    dRead.set(fmtRate(d.disk?.read));
    dWrite.set(fmtRate(d.disk?.write));
    dActive.set(pct(d.disk?.active));
    readSpark.update(sysSeries.read);
    writeSpark.update(sysSeries.write);
    syncChildren(
      volumes,
      (d.disk?.volumes || []).map((v) => {
        let r = volRows.get(v.id);
        if (!r) {
          const name = h("b");
          const free = h("span");
          const bar = createBar({ base: "var(--gold)" });
          r = { el: h("div", { class: "sm-vol" }, h("div", { class: "sm-line" }, name, free), bar.el), name, free, bar };
          volRows.set(v.id, r);
        }
        setText(r.name, `${v.id}${v.label ? ` ${v.label}` : ""}`);
        setText(r.free, `${fmtBytes(v.free)} wolne z ${fmtBytes(v.size)}`);
        r.bar.set(v.size ? (100 * (v.size - v.free)) / v.size : 0);
        tipOnce(r.el, v.size ? `Zajęte ${fmtBytes(v.size - v.free)} z ${fmtBytes(v.size)} (${pct((100 * (v.size - v.free)) / v.size)})` : "");
        return r.el;
      })
    );

    setText(netSub, [d.net?.name, d.net?.speed ? `${fmtNum(d.net.speed / 1e9, 1)} Gb/s` : ""].filter(Boolean).join(" · "));
    nDown.set(fmtRate(d.net?.rx));
    nUp.set(fmtRate(d.net?.tx));
    rxSpark.update(sysSeries.rx);
    txSpark.update(sysSeries.tx);
  }

  function paintPeaks() {
    for (const [el, k] of [[cpuPeak, "cpu"], [ramPeak, "ram"], [gpuPeak, "gpu"]]) {
      const text = range !== "60" && hist ? peakText(hist, k) : "";
      setText(el, text);
      el.hidden = !text;
    }
  }

  function growSparks() {
    if (reduceMotion()) return;
    for (const sp of [cpuSpark, ramSpark, gpuSpark]) animate(sp.el, [{ opacity: 0.25, transform: "scaleY(0.6)" }, { opacity: 1, transform: "none" }], { duration: 380, easing: EASE.out });
  }

  async function refreshHistory(grow = false) {
    clearTimeout(histTimer);
    if (range === "60") return;
    const want = range;
    const req = ++histReq;
    if (document.visibilityState === "visible") {
      try {
        const d = await loadHistory(want);
        if (req !== histReq || want !== range) return;
        hist = d;
        paintLive();
        paintPeaks();
        if (grow) growSparks();
      } catch {
      }
    }
    if (req === histReq && want === range) histTimer = setTimeout(() => refreshHistory(), want === "600" ? 10000 : 30000);
  }

  function setRange(v) {
    range = lastRange = v;
    hist = null;
    if (v === "60") {
      histReq++;
      clearTimeout(histTimer);
      paintLive();
      paintPeaks();
      growSparks();
    } else refreshHistory(true);
  }

  const rangeSeg = createSegmented({
    label: "Zakres wykresów",
    value: range,
    options: RANGES.map(({ value, label }) => ({ value, label })),
    onChange: setRange,
  });
  const rangeBar = h("div", { class: "sm-range" }, h("span", { class: "sm-range-label", text: "Wykresy" }), rangeSeg.el);

  paintLive();
  if (range !== "60") refreshHistory();
  offs.push(on("live:stats", paintLive), subscribeSys(paintSys, { fast: true }), () => {
    histReq++;
    clearTimeout(histTimer);
  });
  const el = h("div", { class: "sm-live" }, rangeBar, h("div", { class: "sm-grid" }, cpuCard, ramCard, gpuCard, diskCard, netCard));
  return { el, destroy: () => offs.forEach((f) => f()) };
}

const plProc = (n) => (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "procesy" : "procesów");

function procsTab() {
  let sort = "cpu";
  let filter = "";
  const search = h("input", { class: "input", type: "search", placeholder: "Szukaj procesu…", autocomplete: "off", enterkeyhint: "search", "aria-label": "Szukaj procesu" });
  const sortSeg = createSegmented({
    label: "Sortuj",
    value: sort,
    options: [
      { value: "cpu", label: "Procesor", icon: "cpu" },
      { value: "mem", label: "Pamięć", icon: "memory-stick" },
    ],
    onChange: (v) => {
      sort = v;
      paint(state.live.sys);
    },
  });
  const list = h("div", { class: "sm-procs", role: "table", "aria-label": "Procesy" });
  const note = h("p", { class: "field-hint", text: "Najbardziej obciążające procesy (zgrupowane po nazwie, jak w Menedżerze zadań). Odświeżane co 2 sekundy." });
  const rows = new Map();

  function row(p) {
    const cpuBar = createBar({ base: "var(--cyan)", className: "sm-pbar" });
    const cpu = h("span", { class: "sm-pnum" });
    const mem = h("span", { class: "sm-pnum" });
    const count = h("small");
    const el = h(
      "div",
      { class: "sm-proc", role: "row" },
      p.icon ? appIconEl({ proc: p.name }, { size: 32, fallback: "app-window", className: "sm-pico" }) : h("span", { class: "app-ico sm-pico is-missing", "aria-hidden": "true" }, icon("app-window")),
      h("div", { class: "sm-pname", role: "cell" }, h("b", { text: p.desc || p.name }), h("small", {}, `${p.name}.exe`, count)),
      h("div", { class: "sm-pcpu", role: "cell" }, cpu, cpuBar.el),
      h("div", { class: "sm-pmem", role: "cell" }, mem)
    );
    return { el, set(x) {
      setText(cpu, `${fmtNum(x.cpu, 1)}%`);
      cpuBar.set(Math.min(100, x.cpu * 2));
      setText(mem, fmtBytes(x.mem));
      setText(count, x.count > 1 ? ` · ${x.count} ${plProc(x.count)}` : "");
    } };
  }

  const head = h("div", { class: "sm-proc sm-proc-head", role: "row" }, h("span"), h("span", { role: "columnheader", text: "Proces" }), h("span", { role: "columnheader", text: "Procesor" }), h("span", { role: "columnheader", text: "Pamięć" }));
  const loading = h("p", { class: "sm-empty", text: "Odczytuję procesy…" });
  const none = h("p", { class: "sm-empty", text: "Brak pasujących procesów" });

  function paint(d) {
    if (!d) {
      syncChildren(list, [loading]);
      return;
    }
    const q = filter.trim().toLowerCase();
    const items = (d.procs || [])
      .filter((p) => !q || `${p.name} ${p.desc || ""}`.toLowerCase().includes(q))
      .sort((a, b) => (sort === "cpu" ? b.cpu - a.cpu || b.mem - a.mem : b.mem - a.mem));
    const nodes = items.map((p) => {
      let r = rows.get(p.name);
      if (!r) {
        r = row(p);
        rows.set(p.name, r);
      }
      r.set(p);
      return r.el;
    });
    syncChildren(list, [head, ...(nodes.length ? nodes : [none])]);
    if (rows.size > items.length + 100) {
      const alive = new Set((d.procs || []).map((p) => p.name));
      for (const k of rows.keys()) if (!alive.has(k)) rows.delete(k);
    }
  }

  search.addEventListener("input", () => {
    filter = search.value;
    paint(state.live.sys);
  });
  paint(state.live.sys);
  const off = subscribeSys(paint, { fast: true });
  const el = h("div", { class: "form-stack" }, h("div", { class: "sm-tools" }, search, sortSeg.el), list, note);
  return { el, destroy: off };
}

const yesNo = (v) => (v ? v : "-");
function dateOnly(s) {
  if (!s) return "";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? String(s) : d.toLocaleDateString("pl-PL", { day: "numeric", month: "long", year: "numeric" });
}

function hwSections(hw) {
  const ramTotal = (hw.ram || []).reduce((a, m) => a + (m.size || 0), 0);
  const sections = [
    {
      icon: "monitor-cog",
      title: "System",
      rows: [
        ["System", hw.os?.name],
        ["Wersja", [hw.os?.version, hw.os?.build ? `kompilacja ${hw.os.build}` : ""].filter(Boolean).join(", ")],
        ["Architektura", hw.os?.arch],
        ["Nazwa komputera", hw.hostname],
        ["Producent", [hw.computer?.maker, hw.computer?.model].filter(Boolean).join(" ")],
        ["Uruchomiony", hw.os?.boot ? `${dateOnly(hw.os.boot)} (${formatUptime(hw.uptime)} temu)` : ""],
      ],
    },
    {
      icon: "cpu",
      title: "Procesor",
      rows: [
        ["Model", hw.cpu?.name],
        ["Rdzenie / wątki", hw.cpu ? `${hw.cpu.cores} / ${hw.cpu.threads}` : ""],
        ["Taktowanie bazowe", hw.cpu?.mhz ? `${fmtNum(hw.cpu.mhz / 1000, 2)} GHz` : ""],
        ["Pamięć podręczna", [hw.cpu?.l2 ? `L2 ${fmtBytes(hw.cpu.l2 * 1024)}` : "", hw.cpu?.l3 ? `L3 ${fmtBytes(hw.cpu.l3 * 1024)}` : ""].filter(Boolean).join(", ")],
        ["Gniazdo", hw.cpu?.socket],
      ],
    },
    {
      icon: "circuit-board",
      title: "Płyta główna",
      rows: [
        ["Model", [hw.board?.maker, hw.board?.model].filter(Boolean).join(" ")],
        ["BIOS", [hw.board?.bios, hw.board?.biosDate ? `z ${dateOnly(hw.board.biosDate)}` : ""].filter(Boolean).join(" ")],
      ],
    },
    {
      icon: "memory-stick",
      title: "Pamięć RAM",
      rows: [
        ["Razem", `${fmtBytes(ramTotal)}${hw.ramSlots ? `, zajęte gniazda ${(hw.ram || []).length} z ${hw.ramSlots}` : ""}`],
        ...(hw.ram || []).map((m, i) => [
          `Moduł ${i + 1}`,
          [fmtBytes(m.size), m.typeName, m.speed ? `${m.speed} MT/s` : "", m.maker && m.maker !== "Unknown" ? m.maker : "", m.part].filter(Boolean).join(" · "),
        ]),
      ],
    },
    ...(hw.gpus || []).map((g, i, all) => ({
      icon: "gpu",
      title: all.length > 1 ? `Karta graficzna ${i + 1}` : "Karta graficzna",
      rows: [
        ["Model", g.name],
        ["Pamięć (VRAM)", g.vram ? fmtBytes(g.vram) : ""],
        ["Sterownik", [g.driver, g.driverDate ? `z ${dateOnly(g.driverDate)}` : ""].filter(Boolean).join(" ")],
        ["Obraz", g.w ? `${g.w} × ${g.h}${g.hz ? `, ${g.hz} Hz` : ""}` : ""],
      ],
    })),
    {
      icon: "hard-drive",
      title: "Dyski",
      rows: (hw.disks || []).map((d) => [d.name, [fmtBytes(d.size), d.media, d.bus, d.health === "Healthy" ? "sprawny" : d.health].filter(Boolean).join(" · ")]),
    },
    { icon: "monitor", title: "Monitory", rows: (hw.monitors || []).map((m, i) => [`Monitor ${i + 1}`, [m.maker, m.name].filter(Boolean).join(" ")]) },
    { icon: "network", title: "Sieć", rows: (hw.nics || []).map((n) => [n.name, [n.desc, n.speed].filter(Boolean).join(" · ")]) },
    { icon: "speaker", title: "Dźwięk", rows: (hw.audio || []).map((a, i) => [`Urządzenie ${i + 1}`, a]) },
    hw.battery ? { icon: "battery", title: "Bateria", rows: [["Stan", `${hw.battery.charge ?? "-"}%`], ["Zasilanie", hw.battery.status || ""]] } : null,
  ].filter(Boolean);
  return sections.map((s) => ({ ...s, rows: s.rows.filter(([, v]) => v !== undefined && v !== null && v !== "") }));
}

function hwText(hw) {
  return hwSections(hw)
    .filter((s) => s.rows.length)
    .map((s) => `${s.title.toUpperCase()}\n${s.rows.map(([k, v]) => `  ${k}: ${v}`).join("\n")}`)
    .join("\n\n");
}

function hardwareTab() {
  const host = h("div", { class: "hw-grid" }, h("div", { class: "sm-empty sm-loading" }, icon("loader-circle"), h("span", { text: "Odczytuję podzespoły… to trwa kilka sekund" })));
  let hw = null;
  const refreshBtn = h("button", { class: "btn btn-soft btn-sm", type: "button" }, icon("refresh-cw"), "Odśwież");
  const copyBtn = h("button", { class: "btn btn-soft btn-sm", type: "button", disabled: true }, icon("copy"), "Kopiuj jako tekst");
  const paint = () => {
    host.replaceChildren(
      ...hwSections(hw)
        .filter((s) => s.rows.length)
        .map((s) =>
          h(
            "section",
            { class: "sm-card hw-card" },
            h("header", { class: "sm-card-head" }, h("span", { class: "sm-card-icon", "aria-hidden": "true" }, icon(s.icon)), h("div", { class: "sm-card-titles" }, h("h3", { text: s.title }))),
            h("dl", { class: "kv" }, ...s.rows.flatMap(([k, v]) => [h("dt", { text: k }), h("dd", { text: capFirst(String(yesNo(v))) })]))
          )
        )
    );
  };
  const load = async (refresh) => {
    refreshBtn.disabled = true;
    try {
      hw = await loadHardware({ refresh });
      copyBtn.disabled = false;
      paint();
    } catch (err) {
      host.replaceChildren(h("p", { class: "sm-empty", text: `Nie udało się odczytać podzespołów: ${err.message}` }));
    } finally {
      refreshBtn.disabled = false;
    }
  };
  refreshBtn.addEventListener("click", () => load(true));
  copyBtn.addEventListener("click", async () => {
    if (!hw) return;
    const ok = await copyText(hwText(hw));
    toast(ok ? "Skopiowano listę podzespołów" : "Nie udało się skopiować", { type: ok ? "ok" : "err", icon: "copy" });
  });
  load(false);
  const el = h("div", { class: "form-stack" }, h("div", { class: "sm-tools end" }, h("p", { class: "field-hint", text: "Bez numerów seryjnych i adresów sprzętowych." }), refreshBtn, copyBtn), host);
  return { el, destroy() {} };
}

const TABS = { live: liveTab, procs: procsTab, hw: hardwareTab, fans: fansTab };
let openSeg = null;

export function openSysMonitor(tab = "live", { instant = false } = {}) {
  if (openSeg && document.querySelector("dialog[open] .sm-host")) {
    openSeg.set(TABS[tab] ? tab : "live");
    return null;
  }
  let current = null;
  const host = h("div", { class: "sm-host" });
  const order = Object.keys(TABS);
  let shown = null;
  const show = (t) => {
    current?.destroy();
    current = (TABS[t] || liveTab)();
    host.replaceChildren(current.el);
    const dir = shown === null ? 0 : Math.sign(order.indexOf(t) - order.indexOf(shown));
    shown = t;
    if (dir && !reduceMotion()) animate(current.el, [{ opacity: 0, transform: `translateX(${dir * 22}px)` }, { opacity: 1, transform: "none" }], { duration: 300, easing: EASE.out });
  };
  const seg = createSegmented({
    label: "Widok",
    value: tab,
    full: true,
    options: [
      { value: "live", label: "Na żywo", icon: "activity" },
      { value: "procs", label: "Procesy", icon: "list-ordered" },
      { value: "hw", label: "Sprzęt", icon: "circuit-board" },
      { value: "fans", label: "Wentylatory", icon: "fan" },
    ],
    onChange: show,
  });
  openSeg = seg;
  show(tab);
  const tabsBar = h("div", { class: "sm-tabs" }, seg.el);
  const dlg = openDialog({
    title: "Monitor komputera",
    subtitle: state.info?.hostname ? `Komputer ${state.info.hostname}` : "",
    icon: "activity",
    size: "xl",
    className: "sysmon-dlg",
    instant,
    body: [tabsBar, host],
    onClose: () => {
      current?.destroy();
      if (openSeg === seg) openSeg = null;
    },
  });
  let scrolled = false;
  dlg.body.addEventListener(
    "scroll",
    () => {
      const s = dlg.body.scrollTop > 4;
      if (s !== scrolled) tabsBar.classList.toggle("is-stuck", (scrolled = s));
    },
    { passive: true }
  );
  return dlg;
}
