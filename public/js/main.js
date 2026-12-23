import { h, icon, $, animate, isTyping, haptic, fold, clamp, setText, safely } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on, emit, applyPrefs, pages, setPref, isGuest, allButtons, CLIENT_ID, DEVICE } from "./state.js";
import { api, connectWS, reconnectNow, hasPendingSave, flushPendingSave, receiveConfig, wsSend } from "./api.js";
import { createMiniPlayer } from "./miniplayer.js";
import { toast } from "./ui/toast.js";
import { dialogOpen } from "./ui/dialog.js";
import { openMenu } from "./ui/popover.js";
import { initTooltips } from "./ui/tooltip.js";
import { initHoverFx } from "./ui/hover-fx.js";
import { initIconFx } from "./ui/icon-fx.js";
import { initAppWindow } from "./app-window.js";
import { initCalm } from "./ui/calm.js";
import { mountDeck, setEditing, goToPage, settleGrid } from "./deck.js";
import { openButtonEditor, openNewPageDialog, openSettings, initPushBadge, openHistory, openOnboarding, maybeTour, openTour, openAppPicker, openClipboard, openTouchpad, openSceneDialog, warmUp, loadWindow, openGithub, openSites, openCalendar, openWorktime, openFocus, askEndFocus } from "./lazy.js";
import { openPalette, setCommands } from "./palette.js";
import { openSchedules } from "./schedules.js";
import { askPin, pinOpen, waitForPin } from "./pin.js";
import { reconcileMedia, statusOf, mediaView, setVolume, toggleMute, artIsLogo } from "./media.js";
import { openPlayer, playerOpen } from "./player.js";
import { openSysMonitor, prewarmSys, subscribeSys } from "./sysmon.js";
import { fmtBytes } from "./charts.js";
import { initAmbient } from "./ambient.js";
import { mountTimers, openTimers, startTimer } from "./timers.js";
import { openMixer } from "./mixer.js";
import { openProjects } from "./projects.js";
import { watchRest, openRest } from "./rest.js";
import { morphOpen, morphSide } from "./morph.js";
import { setMic } from "./audio.js";
import { smartOptimistic } from "./live-tiles.js";
import { minutesText } from "./action-types.js";
import { runButton } from "./run.js";
import { openConnect } from "./connect.js";
import { staleLang } from "./lang-choice.js";
import { mountPresets } from "./presets.js";
import { mountFocus, focusSession } from "./focus-mode.js";
import { mountTasks } from "./tasks.js";
import { mountAutoPage } from "./autopage.js";
import { createQuickPanel } from "./quick.js";
import { mountSysFlip } from "./side-sys.js";
import { openAgent } from "./agents.js";
import { noticeButton, addNotice, setNotices } from "./notices.js";
import { supportButton, refreshLinks, openSponsor, projectLinks } from "./support.js";
import { updateButton, takeUpdated } from "./update.js";
import { createPhoneStrip } from "./phone-strip.js";
import { tr, comma, locale } from "./i18n.js";
import { can, onWindows } from "./platform.js";

applyPrefs();

const LIVE_PARTS = ["claude", "codex", "github", "sites", "calendar", "worktime"];
const loader = $(".loader");
const loaderMsg = $(".loader-msg");
function loaderText(text, retry) {
  loader?.classList.toggle("busy", !retry);
  if (!loaderMsg) return;
  loaderMsg.replaceChildren(h("span", { text }));
  if (retry) loaderMsg.append(h("div", {}, h("button", { class: "btn btn-primary", type: "button", onClick: () => location.reload() }, icon("refresh-cw"), tr("Spróbuj ponownie"))));
}
function hideLoader() {
  loader?.classList.add("hide");
  setTimeout(() => loader?.remove(), 600);
}

function logo() {
  return h("div", { class: "logo", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"));
}

const ui = {};

function gauge(label, cls) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const c of ["g-track", "g-val"]) {
    const circle = document.createElementNS(ns, "circle");
    circle.setAttribute("cx", "12");
    circle.setAttribute("cy", "12");
    circle.setAttribute("r", "10");
    circle.setAttribute("class", c);
    svg.append(circle);
  }
  const val = h("b", { text: "-" });
  const el = h("span", { class: `gauge ${cls}` }, svg, h("span", {}, h("small", { text: label }), val));
  let last = -1;
  let color = "";
  return {
    el,
    set(v) {
      const p = Math.round(Math.max(0, Math.min(100, v || 0)));
      if (p === last) return;
      last = p;
      svg.lastChild.style.strokeDashoffset = String(62.83 * (1 - p / 100));
      const c = p >= 90 ? "var(--rose)" : p >= 75 ? "var(--orange)" : cls === "gauge-ram" ? "var(--violet)" : cls === "gauge-gpu" ? "var(--pink)" : "var(--cyan)";
      if (c !== color) el.style.setProperty("--g", (color = c));
      rollText(val, `${p}%`);
    },
  };
}

function meter(label, cls, { unit = "%", warm = 75, hot = 90 } = {}) {
  const fill = h("i");
  const val = h("b", { text: "-" });
  const el = h("button", { class: `meter ${cls}`, type: "button" }, h("small", { text: label }), h("span", { class: "meter-bar", "aria-hidden": "true" }, fill), val);
  let tone = "";
  return {
    el,
    set(v) {
      const p = Math.max(0, Math.min(100, v || 0));
      fill.style.transform = `scaleX(${(p / 100).toFixed(3)})`;
      const t = p >= hot ? "hot" : p >= warm ? "warm" : "";
      if (t !== tone) el.dataset.tone = tone = t;
      rollText(val, `${Math.round(p)}${unit}`);
    },
  };
}

function sideTemp() {
  const cpu = h("b", { class: "ss-rate" });
  const gpu = h("b", { class: "ss-rate" });
  const pc = h("span", { class: "ss-dir ss-temp" }, icon("cpu"), cpu);
  const pg = h("span", { class: "ss-dir ss-temp" }, icon("gpu"), gpu);
  const el = h("button", { class: "meter meter-net meter-temps", type: "button", hidden: true }, h("small", { text: "TEMP" }), h("span", { class: "ss-net" }, pc, pg));
  const tone = (v, warm, hot) => (v >= hot ? "hot" : v >= warm ? "warm" : "");
  const one = (part, val, v, warm, hot) => {
    const ok = Number.isFinite(v) && v > 0;
    part.hidden = !ok;
    if (!ok) return;
    rollText(val, `${Math.round(v)}°C`);
    const t = tone(v, warm, hot);
    if (part.dataset.tone !== t) part.dataset.tone = t;
  };
  return {
    el,
    set(c, g) {
      one(pc, cpu, c, 80, 90);
      one(pg, gpu, g, 70, 83);
      el.hidden = pc.hidden && pg.hidden;
    },
  };
}

function sideNet() {
  const down = h("b", { class: "ss-rate" });
  const up = h("b", { class: "ss-rate" });
  const dir = (name, cls, val) => h("span", { class: `ss-dir ${cls}` }, icon(name), val, h("span", { class: "ss-unit", text: "/s" }));
  const el = h("button", { class: "meter meter-net", type: "button" }, h("small", { text: tr("SIEĆ") }), h("span", { class: "ss-net" }, dir("arrow-down", "is-down", down), dir("arrow-up", "is-up", up)));
  const rate = (b) => (Number.isFinite(b) ? fmtBytes(b) : "-");
  const hist = { rx: [], tx: [] };
  const paint = (d) => {
    setText(down, rate(d.net?.rx));
    setText(up, rate(d.net?.tx));
    for (const k of ["rx", "tx"]) {
      if (!Number.isFinite(d.net?.[k])) continue;
      hist[k].push(d.net[k]);
      if (hist[k].length > 30) hist[k].shift();
    }
  };
  const long = (b) => {
    const kb = Math.max(0, b) / 1024;
    if (kb < 999.5) return `${Math.round(kb)} kB/s`;
    const mb = kb / 1024;
    return `${(mb < 99.95 ? mb.toFixed(1) : String(Math.round(mb))).replace(".", comma())} MB/s`;
  };
  const rows = () => {
    if (hist.rx.length < 3 || hist.tx.length < 3) return null;
    const maxRx = Math.max(...hist.rx);
    const maxTx = Math.max(...hist.tx);
    const avg = hist.rx.reduce((a, b) => a + b, 0) / hist.rx.length;
    return {
      more: [
        { k: tr("Szczyt ↓"), v: long(maxRx) },
        { k: tr("Szczyt ↑"), v: long(maxTx) },
        { k: tr("Średnio ↓"), v: long(avg) },
      ],
      hint: tr`Ostatnia minuta: szczyt ↓ ${long(maxRx)}, ↑ ${long(maxTx)}`,
    };
  };
  const mq = matchMedia("(min-width: 1000px)");
  let off = null;
  const sync = () => {
    const want = mq.matches && !isGuest();
    if (want && !off) off = subscribeSys(paint);
    else if (!want && off) {
      off();
      off = null;
    }
  };
  mq.addEventListener("change", sync);
  return { el, start: sync, rows };
}

const both = (...items) => ({
  set: (v) => items.forEach((i) => i.set(v)),
  hide: (off) => items.forEach((i) => (i.el.hidden = off)),
});

function brandEl() {
  const dot = h("span", { class: "conn-dot is-wait", "aria-hidden": "true" });
  const text = h("span", { class: "conn-text", text: tr("Łączenie…") });
  const name = h("span", { class: "brand-name" });
  ui.connDots.push(dot);
  ui.connTexts.push(text);
  ui.brandNames.push(name);
  return h("button", { class: "brand", type: "button", "aria-label": tr("Połączenie i urządzenia"), "data-tip": tr("Połącz telefon lub tablet (kod QR)"), onClick: () => (isGuest() ? openSettings("devices") : openConnect()) }, logo(), h("span", { class: "brand-text" }, name, h("span", { class: "brand-sub" }, dot, text)));
}

function foldSide() {
  setPref("sideMini", !state.prefs.sideMini);
  settleGrid();
}

function sideToggle() {
  const el = h("button", { class: "side-toggle fx", type: "button", onClick: () => morphSide(foldSide) });
  const paint = () => {
    const mini = Boolean(state.prefs.sideMini);
    const label = mini ? tr("Rozwiń panel boczny") : tr("Zwiń panel boczny do ikon");
    el.setAttribute("aria-label", label);
    el.setAttribute("aria-expanded", String(!mini));
    el.dataset.tip = label;
    el.replaceChildren(icon(mini ? "chevrons-right" : "chevrons-left"));
  };
  paint();
  on("prefs", ({ key }) => key === "sideMini" && paint());
  return el;
}

function buildShell() {
  const app = $("#app");
  const guest = isGuest();
  Object.assign(ui, { connDots: [], connTexts: [], brandNames: [] });

  ui.tabsDock = h("div", { class: "tabs", role: "tablist", "aria-label": tr("Strony"), id: "tabs-dock" });
  ui.tabsSide = h("div", { class: "tabs tabs--v", role: "tablist", "aria-label": tr("Strony"), "aria-orientation": "vertical", id: "tabs-side" });

  const ring = { cpu: gauge("CPU", "gauge-cpu"), ram: gauge("RAM", "gauge-ram"), gpu: gauge("GPU", "gauge-gpu") };
  const bars = { cpu: meter("CPU", "meter-cpu"), ram: meter("RAM", "meter-ram"), gpu: meter("GPU", "meter-gpu") };
  ui.cpu = both(ring.cpu, bars.cpu);
  ui.ram = both(ring.ram, bars.ram);
  ui.gpu = both(ring.gpu, bars.gpu);
  ui.gpu.hide(true);
  ui.temp = sideTemp();
  ui.net = sideNet();
  ui.clock = h("span", { class: "sys-clock" });
  ui.sideClock = h("b", { class: "side-clock" });
  ui.sideDate = h("span", { class: "side-date" });
  const openMon = (from) => morphOpen(from, "sys-morph", ({ instant }) => openSysMonitor("live", { instant }), (ctrl) => ctrl.panel);
  const sysChip = h("button", { class: "sys-chip", type: "button", "aria-label": tr("Monitor komputera"), "data-tip": tr("Monitor komputera: procesy, karta graficzna, dyski, podzespoły"), hidden: guest, onClick: () => openMon(sysChip), onPointerenter: prewarmSys, onPointerdown: prewarmSys }, ring.cpu.el, ring.ram.el, ring.gpu.el, ui.clock);
  const sysCard = h(
    "div",
    { class: "side-sys fx-card", hidden: guest, onPointerenter: prewarmSys, onPointerdown: prewarmSys },
    h(
      "button",
      { class: "side-sys-head", type: "button", "aria-label": tr("Monitor komputera"), "data-tip": tr("Monitor komputera: procesy, karta graficzna, dyski, podzespoły"), onClick: () => openMon(sysCard) },
      h("span", { class: "side-label" }, icon("activity"), tr("Komputer")),
      h("span", { class: "side-time" }, ui.sideClock, ui.sideDate)
    ),
    h("div", { class: "ss-body" }, h("div", { class: "ss-front" }, bars.cpu.el, bars.ram.el, bars.gpu.el, ui.temp.el, ui.net.el))
  );
  if (!guest) mountSysFlip(sysCard, { cpu: bars.cpu.el, ram: bars.ram.el, gpu: bars.gpu.el, temp: ui.temp.el, net: ui.net.el }, { netRows: ui.net.rows, onOpen: () => openMon(sysCard) });

  const btn = (iconName, label, onClick, extra = {}, tip = label) => h("button", { class: "icon-btn", type: "button", "aria-label": label, "data-tip": tip, onClick, ...extra }, icon(iconName));
  ui.editBtn = h("button", { class: "icon-btn edit-btn", type: "button", "aria-label": tr("Tryb edycji"), "data-tip": tr("Układaj, zmieniaj rozmiar i dodawaj kafelki|E"), onClick: () => setEditing(!state.editing) }, icon("pencil"), h("span", { class: "btn-text", text: tr("Edytuj") }));
  ui.fsBtn = btn("maximize", tr("Pełny ekran"), toggleFullscreen, { class: "icon-btn hide-sm hide-md" }, tr("Pełny ekran|F"));
  ui.playerBtn = btn("disc-3", tr("Odtwarzacz"), () => openPlayer(), { class: "icon-btn player-btn" }, tr("Odtwarzacz na pełnym ekranie|P"));
  const search = h(
    "button",
    { class: "icon-btn search-btn act-search", type: "button", "aria-label": tr("Szukaj przycisków i poleceń"), "data-tip": tr("Szukaj i polecenia|Ctrl+K"), onClick: () => openPalette() },
    icon("search"),
    h("span", { class: "search-text", text: guest ? tr("Szukaj przycisków…") : tr("Szukaj przycisków i poleceń…") }),
    h("kbd", { class: "search-kbd", text: tr("Ctrl K") })
  );
  const actions = h(
    "div",
    { class: "top-actions" },
    sysChip,
    ui.playerBtn,
    search,
    guest ? null : btn("workflow", tr("Automatyzacje"), () => openSchedules(), { class: "icon-btn hide-sm hide-md" }, tr("Automatyzacje: o godzinie, po starcie, przy programie, gdy gorąco")),
    guest ? null : btn("history", tr("Historia"), () => openHistory(), { class: "icon-btn hide-sm hide-md" }),
    guest ? h("span", { class: "guest-badge", "data-tip": tr("Tryb gościa: tylko wybrane strony, bez edycji") }, icon("user"), h("span", { class: "btn-text", text: tr("Gość") })) : ui.editBtn,
    document.fullscreenEnabled ? ui.fsBtn : null,
    guest ? null : updateButton(),
    guest ? null : moreSupport(supportButton()),
    guest ? null : moreButton(),
    guest ? null : noticeButton(),
    btn("settings", tr("Ustawienia"), () => openSettings(), { class: "icon-btn act-settings" })
  );

  ui.miniSide = createMiniPlayer("side");
  ui.miniFloat = createMiniPlayer("float");
  ui.quick = safely(createQuickPanel, null);
  const side = h(
    "aside",
    { class: "side", "aria-label": tr("Nawigacja") },
    brandEl(),
    h("div", { class: "side-pages" }, h("div", { class: "side-top" }, h("span", { class: "side-label" }, icon("layers"), tr("Strony")), sideToggle()), ui.tabsSide),
    ui.quick?.el,
    h("div", { class: "side-foot" }, ui.miniSide.el, sysCard)
  );

  const topbar = h("header", { class: "topbar" }, brandEl(), actions);
  ui.pageTitle = h("h1");
  ui.pageCount = h("span", { class: "count" });
  ui.grid = h("div", { class: "grid", role: "region" });
  const strip = guest ? null : safely(() => createPhoneStrip({ openAgent, openMonitor: () => openSysMonitor("live") }), null);
  const main = h("main", { class: "app-main", id: "main" }, strip?.el, h("div", { class: "page-head" }, ui.pageTitle, ui.pageCount), h("div", { class: "grid-wrap" }, ui.grid));
  const dock = h("nav", { class: "dock", "aria-label": tr("Strony") }, ui.tabsDock);
  app.replaceChildren(side, topbar, main, ui.miniFloat.el, dock);
  paintName();
}

function paintName() {
  const name = state.config?.settings?.name || state.info?.name || "Deckly";
  for (const n of ui.brandNames) n.textContent = name.toUpperCase();
  document.title = name;
}

function tickClock() {
  const d = new Date();
  const time = d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
  if (ui.clock) rollText(ui.clock, time);
  if (ui.sideClock) rollText(ui.sideClock, time);
  if (ui.sideDate) ui.sideDate.textContent = d.toLocaleDateString(locale(), { day: "numeric", month: "short" });
  setTimeout(tickClock, 60000 - (Date.now() % 60000) + 20);
}

let offlineBar = null;
let retryIn = 0;
let retryTimer = null;
let connStatus = "connecting";
let latency = null;

function paintConn() {
  const s = connStatus;
  const slow = s === "online" && latency > 150;
  const text = s === "online" ? (slow ? tr("Wolne połączenie") : tr("Połączono")) : s === "offline" ? tr("Brak połączenia") : tr("Łączenie…");
  const tip = s === "online" && latency !== null ? tr`Komputer odpowiada w ${Math.max(1, Math.round(latency))} ms` : "";
  const cls = `conn-dot${s === "online" ? "" : s === "offline" ? " is-off" : " is-wait"}${slow ? " is-slow" : ""}`;
  for (const d of ui.connDots || []) if (d.className !== cls) d.className = cls;
  for (const t of ui.connTexts || []) {
    if (t.textContent !== text) t.textContent = text;
    if ((t.dataset.tip || "") !== tip) t.dataset.tip = tip;
  }
}

function setConn(status) {
  connStatus = status;
  if (status !== "online") latency = null;
  paintConn();
  document.documentElement.classList.toggle("is-offline", status === "offline");
  if (status === "offline") showOffline();
  else if (status === "online") {
    hideOffline();
    ping();
  }
}

let pingT = 0;
function ping() {
  clearTimeout(pingT);
  if (connStatus !== "online") return;
  if (document.visibilityState === "visible") wsSend({ type: "ping", t: Math.round(performance.now() * 10) / 10 });
  pingT = setTimeout(ping, 5000);
}
on("ws:pong", ({ t }) => {
  const rtt = performance.now() - Number(t);
  if (!Number.isFinite(rtt) || rtt < 0 || rtt > 10000) return;
  latency = latency === null ? rtt : latency * 0.6 + rtt * 0.4;
  paintConn();
});
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && ping());

function showOffline() {
  if (offlineBar) return;
  const text = h("span", { text: tr("Sprawdź, czy Deckly działa na komputerze.") });
  offlineBar = h(
    "div",
    { class: "offline", role: "alert" },
    h("div", { class: "offline-icon" }, icon("wifi-off")),
    h("div", { class: "offline-text" }, h("b", { text: tr("Brak połączenia z komputerem") }), text),
    h("button", { class: "btn btn-soft btn-sm", type: "button", onClick: () => reconnectNow() }, icon("refresh-cw"), tr("Połącz"))
  );
  offlineBar._text = text;
  document.body.append(offlineBar);
  haptic([20, 60, 20]);
}

function hideOffline() {
  clearInterval(retryTimer);
  if (!offlineBar) return;
  const bar = offlineBar;
  offlineBar = null;
  const a = animate(bar, [{ opacity: 1 }, { opacity: 0, transform: "translate(-50%, -10px)" }], { duration: 200, easing: "ease-in" });
  Promise.resolve(a.finished).catch(() => {}).then(() => bar.remove());
  toast(tr("Połączono ponownie"), { type: "ok", icon: "wifi", duration: 1800 });
}

on("retry-in", (ms) => {
  retryIn = Math.round(ms / 1000);
  clearInterval(retryTimer);
  retryTimer = setInterval(() => {
    retryIn -= 1;
    if (offlineBar?._text) offlineBar._text.textContent = retryIn > 0 ? tr`Ponowna próba za ${retryIn} s…` : tr("Łączenie…");
    if (retryIn <= 0) clearInterval(retryTimer);
  }, 1000);
});

function pushSeries(stats) {
  const vals = { cpu: stats.cpu, ram: stats.ram, gpu: stats.gpu?.util };
  const now = Date.now();
  for (const k of ["cpu", "ram", "gpu"]) {
    if (!Number.isFinite(vals[k])) continue;
    const arr = (state.live.series[k] ||= []);
    const times = (state.live.seriesT[k] ||= []);
    arr.push(vals[k]);
    times.push(now);
    if (arr.length > 60) arr.shift();
    while (times.length > arr.length) times.shift();
  }
}

function seriesTimes(arr) {
  const now = Date.now();
  return arr.map((_, i) => now - (arr.length - 1 - i) * 2000);
}

function applyStats(s) {
  state.live.stats = s;
  ui.cpu?.set(s.cpu);
  ui.ram?.set(s.ram);
  if (ui.gpu) {
    ui.gpu.hide(!s.gpu);
    if (s.gpu) ui.gpu.set(s.gpu.util);
  }
  ui.temp?.set(s.cpuTemp, s.gpu?.temp);
  emit("live:stats");
}

function applyMedia(m) {
  state.live.media = m;
  reconcileMedia(m);
  const playing = statusOf(m) === "playing";
  document.documentElement.classList.toggle("is-playing", playing);
  ui.playerBtn?.classList.toggle("is-live", playing);
  emit("live:media");
}

let artSeq = 0;
async function setArt(art) {
  const seq = ++artSeq;
  if (!art?.data) {
    state.live.art = art?.key ? { key: art.key, data: "" } : null;
    emit("live:art");
    return;
  }
  if (state.live.art?.key === art.key && state.live.art.data === art.data) return emit("live:art");
  const logo = await artIsLogo(art.data);
  if (seq !== artSeq) return;
  state.live.art = { key: art.key, data: art.data, logo };
  emit("live:art");
}

let build = "";
let reloadTimer = 0;
let lastInput = Date.now();

function noteBuild(next) {
  if (!next) return;
  if (!build) build = next;
  else if (next !== build) queueReload();
}

function queueReload(flag = "1") {
  clearTimeout(reloadTimer);
  const go = () => {
    const quiet = Date.now() - lastInput;
    const typing = isTyping({ target: document.activeElement });
    const wait = state.editing || typing || hasPendingSave() || pinOpen() || quiet < (dialogOpen() ? 60000 : 3000);
    if (wait) {
      reloadTimer = setTimeout(go, 1500);
      return;
    }
    try {
      if (flag) sessionStorage.setItem("deckly-updated", flag);
    } catch {
    }
    location.reload();
  };
  reloadTimer = setTimeout(go, 400);
}

function wireLive() {
  on("conn", setConn);
  on("ws:hello", (msg) => {
    noteBuild(msg.build);
    if (staleLang(msg.lang)) queueReload("");
    refreshLinks();
  });
  on("ws:lang", (msg) => staleLang(msg.lang) && queueReload(""));
  on("ws:reload", (msg) => noteBuild(msg.build));
  for (const ev of ["pointerdown", "keydown", "wheel"]) document.addEventListener(ev, () => (lastInput = Date.now()), { capture: true, passive: true });
  on("ws:hello", (msg) => {
    if (msg.role && msg.role !== state.role) {
      location.reload();
      return;
    }
    receiveConfig(msg);
    flushPendingSave();
    paintName();
    if (Number.isFinite(msg.mic)) {
      state.live.mic = msg.mic;
      emit("live:mic");
    }
    if (Array.isArray(msg.running)) {
      state.live.liveApps = new Set(msg.running);
      emit("live:running");
    }
    if (msg.services) {
      state.live.services = msg.services;
      emit("live:services");
    }
    for (const id of LIVE_PARTS) {
      if (!msg[id]) continue;
      state.live[id] = msg[id];
      emit(`live:${id}`);
    }
    if (Array.isArray(msg.notices)) setNotices(msg.notices);
    if (msg.series) {
      state.live.series = { cpu: [...(msg.series.cpu || [])], ram: [...(msg.series.ram || [])], gpu: [...(msg.series.gpu || [])] };
      state.live.seriesT = { cpu: seriesTimes(state.live.series.cpu), ram: seriesTimes(state.live.series.ram), gpu: seriesTimes(state.live.series.gpu) };
    }
    if (msg.stats) applyStats(msg.stats);
    if (msg.volume) {
      state.live.volume = msg.volume;
      emit("live:volume");
    }
    applyMedia(msg.media || null);
    setArt(msg.art || null);
  });
  on("ws:stats", (msg) => {
    const s = { ...msg };
    delete s.type;
    pushSeries(s);
    applyStats(s);
  });
  on("ws:volume", ({ level, muted }) => {
    state.live.volume = { level, muted };
    emit("live:volume");
  });
  on("ws:media", ({ media }) => applyMedia(media));
  on("ws:mic", ({ state: m }) => {
    if (m === state.live.mic) return;
    state.live.mic = m;
    emit("live:mic");
  });
  on("ws:running", ({ ids }) => {
    state.live.liveApps = new Set(ids || []);
    emit("live:running");
  });
  on("ws:services", ({ states }) => {
    state.live.services = states || {};
    emit("live:services");
  });
  on("ws:art", ({ key, data }) => setArt({ key, data }));
  on("ws:config", (msg) => {
    receiveConfig(msg);
    paintName();
  });
  on("ws:executed", ({ entry }) => {
    state.history.unshift(entry);
    if (state.history.length > 200) state.history.length = 200;
    emit("history:new", entry);
  });
  on("ws:history-cleared", () => {
    state.history = [];
    emit("history");
  });
  on("ws:open", ({ what }) => {
    if (isGuest()) return;
    if (what === "connect") openConnect();
    if (what === "monitor" && !document.querySelector("dialog[open] .sm-host")) openSysMonitor();
    if (what === "fans" && can("fans")) openSysMonitor("fans");
    if (what === "claude" || what === "codex") openAgent(what);
  });
  for (const id of LIVE_PARTS) {
    on(`ws:${id}`, (msg) => {
      const c = { ...msg };
      delete c.type;
      state.live[id] = c;
      emit(`live:${id}`);
    });
  }
  on("ws:notify", (n) => {
    if (isGuest() || !n.title) return;
    addNotice(n);
  });
  let saveToast = null;
  on("save-state", (now) => {
    if (now !== "saved") return;
    saveToast?.dismiss();
    saveToast = null;
  });
  on("save-error", (err) => {
    if (err.pin) return;
    saveToast?.dismiss();
    saveToast = toast(tr("Nie udało się zapisać zmian"), { type: "err", detail: err.message, action: { label: tr("Ponów"), onClick: () => flushPendingSave() } });
  });
  on("save-conflict", () => {
    paintName();
    toast(tr("Twoja ostatnia zmiana się nie zapisała"), { type: "err", duration: 8000, detail: tr("Panel zmienił się na innym urządzeniu. Zrób swoją zmianę jeszcze raz.") });
  });
  on("panel-name", paintName);

  const TOOL_OPEN = {
    touchpad: () => loadWindow("touchpad", "openTouchpad"),
    clipboard: () => loadWindow("clipboard", "openClipboard"),
    timer: () => openTimers,
    mixer: () => openMixer,
    projects: () => openProjects,
  };
  on("open-tool", async ({ tool, from }) => {
    if (isGuest()) {
      toast(tr("Tryb gościa: to narzędzie jest niedostępne"), { type: "err", icon: "user" });
      return;
    }
    if (tool === "scene") return openSceneDialog();
    const open = await TOOL_OPEN[tool]?.();
    if (open) morphOpen(from, "tile-morph", (how) => open(how), (ctrl) => ctrl.panel);
  });
}

let authing = null;
async function unlock(setup) {
  if (setup) await waitForPin();
  if (setup && !state.info?.pinRequired) return;
  await askPin({ message: state.pin && !setup ? tr("PIN się zmienił lub wygasł") : "" });
}
on("auth-required", async (err) => {
  if (authing || pinOpen()) return;
  authing = unlock(err?.setup);
  await authing;
  authing = null;
  if (state.config) reconnectNow();
});

function moreSupport(el) {
  el.classList.add("hide-md");
  return el;
}

function moreButton() {
  const more = h("button", { class: "icon-btn more-btn", type: "button", "aria-label": tr("Więcej"), "aria-haspopup": "menu", "data-tip": tr("Więcej") }, icon("ellipsis"));
  more.addEventListener("click", () =>
    openMenu(more, [
      { label: tr("Automatyzacje"), iconNode: icon("workflow"), onClick: () => openSchedules() },
      { label: tr("Historia"), iconNode: icon("history"), onClick: () => openHistory() },
      document.fullscreenEnabled ? { label: document.fullscreenElement ? tr("Zamknij pełny ekran") : tr("Pełny ekran"), iconNode: icon("maximize"), onClick: toggleFullscreen } : null,
      projectLinks().sponsor ? "sep" : null,
      projectLinks().sponsor ? { label: tr("Wesprzyj Deckly"), iconNode: icon("heart"), onClick: () => openSponsor() } : null,
    ])
  );
  return more;
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen({ navigationUI: "hide" });
  } catch {
    toast(tr("Pełny ekran niedostępny w tej przeglądarce"), { type: "err" });
  }
}
document.addEventListener("fullscreenchange", () => {
  ui.fsBtn?.replaceChildren(icon(document.fullscreenElement ? "minimize" : "maximize"));
  ui.fsBtn?.classList.toggle("is-active", Boolean(document.fullscreenElement));
});

let wakeLock = null;
async function syncWakeLock() {
  if (!("wakeLock" in navigator)) return;
  try {
    if (state.prefs.wakeLock && document.visibilityState === "visible" && !wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => (wakeLock = null));
    } else if (!state.prefs.wakeLock && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
  }
}
document.addEventListener("visibilitychange", syncWakeLock);
on("wake-lock", syncWakeLock);
on("prefs", ({ key }) => key === "wakeLock" && syncWakeLock());

function watchIdlePlayer() {
  let lastInput = Date.now();
  const touch = () => (lastInput = Date.now());
  for (const ev of ["pointerdown", "keydown", "wheel"]) window.addEventListener(ev, touch, { passive: true, capture: true });
  setInterval(() => {
    const secs = Number(state.prefs.playerIdle) || 0;
    if (!secs || playerOpen() || dialogOpen() || pinOpen() || state.editing || document.visibilityState !== "visible") return;
    if (!mediaView()?.playing) return;
    if (Date.now() - lastInput >= secs * 1000) openPlayer({ auto: true });
  }, 5000);
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  state.installPrompt = e;
  emit("install-available");
});
window.addEventListener("appinstalled", () => {
  state.installPrompt = null;
  toast(tr("Panel zainstalowany jako aplikacja"), { type: "ok", icon: "check" });
});

function onGlobalKey(e) {
  if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
    e.preventDefault();
    if (!pinOpen()) openPalette({ keyboard: true });
    return;
  }
  if (isTyping(e) || dialogOpen() || pinOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "/") {
    e.preventDefault();
    openPalette({ keyboard: true });
  } else if (e.key === "f" || e.key === "F") {
    if (document.fullscreenEnabled) toggleFullscreen();
  } else if (e.key === "p" || e.key === "P") {
    openPlayer();
  } else if ((e.key === "m" || e.key === "M") && !isGuest()) {
    openMixer();
  } else if (e.key === "?") {
    openSettings("info");
  }
}

const NUM = (s, max) => clamp(Math.round(Number(s)), 0, max);

function quickVolume(fq) {
  const m = fq.match(/^(glosnosc|glos|vol|volume|dzwiek|sound|lautstarke|ton)\s*(\d{1,3})\s*%?$/);
  if (!m) return null;
  const v = NUM(m[2], 100);
  return { label: tr`Głośność ${v}%`, sub: tr("Ustaw głośność komputera"), icon: v ? "volume-2" : "volume-x", run: () => setVolume(v) };
}

function quickTerminal(fq, raw) {
  const m = /^\s*(?:>|\$)\s*(.*)$/s.exec(raw || "");
  if (!m) return null;
  const command = m[1].trim().slice(0, 4000);
  const action = { type: "terminal", shell: "auto", window: "tab", command, run: false };
  return {
    label: command ? `Terminal: ${command}` : "Terminal",
    sub: command ? tr("Otworzy okno na komputerze z wpisanym poleceniem, zatwierdzasz je Enterem") : onWindows ? tr("Nowa karta PowerShell na komputerze") : tr("Nowy terminal na komputerze"),
    icon: "terminal",
    run: () => runButton({ id: "", label: "Terminal", icon: "terminal", color: "green", action }, { source: "palette" }),
  };
}

function quickTimer(fq, raw) {
  const m = fq.match(/^(minutnik|timer|odlicz|countdown)\s+(\d{1,4})\s*(s|sek|sekunden|sec|seconds?|minuten?|minutes?|min|m|h|godz|hours?|std|stunden?)?\b\s*(.*)$/);
  if (!m) return null;
  const n = Number(m[2]);
  const unit = m[3] || "min";
  const secs = /^(h|godz|st)/.test(unit) ? n * 3600 : unit.startsWith("s") ? n : n * 60;
  if (secs < 5 || secs > 24 * 3600) return null;
  const label = m[4] ? raw.slice(fq.length - m[4].length).trim().slice(0, 40) : "";
  const text = secs < 60 ? `${secs} s` : minutesText(Math.round(secs / 60));
  return {
    label: [tr`Minutnik ${text}`, label].filter(Boolean).join(": "),
    sub: tr("Odliczanie z dzwonkiem na tym i innych urządzeniach"),
    icon: "timer",
    run: async () => {
      const t = await startTimer({ seconds: secs, label });
      if (t) toast(tr`Minutnik: ${text}`, { type: "ok", icon: "timer", duration: 2000 });
    },
  };
}

function quickSleep(fq) {
  const m = fq.match(/^(wylacznik|sleep|usypiacz|schlaf|schlafen)\s+(\d{1,3})\s*(min|m)?$/);
  if (!m) return null;
  const mins = NUM(m[2], 600);
  if (mins < 1) return null;
  return {
    label: tr`Zatrzymaj muzykę za ${minutesText(mins)}`,
    sub: tr("Wyłącznik czasowy (pauza na komputerze)"),
    icon: "moon-star",
    run: async () => {
      const t = await startTimer({ minutes: mins, then: "pause", label: tr("Wyłącznik") });
      if (t) toast(tr`Muzyka zatrzyma się za ${minutesText(mins)}`, { type: "ok", icon: "moon-star", duration: 2400 });
    },
  };
}

function quickBright(fq) {
  const m = fq.match(/^(jasnosc|swiatlo|lampa|brightness|light|lamp|helligkeit|licht|lampe)\s+(\d{1,3})\s*%?\s*(.*)$/);
  if (!m) return null;
  const level = clamp(Math.round(Number(m[2])), 1, 100);
  const name = m[3].trim();
  const lamps = allButtons().filter(({ button: b }) => b.action?.type === "smart" && b.action.device);
  if (!lamps.length) return null;
  const hit = name ? lamps.find(({ button: b }) => fold(b.label || "").includes(name)) : lamps[0];
  if (!hit) return null;
  const device = hit.button.action.device;
  return {
    label: [tr`Jasność ${level}%`, hit.button.label].filter(Boolean).join(": "),
    sub: tr("Smarthome"),
    icon: "sun",
    run: async () => {
      const action = { type: "smart", device, op: "brightness", level };
      try {
        await api("/action", { method: "POST", body: { action, label: tr`Jasność ${level}%`, icon: "sun", client: CLIENT_ID, device: DEVICE } });
        smartOptimistic(action);
        haptic(10);
      } catch (err) {
        if (!err.pin) toast(tr("Nie udało się zmienić jasności"), { type: "err", detail: err.message });
      }
    },
  };
}

function registerCommands() {
  if (isGuest()) {
    setCommands([
      { id: "goto", hidden: true, run: (i) => goToPage(i) },
      { parse: quickVolume },
      { label: tr("Odtwarzacz na pełnym ekranie"), icon: "disc-3", keywords: tr("muzyka spotify teraz odtwarzane utwór"), kbd: "P", run: () => openPlayer() },
      { label: tr("Wycisz dźwięk"), icon: "volume-x", keywords: tr("mute cisza głośność"), run: () => toggleMute() },
      { label: tr("Ekran spoczynku"), icon: "moon", keywords: tr("zegar wygaszacz bezczynność"), run: () => openRest() },
      { label: tr("Wygląd i motyw"), icon: "palette", keywords: tr("kolor ciemny jasny"), run: () => openSettings("look") },
    { label: tr("Przełącz motyw"), icon: "sun", keywords: tr("ciemny jasny dark light"), run: () => setPref("theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark") },
      { label: tr("Pełny ekran"), icon: "maximize", kbd: "F", run: toggleFullscreen, hidden: !document.fullscreenEnabled },
    ]);
    return;
  }
  setCommands([
    { id: "goto", hidden: true, run: (i) => goToPage(i) },
    { parse: quickVolume },
    { parse: quickTimer },
    { parse: quickSleep },
    { parse: quickBright },
    { parse: quickTerminal },
    { label: tr("Mikser głośności"), icon: "audio-lines", keywords: tr("aplikacje dźwięk wyjście słuchawki głośniki urządzenie"), kbd: "M", run: () => openMixer() },
    { label: tr("Wycisz dźwięk"), icon: "volume-x", keywords: tr("mute cisza głośność"), run: () => toggleMute() },
    { label: tr("Mikrofon: włącz lub wycisz"), icon: "mic", keywords: tr("mute mikrofon rozmowa"), run: () => setMic("toggle") },
    { label: tr("Touchpad i klawiatura"), icon: "mouse-pointer-2", keywords: tr("myszka kursor pisanie sterowanie pilot"), run: () => openTouchpad() },
    { label: tr("Schowek"), icon: "clipboard", keywords: tr("kopiuj wklej tekst link telefon"), run: () => openClipboard() },
    { label: tr("Wybór projektu"), icon: "folder-open", keywords: tr("projekty git gałąź pull push repozytorium"), run: () => openProjects() },
    { label: tr("Minutniki"), icon: "timer", keywords: tr("odliczanie stoper alarm czas"), run: () => openTimers() },
    { label: tr("Wyłącznik czasowy muzyki"), icon: "moon-star", keywords: tr("sen zasypianie pauza stop"), run: () => openTimers({ then: "pause", minutes: 30, label: tr("Wyłącznik") }) },
    { label: tr("Preset z obecnego stanu"), icon: "clapperboard", keywords: tr("scena stan makro preset głośność lampy zapamiętaj"), run: () => openSceneDialog() },
    { label: tr("Ekran spoczynku"), icon: "moon", keywords: tr("zegar wygaszacz bezczynność"), run: () => openRest() },
    { label: tr("Nowy przycisk"), icon: "plus", keywords: tr("dodaj utwórz"), kbd: "N", run: () => openButtonEditor({}) },
    { label: tr("Nowa strona"), icon: "layers", keywords: tr("dodaj zakładka"), run: () => openNewPageDialog() },
    { label: tr("Dodaj aplikacje z komputera"), icon: "app-window", keywords: tr("programy ikony menu start zainstalowane"), run: () => openAppPicker() },
    { label: tr("Połącz telefon (kod QR)"), icon: "qr-code", keywords: tr("adres tablet urządzenia sieć wifi skanuj połączone"), run: () => openConnect() },
    { label: tr("Odtwarzacz na pełnym ekranie"), icon: "disc-3", keywords: tr("muzyka spotify teraz odtwarzane utwór"), kbd: "P", run: () => openPlayer() },
    { label: tr("Monitor komputera"), icon: "activity", keywords: tr("wydajność cpu ram gpu vram dysk sieć"), run: () => openSysMonitor("live") },
    { label: tr("Procesy"), icon: "list-ordered", keywords: tr("menedżer zadań programy obciążenie"), run: () => openSysMonitor("procs") },
    { label: tr("Podzespoły komputera"), icon: "circuit-board", keywords: tr("sprzęt procesor karta graficzna płyta pamięć dyski specyfikacja"), run: () => openSysMonitor("hw") },
    can("fans") && { label: tr("Wentylatory"), icon: "fan", keywords: tr("obroty chłodzenie temperatura tryb administratora cichy pełne"), run: () => openSysMonitor("fans") },
    { label: tr("Tryb edycji"), icon: "pencil", keywords: tr("edytuj układ przeciągnij"), kbd: "E", run: () => setEditing(!state.editing) },
    { label: tr("Automatyzacje"), icon: "workflow", keywords: tr("harmonogram plan godzina automatycznie wyzwalacz start program bezczynność temperatura gorąco"), run: () => openSchedules() },
    { label: tr("Claude: limity i sesje"), icon: "bot", keywords: tr("limit tydzień tokeny sesje asystent"), run: () => openAgent("claude"), get hidden() { return !state.live.claude?.installed; } },
    { label: tr("Codex: limity i sesje"), icon: "bot", keywords: tr("chatgpt openai limit tydzień tokeny sesje asystent"), run: () => openAgent("codex"), get hidden() { return !state.live.codex?.installed; } },
    { label: tr("Skupienie"), icon: "focus", keywords: tr("skupienie praca cisza powiadomienia nie przeszkadzać pomodoro"), run: () => openFocus() },
    { label: tr("Zakończ skupienie"), icon: "focus", keywords: tr("skupienie koniec przerwij"), run: () => askEndFocus(), get hidden() { return !focusSession(); } },
    { label: tr("GitHub: PR-y i testy"), icon: "git-pull-request", keywords: tr("github pull request testy actions repozytorium przegląd kodu"), run: () => openGithub(), get hidden() { return !state.live.github?.on; } },
    { label: tr("Monitor stron"), icon: "globe", keywords: tr("strony klientów działa awaria certyfikat uptime"), run: () => openSites(), get hidden() { return !state.live.sites?.on; } },
    { label: tr("Kalendarz"), icon: "calendar-days", keywords: tr("spotkania dołącz rozmowa meet teams google outlook"), run: () => openCalendar(), get hidden() { return !state.live.calendar?.on; } },
    { label: tr("Czas pracy"), icon: "hourglass", keywords: tr("projekty klienci godziny wycena raport"), run: () => openWorktime(), get hidden() { return !state.live.worktime?.on; } },
    { label: tr("Dodatki"), icon: "blocks", keywords: tr("github codex włącz wyłącz funkcje rozszerzenia"), run: () => openSettings("addons") },
    can("taskbar") && { label: tr("Pasek zadań: parametry"), icon: "chart-line", keywords: tr("cpu gpu sieć temperatura wykres zasobnik windows"), run: () => openSettings("taskbar") },
    can("admin") && { label: tr("Tryb administratora"), icon: "shield-check", keywords: tr("admin uac wentylatory usługi zawsze"), run: () => openSettings("admin") },
    { label: tr("Historia"), icon: "history", keywords: tr("ostatnie akcje"), run: () => openHistory() },
    { label: tr("Ustawienia"), icon: "settings", keywords: tr("opcje konfiguracja"), run: () => openSettings() },
    { label: tr("Wygląd i motyw"), icon: "palette", keywords: tr("kolor ciemny jasny"), run: () => openSettings("look") },
    { label: tr("Język"), icon: "globe", keywords: "język language sprache english deutsch polski angielski niemiecki", run: () => openSettings("panel") },
    { label: tr("Przełącz motyw"), icon: "sun", keywords: tr("ciemny jasny dark light"), run: () => setPref("theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark") },
    { label: tr("Ustawienia: urządzenia"), icon: "smartphone", keywords: tr("telefon tablet adres instalacja autostart"), run: () => openSettings("devices") },
    { label: tr("PIN i bezpieczeństwo"), icon: "shield", keywords: tr("hasło zabezpieczenie"), run: () => openSettings("security") },
    { label: tr("Kopia zapasowa"), icon: "archive", keywords: tr("eksport import plik"), run: () => openSettings("backup") },
    { label: tr("Pełny ekran"), icon: "maximize", kbd: "F", run: toggleFullscreen, hidden: !document.fullscreenEnabled },
    { label: tr("Skróty klawiszowe"), icon: "keyboard", kbd: "?", run: () => openSettings("info") },
    { label: tr("Samouczek"), icon: "compass", keywords: tr("pomoc przewodnik instrukcja jak działa wprowadzenie tutorial"), run: () => openTour() },
    { label: tr("Wesprzyj Deckly na GitHubie"), icon: "heart", keywords: tr("wsparcie wpłata darowizna sponsor donate kawa"), run: openSponsor, get hidden() { return !projectLinks().sponsor; } },
  ]);
}

async function loadConfig() {
  for (;;) {
    try {
      const res = await api("/config");
      state.role = res.role || "admin";
      document.documentElement.dataset.role = state.role;
      state.configRev = res.rev;
      return res.config;
    } catch (err) {
      if (err.setup) {
        hideLoader();
        await waitForPin();
        continue;
      }
      if (err.pin) {
        hideLoader();
        await askPin({ message: state.pin ? tr("Zapisany PIN jest nieaktualny") : "" });
        continue;
      }
      throw err;
    }
  }
}

async function boot() {
  try {
    loaderText(tr("Łączenie z komputerem…"));
    state.info = await api("/info");
    if (state.info.locked) {
      hideLoader();
      await waitForPin();
    }
    if (state.info.pinRequired && !state.pin) {
      hideLoader();
      await askPin();
    }
    state.config = await loadConfig();
  } catch (err) {
    loaderText(err.status === 0 ? tr("Nie mogę połączyć się z komputerem. Czy Deckly jest na nim włączony?") : err.message, true);
    return;
  }
  try {
    openPanel();
  } catch (err) {
    console.error(err);
    loaderText(tr("Panel nie otworzył się poprawnie. Spróbuj ponownie, a jeśli to nie pomoże, uruchom Deckly jeszcze raz."), true);
  }
}

function openPanel() {
  buildShell();
  wireLive();
  mountPresets();
  mountTasks();
  mountAutoPage();
  ui.net.start();
  registerCommands();
  mountDeck({ grid: ui.grid, tabHosts: [ui.tabsSide, ui.tabsDock], pageTitle: ui.pageTitle, pageCount: ui.pageCount });
  tickClock();
  connectWS();
  hideLoader();
  syncWakeLock();

  document.addEventListener("keydown", onGlobalKey);
  initTooltips();
  initHoverFx();
  initIconFx();
  initAppWindow();
  initCalm();
  initAmbient();
  mountTimers();
  mountFocus();
  watchIdlePlayer();
  watchRest();
  on("editing", (v) => {
    ui.editBtn.classList.toggle("is-active", v);
    ui.editBtn.setAttribute("aria-pressed", String(v));
  });

  const onScroll = () => document.documentElement.classList.toggle("scrolled", window.scrollY > 4);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  window.addEventListener("pagehide", () => flushPendingSave());

  const shortcut = new URLSearchParams(location.search).get("open");
  if (shortcut) {
    history.replaceState(null, "", location.pathname);
    if (shortcutRun(shortcut)) setTimeout(() => openShortcut(shortcut), 300);
  } else if (!isGuest()) {
    setTimeout(() => {
      if (!state.config.settings.onboarded) openOnboarding();
      else if (!state.prefs.tourDone) setTimeout(() => maybeTour(), 500);
    }, 450);
  }
  warmUp(isGuest() ? ["settings"] : ["settings", "editor"]);
  if (!pages().length) toast(tr("Konfiguracja jest pusta"), { type: "err" });
  try {
    if (sessionStorage.getItem("deckly-updated")) {
      sessionStorage.removeItem("deckly-updated");
      const version = takeUpdated();
      setTimeout(() => toast(version ? tr`Masz już Deckly ${version}` : tr("Panel jest w nowej wersji"), { type: "ok", icon: "refresh-cw", duration: 2400 }), 500);
    }
  } catch {
  }

  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (e.data?.type !== "deckly-open") return;
      const what = new URLSearchParams(String(e.data.url || "").split("?")[1] || "").get("open");
      if (what) openShortcut(what);
    });
    initPushBadge();
  }
}

function shortcutRun(what) {
  const shortcuts = isGuest() ? { player: () => openPlayer() } : {
    player: () => openPlayer(),
    monitor: () => openSysMonitor(),
    ...(can("fans") ? { fans: () => openSysMonitor("fans") } : {}),
    apps: () => openAppPicker(),
    mixer: () => openMixer(),
    touchpad: () => openTouchpad(),
    connect: () => openConnect(),
    claude: () => openAgent("claude"),
    codex: () => openAgent("codex"),
    github: () => openGithub(),
    sites: () => openSites(),
    calendar: () => openCalendar(),
    worktime: () => openWorktime(),
    focus: () => openFocus(),
    push: () => openSettings("push"),
    widget: () => openSettings("widget"),
  };
  return Object.hasOwn(shortcuts, what) ? shortcuts[what] : null;
}

function openShortcut(what) {
  shortcutRun(what)?.();
}

boot();
