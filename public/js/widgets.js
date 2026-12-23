import { h, icon, throttle, formatDuration, formatUptime, formatDateLong, capFirst, pad2, haptic, animate, EASE, setText, syncChildren, swapIcon, safely } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { playIcon } from "./ui/icon-fx.js";
import { state, on } from "./state.js";
import { createSlider } from "./ui/controls.js";
import { seekBar } from "./ui/seek.js";
import { swapArt } from "./ui/art-fade.js";
import { createSpark, createRing, createBar, loadColor, fmtGB, fmtRate, fmtBytes, fmtNum } from "./charts.js";
import { mediaView, mediaPosition, mediaCmd, setVolume, toggleMute, chooseSource, canChooseSource, repeatIcon, repeatLabel, currentArt } from "./media.js";
import { appIconEl } from "./app-icons.js";
import { subscribeSys, openSysMonitor } from "./sysmon.js";
import { openPlayer } from "./player.js";
import { onTick, sizeModes, expandBtn } from "./widget-kit.js";
import { morphOpen } from "./morph.js";
import { mixerWidget } from "./mixer.js";
import { timerWidget } from "./timers.js";
import { devServersWidget } from "./devservers.js";
import { projectsWidget } from "./projects.js";
import { loadWindow } from "./lazy.js";
import { agentWidget } from "./agents.js";
import { tr } from "./i18n.js";

function clockWidget() {
  const hh = h("span");
  const mm = h("span");
  const sec = h("span", { class: "clock-sec" });
  const date = h("div", { class: "clock-date" });
  const el = h("div", { class: "widget w-clock" }, h("div", { class: "clock-time" }, hh, h("span", { class: "colon", "aria-hidden": "true" }, ":"), mm, sec), date);
  const paint = () => {
    const d = new Date();
    rollText(hh, pad2(d.getHours()));
    rollText(mm, pad2(d.getMinutes()));
    rollText(sec, pad2(d.getSeconds()));
    setText(date, capFirst(formatDateLong(d)));
  };
  paint();
  const off = onTick(paint);
  return { el, destroy: off };
}

function statRow(label, base, { bar = false } = {}) {
  const chart = bar ? createBar({ base, className: "st-bar" }) : createSpark({ className: "st-spark" });
  const val = h("span", { class: "st-val", text: "-" });
  const row = h("div", { class: "st-row" }, h("span", { class: "st-label", text: label }), chart.el, val);
  row.style.setProperty("--sc", base);
  let color = base;
  return {
    row,
    update(series, v, text) {
      if (bar) chart.set(v);
      else chart.update(series);
      rollText(val, text ?? (Number.isFinite(v) ? `${Math.round(v)}%` : "-"));
      const c = loadColor(v, base);
      if (c !== color) row.style.setProperty("--sc", (color = c));
    },
  };
}

function statsWidget() {
  const rCpu = createRing({ label: "CPU", base: "var(--cyan)" });
  const rRam = createRing({ label: "RAM", base: "var(--violet)" });
  const rGpu = createRing({ label: "GPU", base: "var(--pink)" });
  const rings = h("div", { class: "st-rings" }, rCpu.el, rRam.el, rGpu.el);

  const cpu = statRow("CPU", "var(--cyan)");
  const ram = statRow("RAM", "var(--violet)");
  const gpu = statRow("GPU", "var(--pink)");
  const vram = statRow("VRAM", "var(--pink)", { bar: true });
  const rows = h("div", { class: "st-rows" }, cpu.row, ram.row, gpu.row, vram.row);

  const xNet = h("span");
  const xDisk = h("span");
  const xTemp = h("span");
  const extra = h("div", { class: "st-extra" },
    h("div", { "data-tip": tr("Sieć: pobieranie / wysyłanie") }, icon("network"), xNet),
    h("div", { "data-tip": tr("Dyski: odczyt / zapis") }, icon("hard-drive"), xDisk),
    h("div", { "data-tip": tr("Temperatura karty graficznej") }, icon("thermometer"), xTemp));
  const procs = h("div", { class: "st-procs", "aria-label": tr("Najbardziej obciążające procesy") });
  const procsHead = h("div", { class: "st-procs-head" }, h("span", { text: tr("Procesy") }), h("span", { text: "CPU" }), h("span", { text: "RAM" }));
  const footRam = h("span", { text: tr("Czekam na dane…") });
  const footUp = h("span");
  const foot = h("div", { class: "st-foot" }, footRam, footUp);
  const head = h("div", { class: "st-head" }, h("span", { class: "w-title" }, icon("activity"), tr("Komputer")), expandBtn(tr("Monitor komputera"), () => openSysMonitor("live")));
  const el = h("div", { class: "widget w-stats" }, head, rings, h("div", { class: "st-body" }, h("div", { class: "st-main" }, rows, extra, foot), procs));

  let offSys = null;
  const procRows = new Map();

  function paint() {
    const s = state.live.stats;
    const g = s?.gpu;
    el.classList.toggle("has-gpu", Boolean(g));
    rCpu.set(s?.cpu);
    rRam.set(s?.ram);
    rGpu.set(g?.util);
    cpu.update(state.live.series.cpu, s?.cpu);
    ram.update(state.live.series.ram, s?.ram, s ? `${Math.round(s.ram)}%` : "-");
    if (g) {
      gpu.update(state.live.series.gpu, g.util);
      const vp = g.memTotal ? (100 * g.memUsed) / g.memTotal : NaN;
      vram.update(null, vp, Number.isFinite(g.memUsed) ? `${fmtNum(g.memUsed, 1)}/${fmtNum(g.memTotal, 0)} GB` : "-");
      xTemp.textContent = Number.isFinite(g.temp) ? `${fmtNum(g.temp)}°C` : "-";
    }
    setText(footRam, s ? tr`RAM ${fmtGB(s.ramUsed)} z ${fmtGB(s.ramTotal)}` : tr("Czekam na dane…"));
    setText(footUp, s ? tr`Działa ${formatUptime(s.uptime)}` : "");
  }

  function paintSys(d) {
    setText(xNet, `${fmtRate(d.net?.rx)} / ${fmtRate(d.net?.tx)}`);
    setText(xDisk, `${fmtRate(d.disk?.read)} / ${fmtRate(d.disk?.write)}`);
    const top = [...(d.procs || [])].sort((a, b) => b.cpu - a.cpu || b.mem - a.mem).slice(0, 12);
    syncChildren(procs, [
      procsHead,
      ...top.map((p) => {
        let r = procRows.get(p.name);
        if (!r) {
          const c = h("span", { class: "st-pnum" });
          const m = h("span", { class: "st-pnum" });
          const ico = p.icon ? appIconEl({ proc: p.name }, { size: 32, fallback: "app-window", className: "st-pico" }) : h("span", { class: "app-ico st-pico is-missing" }, icon("app-window"));
          r = { el: h("div", { class: "st-proc" }, ico, h("span", { class: "st-pname", text: p.desc || p.name }), c, m), c, m };
          procRows.set(p.name, r);
        }
        setText(r.c, `${fmtNum(p.cpu, 1)}%`);
        setText(r.m, fmtBytes(p.mem));
        return r.el;
      }),
    ]);
  }

  const stopModes = sizeModes(
    el,
    (w, hgt) => (w < 230 ? "rings" : hgt < 190 ? "rows" : w >= 340 && hgt >= 300 ? "lg" : "md"),
    (mode) => {
      const want = mode === "lg";
      if (want && !offSys) offSys = subscribeSys(paintSys);
      else if (!want && offSys) {
        offSys();
        offSys = null;
      }
    }
  );

  paint();
  const off = on("live:stats", paint);
  return { el, destroy: () => { off(); stopModes(); offSys?.(); } };
}

function volumeWidget() {
  const valNum = h("span", { text: "-" });
  const val = h("span", { class: "vol-val" }, valNum, h("small", { text: "%" }));
  const mute = h("button", { class: "vol-mute", type: "button", "aria-label": tr("Wycisz / przywróć dźwięk"), "data-tip": tr("Wycisz / przywróć") }, icon("volume-2"));
  const send = throttle((level) => setVolume(level, { quiet: true }), 120);
  let pending = null;
  let pendingT = 0;
  const slider = createSlider({
    min: 0,
    max: 100,
    step: 1,
    value: state.live.volume?.level ?? 50,
    label: tr("Głośność systemu"),
    format: (v) => `${v}%`,
    onInput: (v) => {
      rollText(valNum, String(v));
      pending = v;
      clearTimeout(pendingT);
      pendingT = setTimeout(() => (pending = null), 2500);
      send(v);
    },
    onChange: (v) => {
      haptic(6);
      setVolume(v);
    },
  });
  const el = h("div", { class: "widget w-vol" }, h("div", { class: "vol-head" }, mute, h("span", { class: "w-title" }, tr("Głośność")), val), slider.el);

  mute.addEventListener("click", () => {
    haptic(10);
    animate(mute, [{ transform: "scale(0.85)" }, { transform: "scale(1)" }], { duration: 260, easing: EASE.spring });
    toggleMute();
    playIcon(mute);
  });

  function paint() {
    const v = state.live.volume;
    if (!v) {
      rollText(valNum, "-");
      return;
    }
    const level = pending ?? v.level;
    if (!slider.dragging && pending === null) slider.set(level);
    if (!slider.dragging) rollText(valNum, String(level));
    el.classList.toggle("is-muted", Boolean(v.muted));
    mute.classList.toggle("is-muted", Boolean(v.muted));
    swapIcon(mute, v.muted ? "volume-x" : level < 35 ? "volume-1" : "volume-2");
    mute.setAttribute("aria-pressed", String(Boolean(v.muted)));
  }
  const stopModes = sizeModes(el, (w, hgt) => (hgt > w * 1.25 ? "tall" : w < 200 && hgt < 200 ? "small" : "wide"), (mode) => {
    slider.el.classList.toggle("is-vertical", mode === "tall");
    slider.el.setAttribute("aria-orientation", mode === "tall" ? "vertical" : "horizontal");
  });
  paint();
  const off = on("live:volume", paint);
  return { el, destroy: () => { off(); stopModes(); clearTimeout(pendingT); } };
}

function nowPlayingWidget() {
  const bg = h("div", { class: "np-bg", "aria-hidden": "true" });
  const art = h("button", { class: "np-art", type: "button", "aria-label": tr("Otwórz odtwarzacz na pełnym ekranie"), "data-tip": tr("Pełny ekran") }, icon("music"));
  const srcIco = h("span", { class: "np-src-ico" });
  const srcName = h("span", { class: "np-src-name" });
  const srcChev = icon("chevrons-up-down");
  const app = h("button", { class: "np-app", type: "button", "aria-description": tr("Wybierz aplikację"), "data-tip": tr("Wybierz aplikację") }, srcIco, srcName, srcChev);
  const title = h("div", { class: "np-title" });
  const artist = h("div", { class: "np-artist" });
  const pos = h("span", { text: "0:00" });
  const dur = h("span", { text: "0:00" });
  const seek = seekBar({ className: "np-seek", onSeek: (p) => mediaCmd("seek", { position: p }), current: () => mediaPosition() });
  seek.onDrag = (p) => (pos.textContent = formatDuration(p));
  const btn = (cls, iconName, label, tip) => h("button", { class: `np-btn ${cls}`, type: "button", "aria-label": label, "data-tip": tip || label }, icon(iconName));
  const playBtn = btn("np-play", "play", tr("Odtwórz / pauza"));
  const prevBtn = btn("np-prev", "skip-back", tr("Poprzedni utwór"));
  const nextBtn = btn("np-next", "skip-forward", tr("Następny utwór"));
  const shuffleBtn = btn("np-opt np-shuffle", "shuffle", tr("Losowo"));
  const repeatBtn = btn("np-opt np-repeat", "repeat", tr("Powtarzanie"));
  const meta = h("div", { class: "np-meta" }, app, title, artist);
  const top = h("div", { class: "np-top" }, art, meta);
  const emptyText = h("span", { text: tr("Włącz muzykę na komputerze") });
  const empty = h("div", { class: "np-empty" }, icon("disc-3"), h("b", { text: tr("Nic nie gra") }), emptyText);
  const progress = h("div", { class: "np-progress" }, pos, seek.el, dur);
  const controls = h("div", { class: "np-controls" }, shuffleBtn, prevBtn, playBtn, nextBtn, repeatBtn);
  const inner = h("div", { class: "np-inner" }, top, empty, progress, controls);
  const el = h("div", { class: "widget w-np" }, bg, h("div", { class: "np-shade" }), inner, expandBtn(tr("Odtwarzacz na pełnym ekranie"), () => openFromArt()));

  const ctl = (b, key) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      haptic(10);
      animate(b, [{ transform: "scale(0.86)" }, { transform: "scale(1)" }], { duration: 280, easing: EASE.spring });
      mediaCmd(key);
    });
  ctl(playBtn, "playpause");
  ctl(prevBtn, "prev");
  ctl(nextBtn, "next");
  ctl(shuffleBtn, "shuffle");
  ctl(repeatBtn, "repeat");
  const openFromArt = () => morphOpen(art, "np-art", ({ instant }) => openPlayer({ instant }), (ctrl) => ctrl.el.querySelector(".pl-art"));
  art.addEventListener("click", (e) => {
    e.stopPropagation();
    openFromArt();
  });
  app.addEventListener("click", (e) => {
    e.stopPropagation();
    if (canChooseSource()) chooseSource(app);
    else openPlayer();
  });

  let artKey = "";

  function paintProgress() {
    const v = mediaView();
    if (!v?.active || !v.duration) {
      progress.hidden = true;
      return;
    }
    progress.hidden = false;
    const p = mediaPosition(v);
    if (!seek.dragging) pos.textContent = formatDuration(p);
    dur.textContent = formatDuration(v.duration);
    seek.update(p, v.duration, v.canSeek);
  }

  function paintArt() {
    const a = currentArt();
    const key = a ? `${a.key}|${a.logo ? 1 : 0}` : "";
    if (key === artKey) return;
    artKey = key;
    swapArt(art, a);
    if (a?.logo) {
      bg.classList.remove("on");
      bg.style.backgroundImage = "";
    } else if (a) {
      bg.style.backgroundImage = `url("${a.data}")`;
      bg.classList.add("on");
    } else {
      bg.classList.remove("on");
      bg.style.backgroundImage = "";
    }
  }

  function paint() {
    const v = mediaView();
    const active = Boolean(v?.active);
    el.classList.toggle("is-empty", !active);
    el.classList.toggle("is-playing", Boolean(v?.playing));
    top.hidden = !active;
    empty.hidden = active;
    if (v && !v.available) emptyText.textContent = tr("Ten komputer nie podaje, co teraz gra");
    swapIcon(playBtn, v?.playing ? "pause" : "play");
    playBtn.setAttribute("aria-label", v?.playing ? tr("Pauza") : tr("Odtwórz"));
    playBtn.dataset.tip = v?.playing ? tr("Pauza") : tr("Odtwórz");
    if (active) {
      const changed = title.textContent !== (v.title || tr("Bez tytułu"));
      srcName.textContent = v.name;
      if (srcIco.dataset.app !== (v.app || "")) {
        srcIco.dataset.app = v.app || "";
        srcIco.replaceChildren(v.app ? appIconEl({ app: v.app }, { size: 32, fallback: v.playing ? "audio-lines" : "pause" }) : icon("audio-lines"));
      }
      srcChev.style.display = canChooseSource() ? "" : "none";
      title.textContent = v.title || tr("Bez tytułu");
      artist.textContent = [v.artist, v.album && v.album !== v.title ? v.album : ""].filter(Boolean).join(" · ") || " ";
      if (changed) animate(meta, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: EASE.out });
    }
    shuffleBtn.disabled = !v?.canShuffle;
    shuffleBtn.classList.toggle("is-on", Boolean(v?.shuffle));
    shuffleBtn.setAttribute("aria-pressed", String(Boolean(v?.shuffle)));
    repeatBtn.disabled = !v?.canRepeat;
    repeatBtn.classList.toggle("is-on", Boolean(v?.repeat && v.repeat !== "none"));
    swapIcon(repeatBtn, repeatIcon(v?.repeat));
    repeatBtn.dataset.tip = repeatLabel(v?.repeat);
    paintArt();
    paintProgress();
  }

  const stopModes = sizeModes(el, (w, hgt) => {
    if (w < 200 && hgt < 200) return "mini";
    if (hgt < 190) return "bar";
    if (hgt > w * 1.3) return "tall";
    if (w >= 400 && hgt >= 330) return "big";
    return "card";
  });

  paint();
  const offs = [on("live:media", paint), on("live:art", paintArt), onTick(paintProgress), stopModes];
  return { el, destroy: () => offs.forEach((f) => f()) };
}

const FACTORIES = { clock: clockWidget, stats: statsWidget, volume: volumeWidget, nowplaying: nowPlayingWidget, mixer: mixerWidget, timer: timerWidget, devservers: devServersWidget, projects: projectsWidget, claude: () => agentWidget("claude"), codex: () => agentWidget("codex"), github: () => laterWidget("github", "githubWidget"), focus: () => laterWidget("focus", "focusWidget"), sites: () => laterWidget("sites", "sitesWidget"), calendar: () => laterWidget("calendar", "calendarWidget"), worktime: () => laterWidget("worktime", "worktimeWidget") };

function laterWidget(part, name) {
  const el = h("div", { class: "widget", "data-loading": "" });
  let widget = null;
  let gone = false;
  loadWindow(part, name).then((make) => {
    if (gone) return;
    widget = (make && safely(make, null)) || unavailable(tr("Ten widżet nie działa"));
    widget.el.inert = el.inert;
    el.replaceWith(widget.el);
  });
  return {
    el,
    destroy() {
      gone = true;
      widget?.destroy();
    },
  };
}

const unavailable = (text) => ({ el: h("div", { class: "widget" }, h("span", { class: "w-unavailable", text })), destroy() {} });

export function createWidget(type) {
  const f = FACTORIES[type];
  if (!f) return unavailable(tr("Nieznany widżet"));
  return safely(f, null) || unavailable(tr("Ten widżet nie działa"));
}
