import { h, icon, haptic, throttle, setText, syncChildren, pad2, timeUntil, animate, EASE } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on, isGuest, findButton } from "./state.js";
import { createSlider } from "./ui/controls.js";
import { setVolume, toggleMute } from "./media.js";
import { setMic } from "./audio.js";
import { onTick } from "./widget-kit.js";
import { timerList, remaining, clockText, openTimers, extendTimer, cancelTimer } from "./timers.js";
import { focusSession, extendFocus } from "./focus-mode.js";
import { openFocus, askEndFocus } from "./lazy.js";
import { nextRun, openSchedules } from "./schedules.js";
import { relativeDay } from "./ui/datepicker.js";
import { activePresets, presetRestoreDialog } from "./presets.js";
import { buttonIconName } from "./glyphs.js";
import { tr } from "./i18n.js";

function nextSchedule() {
  let best = null;
  for (const s of state.config?.schedules || []) {
    if (s.enabled === false) continue;
    const at = nextRun(s.when);
    if (at && (!best || at < best.at)) best = { s, at };
  }
  return best;
}

function scheduleName(s) {
  if (s.name) return s.name;
  const first = findButton(s.buttons?.[0])?.button;
  return first?.label || tr("Zadanie");
}

function whenShort(at) {
  const secs = Math.ceil((at.getTime() - Date.now()) / 1000);
  if (secs < 60) return tr`za ${Math.max(1, secs)} s`;
  if (secs < 3600 * 3) return timeUntil(at.getTime());
  return `${relativeDay(at)} ${pad2(at.getHours())}:${pad2(at.getMinutes())}`;
}

export function createQuickPanel() {
  const guest = isGuest();

  const val = h("b", { class: "qk-val", text: "-" });
  const mute = h("button", { class: "qk-ico fx", type: "button", "aria-label": tr("Wycisz / przywróć dźwięk"), "data-tip": tr("Wycisz / przywróć") }, icon("volume-2"));
  const send = throttle((level) => setVolume(level, { quiet: true }), 120);
  let pending = null;
  let pendingT = 0;
  const slider = createSlider({
    min: 0,
    max: 100,
    value: state.live.volume?.level ?? 50,
    label: tr("Głośność komputera"),
    format: (v) => `${v}%`,
    className: "qk-slider",
    onInput: (v) => {
      rollText(val, `${v}%`);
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
  mute.addEventListener("click", () => {
    haptic(10);
    animate(mute, [{ transform: "scale(0.85)" }, { transform: "scale(1)" }], { duration: 260, easing: EASE.spring });
    toggleMute();
  });
  const mic = guest ? null : h("button", { class: "qk-ico qk-mic fx", type: "button", "aria-label": tr("Mikrofon"), "data-tip": tr("Wycisz / włącz mikrofon") }, icon("mic"));
  mic?.addEventListener("click", () => {
    haptic(10);
    animate(mic, [{ transform: "scale(0.85)" }, { transform: "scale(1)" }], { duration: 260, easing: EASE.spring });
    setMic("toggle");
  });
  const volRow = h("div", { class: "qk-vol" }, mute, slider.el, val, mic);

  function paintVolume() {
    const v = state.live.volume;
    if (!v) return;
    const level = pending ?? v.level;
    if (!slider.dragging && pending === null) slider.set(level);
    if (!slider.dragging) rollText(val, `${level}%`);
    mute.classList.toggle("is-off", Boolean(v.muted));
    const name = v.muted ? "volume-x" : level < 35 ? "volume-1" : "volume-2";
    if (mute.dataset.icon !== name) {
      mute.dataset.icon = name;
      mute.replaceChildren(icon(name));
    }
    mute.setAttribute("aria-pressed", String(Boolean(v.muted)));
  }
  function paintMic() {
    if (!mic) return;
    const m = state.live.mic;
    mic.hidden = m === -1 || m === null || m === undefined;
    mic.classList.toggle("is-off", m === 1);
    const name = m === 1 ? "mic-off" : "mic";
    if (mic.dataset.icon !== name) {
      mic.dataset.icon = name;
      mic.replaceChildren(icon(name));
    }
    mic.setAttribute("aria-pressed", String(m === 1));
    mic.setAttribute("aria-label", m === 1 ? tr("Mikrofon wyciszony. Włącz") : tr("Mikrofon włączony. Wycisz"));
  }

  const rows = h("div", { class: "qk-rows" });
  const presetRows = new Map();
  const timerRows = new Map();
  const sched = { t: h("span", { class: "qk-meta" }), n: h("span", { class: "qk-name" }) };
  const schedRow = guest ? null : h("button", { class: "qk-row fx", type: "button", "data-tip": tr("Automatyzacje"), onClick: () => openSchedules() }, h("span", { class: "qk-ri" }, icon("calendar-clock")), sched.n, sched.t);

  function presetRow(p) {
    let r = presetRows.get(p.buttonId);
    const b = findButton(p.buttonId)?.button;
    if (!r) {
      const name = h("span", { class: "qk-name" });
      const back = h("span", { class: "qk-act" }, icon("undo-2"), tr("Wróć"));
      const el = h("button", { class: "qk-row is-preset fx", type: "button", "data-tip": tr("Preset działa. Kliknij, aby zobaczyć, co wróci") }, h("span", { class: "qk-ri" }, icon(b ? buttonIconName(b) : "workflow")), name, back);
      el.addEventListener("click", () => {
        const btn = findButton(p.buttonId)?.button;
        if (btn) presetRestoreDialog(btn);
      });
      r = { el, name };
      presetRows.set(p.buttonId, r);
    }
    setText(r.name, b?.label || p.label || "Preset");
    if (b?.color) r.el.style.setProperty("--accent", `var(--${b.color})`);
    return r.el;
  }

  function timerRow(t) {
    let r = timerRows.get(t.id);
    if (!r) {
      const time = h("span", { class: "qk-meta qk-clock" });
      const bar = h("span", { class: "qk-tbar", "aria-hidden": "true" });
      const main = h("button", { class: "qk-tmain", type: "button", "aria-label": t.focus ? tr("Otwórz skupienie") : tr("Otwórz minutniki"), onClick: () => (t.focus ? openFocus() : openTimers()) }, h("span", { class: "qk-ri" }, icon(t.focus ? "focus" : "timer")), h("span", { class: "qk-name", text: t.label || tr`Minutnik ${t.minutes} min` }), time);
      const add = h("button", { class: "qk-tbtn fx", type: "button", "aria-label": tr("Dodaj 5 minut"), "data-tip": tr("Jeszcze 5 minut") }, icon("plus"), h("span", { text: "5" }));
      const stop = h("button", { class: "qk-tbtn is-stop fx", type: "button", "aria-label": t.focus ? tr("Zakończ skupienie") : tr("Zatrzymaj minutnik"), "data-tip": tr("Zatrzymaj") }, icon("x"));
      add.addEventListener("click", () => {
        haptic(8);
        animate(add, [{ transform: "scale(0.86)" }, { transform: "scale(1)" }], { duration: 260, easing: EASE.spring });
        if (t.focus) extendFocus(300);
        else extendTimer(t.id, 300);
      });
      stop.addEventListener("click", () => (t.focus ? askEndFocus() : cancelTimer(t.id)));
      const el = h("div", { class: "qk-row is-timer fx", role: "group", "aria-label": t.focus ? tr("Skupienie") : tr("Minutnik") }, main, h("span", { class: "qk-tacts" }, add, stop), bar);
      r = { el, time, bar };
      timerRows.set(t.id, r);
    }
    const left = remaining(t);
    rollText(r.time, clockText(left));
    const p = t.total ? Math.max(0, Math.min(1, left / t.total)) : 0;
    const k = Math.round(p * 1000) / 1000;
    if (r.p !== k) {
      r.p = k;
      r.bar.style.transform = `scaleX(${k})`;
    }
    r.el.classList.toggle("is-ending", left <= 10);
    return r.el;
  }

  let painted = false;
  function paintRows() {
    const known = new Set([...presetRows.values(), ...timerRows.values()].map((r) => r.el));
    const presets = guest ? [] : activePresets().slice(0, 3);
    const s = guest ? null : focusSession();
    const timers = [...(s ? [{ focus: true, id: "focus", label: tr("Skupienie"), ends: s.ends, total: (s.ends - s.started) / 1000 }] : []), ...timerList()].slice(0, 3);
    for (const id of [...presetRows.keys()]) if (!presets.some((p) => p.buttonId === id)) presetRows.delete(id);
    for (const id of [...timerRows.keys()]) if (!timers.some((t) => t.id === id)) timerRows.delete(id);
    const next = guest ? null : nextSchedule();
    if (schedRow) {
      schedRow.hidden = !next;
      if (next) {
        setText(sched.n, scheduleName(next.s));
        setText(sched.t, whenShort(next.at));
      }
    }
    syncChildren(rows, [...presets.map(presetRow), ...timers.map(timerRow), schedRow].filter((x) => x && !x.hidden));
    rows.hidden = !rows.childElementCount;
    if (painted) {
      for (const { el } of [...presetRows.values(), ...timerRows.values()]) {
        if (!known.has(el)) animate(el, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 180 });
      }
    }
    painted = true;
  }

  const el = h("section", { class: "side-quick", "aria-label": tr("Na skróty") }, h("span", { class: "side-label" }, icon("zap"), tr("Na skróty")), h("div", { class: "qk-card" }, volRow, rows));

  paintVolume();
  paintMic();
  paintRows();
  on("live:volume", paintVolume);
  on("live:mic", paintMic);
  on("live:presets", paintRows);
  on("live:timers", paintRows);
  on("live:focus-mode", paintRows);
  on("config", paintRows);
  const wide = matchMedia("(min-width: 1000px)");
  onTick(() => wide.matches && document.visibilityState === "visible" && paintRows());
  return { el };
}
