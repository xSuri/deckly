import { h, icon, pad2, capFirst, formatDateLong, setText, animate, EASE, reduceMotion, keepScreenOn } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on, findButton } from "./state.js";
import { openDialog, dialogOpen } from "./ui/dialog.js";
import { nextRun } from "./schedules.js";
import { describeAction } from "./action-types.js";
import { mediaView } from "./media.js";
import { timerList, remaining, clockText, timerEnd } from "./timers.js";
import { focusSession, heldText } from "./focus-mode.js";
import { playerOpen } from "./player.js";
import { pinOpen } from "./pin.js";
import { restWork } from "./rest-work.js";
import { nextMeeting, whenText } from "./calendar-next.js";
import { tr } from "./i18n.js";

let open = null;

function nextSchedule() {
  let best = null;
  for (const s of state.config?.schedules || []) {
    if (s.enabled === false) continue;
    const at = nextRun(s.when);
    if (!at || (best && at >= best.at)) continue;
    const b = findButton(s.buttons?.[0])?.button;
    best = { at, label: s.name || (b ? b.label || describeAction(b.action) : tr("Automatyzacja")) };
  }
  return best;
}

export function openRest() {
  if (open) return open;
  const hh = h("span");
  const mm = h("span");
  const time = h("div", { class: "rest-time" }, hh, h("span", { class: "rest-colon", "aria-hidden": "true" }, ":"), mm);
  const date = h("div", { class: "rest-date" });
  const sched = h("div", { class: "rest-line", hidden: true });
  const meeting = h("div", { class: "rest-line rest-meeting", hidden: true });
  const timers = h("div", { class: "rest-line rest-timers", hidden: true });
  const focus = h("div", { class: "rest-line rest-focus", hidden: true });
  const done = h("div", { class: "rest-line rest-done", role: "status", hidden: true }, icon("alarm-clock"), h("span"));
  const music = h("div", { class: "rest-line rest-music", hidden: true });
  const stats = h("div", { class: "rest-line rest-stats", hidden: true });
  const info = h("div", { class: "rest-info" }, done, meeting, focus, sched, timers, music, stats);
  const work = restWork(() => [time, date, info]);
  const stage = h("div", { class: "rest-stage" }, time, date, work.el, info);
  const bg = h("div", { class: "rest-bg", "aria-hidden": "true" });
  const root = h("div", { class: "rest", role: "button", tabindex: "0", "aria-label": tr("Ekran spoczynku. Dotknij, aby wrócić do panelu") }, bg, stage, h("p", { class: "rest-hint", text: tr("Dotknij, aby wrócić") }));

  const line = (el, iconName, text) => {
    if (!text) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    if (el.dataset.i !== iconName) {
      el.dataset.i = iconName;
      el.replaceChildren(icon(iconName), h("span"));
    }
    setText(el.lastChild, text);
  };

  function paint() {
    const d = new Date();
    rollText(hh, pad2(d.getHours()));
    rollText(mm, pad2(d.getMinutes()));
    setText(date, capFirst(formatDateLong(d)));
    const n = nextSchedule();
    line(sched, "calendar-clock", n && n.at - d < 864e5 ? tr`${n.label} o ${pad2(n.at.getHours())}:${pad2(n.at.getMinutes())}` : "");
    const talk = nextMeeting();
    line(meeting, "calendar-days", talk && talk.start - d < 864e5 ? `${talk.title}  ·  ${whenText(talk)}` : "");
    const quiet = focusSession();
    line(focus, "focus", quiet ? [`${tr("Skupienie")} ${clockText(remaining(quiet))}`, quiet.held && tr`czeka: ${heldText(quiet.held)}`].filter(Boolean).join("  ·  ") : "");
    const ts = timerList();
    line(timers, "timer", ts.length ? ts.slice(0, 2).map((t) => `${t.label || tr("Minutnik")} ${clockText(remaining(t))}`).join("  ·  ") : "");
    const v = mediaView();
    line(music, v?.playing ? "audio-lines" : "pause", v?.active && v.title ? [v.title, v.artist].filter(Boolean).join(" · ") : "");
    const s = state.live.stats;
    line(stats, "activity", s ? `CPU ${Math.round(s.cpu)}%  ·  RAM ${Math.round(s.ram)}%${s.gpu ? `  ·  GPU ${Math.round(s.gpu.util)}%` : ""}` : "");
    work.paint();
  }

  let doneT = 0;
  const offDone = on("timer-done", (t) => {
    clearTimeout(doneT);
    setText(done.lastChild, tr`${t.label || tr("Minutnik")}: czas minął`);
    done.hidden = false;
    animate(done, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: EASE.out });
    timerEnd(stage, { size: Math.min(innerWidth, innerHeight) * 0.62 });
    doneT = setTimeout(() => (done.hidden = true), 60000);
  });

  let driftT = 0;
  const drift = () => {
    if (!reduceMotion()) {
      const x = (Math.random() * 2 - 1) * 4;
      const y = (Math.random() * 2 - 1) * 5;
      stage.style.transform = `translate(${x.toFixed(2)}vw, ${y.toFixed(2)}vh)`;
    }
    driftT = setTimeout(drift, 60000);
  };

  let freeScreen = () => {};

  const tick = setInterval(paint, 1000);
  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    const a = animate(ctrl.panel, [{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: "ease-in", fill: "forwards" });
    Promise.resolve(a.finished).catch(() => {}).then(() => ctrl.close());
  };
  root.addEventListener("click", (e) => {
    e.preventDefault();
    close();
  });
  const onKey = (e) => {
    e.preventDefault();
    e.stopPropagation();
    close();
  };

  const ctrl = openDialog({
    ariaLabel: tr("Ekran spoczynku"),
    variant: "center",
    flush: true,
    instant: true,
    hideClose: true,
    className: "rest-dlg",
    body: root,
    onClose: () => {
      clearInterval(tick);
      clearTimeout(driftT);
      clearTimeout(doneT);
      offDone();
      work.destroy();
      freeScreen();
      open = null;
    },
  });
  ctrl.el.addEventListener("keydown", onKey);
  animate(ctrl.panel, [{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: EASE.out });
  animate(stage, [{ opacity: 0, transform: "scale(0.97)" }, { opacity: 1, transform: "none" }], { duration: 900, easing: EASE.out });
  open = ctrl;
  paint();
  driftT = setTimeout(drift, 60000);
  freeScreen = keepScreenOn();
  requestAnimationFrame(() => root.focus({ preventScroll: true }));
  return ctrl;
}

export function watchRest() {
  let lastInput = Date.now();
  const touch = () => (lastInput = Date.now());
  for (const ev of ["pointerdown", "keydown", "wheel"]) window.addEventListener(ev, touch, { passive: true, capture: true });
  setInterval(() => {
    const secs = Number(state.prefs.restIdle) || 0;
    if (!secs || open || dialogOpen() || pinOpen() || playerOpen() || state.editing || document.visibilityState !== "visible") return;
    if (mediaView()?.playing && Number(state.prefs.playerIdle) > 0) return;
    if (Date.now() - lastInput >= secs * 1000) openRest();
  }, 5000);
  on("prefs", ({ key }) => key === "restIdle" && touch());
}
