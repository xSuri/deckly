import { h, icon, haptic, animate, EASE, setText, pad2, sound, syncChildren, clamp, reduceMotion } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { timeDial } from "./ui/dial.js";
import { holdRepeat } from "./ui/stepper.js";
import { state, on, emit, allButtons, isGuest } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { openDialog } from "./ui/dialog.js";
import { openMenu } from "./ui/popover.js";
import { createSelect } from "./ui/select.js";
import { TIMER_THEN, minutesText, describeAction } from "./action-types.js";
import { onTick, sizeModes, expandBtn } from "./widget-kit.js";
import { buttonIconName } from "./glyphs.js";
import { SERVER_TYPES } from "./run.js";
import { tr, lowerFirst } from "./i18n.js";

const thenOf = (v) => TIMER_THEN.find((t) => t.value === v) || TIMER_THEN[0];

const serverNow = () => Date.now() + (state.live.clockOffset || 0);
export const remaining = (t) => Math.max(0, (t.ends - serverNow()) / 1000);
export const timerList = () => [...(state.live.timers || [])].sort((a, b) => a.ends - b.ends);

export function clockText(sec) {
  const s = Math.ceil(sec);
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return hh ? `${hh}:${pad2(mm)}:${pad2(ss)}` : `${mm}:${pad2(ss)}`;
}

function setTimers(list) {
  state.live.timers = Array.isArray(list) ? list : [];
  emit("live:timers");
}

export async function startTimer({ minutes, seconds, then = "none", button, label = "" }) {
  try {
    const res = await api("/timers", { method: "POST", body: { minutes, seconds, then, button, label } });
    if (res.timer && !state.live.timers.some((t) => t.id === res.timer.id)) setTimers([...state.live.timers, res.timer]);
    haptic([8, 30, 8]);
    return res.timer;
  } catch (err) {
    if (!err.pin) toast(tr("Nie udało się włączyć minutnika"), { type: "err", detail: err.message });
    return null;
  }
}

export async function extendTimer(id, seconds = 60) {
  const t = state.live.timers.find((x) => x.id === id);
  if (t) {
    t.ends += seconds * 1000;
    t.total += seconds;
    emit("live:timers");
  }
  try {
    await api(`/timers/${encodeURIComponent(id)}`, { method: "PATCH", body: { seconds } });
  } catch (err) {
    if (!err.pin) toast(tr("Nie udało się przedłużyć"), { type: "err", detail: err.message });
  }
}

export async function cancelTimer(id, { undo = true } = {}) {
  const t = state.live.timers.find((x) => x.id === id);
  setTimers(state.live.timers.filter((x) => x.id !== id));
  try {
    await api(`/timers/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (undo && t) {
      const left = Math.round(remaining(t));
      if (left >= 5) {
        toast(tr`Anulowano: ${t.label || tr("Minutnik")}`, {
          type: "info",
          icon: "timer",
          action: { label: tr("Cofnij"), onClick: () => startTimer({ seconds: left, then: t.then, button: t.button, label: t.label }) },
        });
      }
    }
  } catch (err) {
    if (!err.pin) toast(tr("Nie udało się anulować"), { type: "err", detail: err.message });
  }
}

const NS = "http://www.w3.org/2000/svg";
const C = 2 * Math.PI * 44;

export function ring() {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "tm-ring");
  for (const cls of ["tm-track", "tm-val"]) {
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("cx", "50");
    c.setAttribute("cy", "50");
    c.setAttribute("r", "44");
    c.setAttribute("class", cls);
    svg.append(c);
  }
  const val = svg.lastChild;
  val.style.strokeDasharray = String(C);
  let last = -1;
  return {
    el: svg,
    set(p, { instant = false } = {}) {
      const v = Math.round(clamp(p, 0, 1) * 1000) / 1000;
      if (v === last) return;
      if (instant) val.style.transition = "none";
      val.style.strokeDashoffset = String(C * (1 - v));
      if (instant) requestAnimationFrame(() => (val.style.transition = ""));
      last = v;
    },
  };
}

export function timerEnd(host, { size = 0, over = null } = {}) {
  if (reduceMotion() || !host) return Promise.resolve();
  const r = ring();
  const wave = h("i", { class: "tm-end-wave" });
  const el = h("span", { class: "tm-end", "aria-hidden": "true", style: size ? { width: `${size}px`, height: `${size}px` } : null }, wave, r.el);
  if (over) {
    const a = host.getBoundingClientRect();
    const b = over.getBoundingClientRect();
    const zoom = a.width / host.offsetWidth || 1;
    el.style.left = `${(b.left + b.width / 2 - a.left) / zoom}px`;
    el.style.top = `${(b.top + b.height / 2 - a.top) / zoom}px`;
  }
  host.append(el);
  const val = r.el.lastChild;
  val.animate([{ strokeDashoffset: String(C) }, { strokeDashoffset: "0" }], { duration: 520, easing: EASE.out, fill: "both" });
  wave.animate([{ transform: "scale(0.92)", opacity: 0 }, { transform: "scale(1)", opacity: 0.9, offset: 0.12 }, { transform: "scale(1.9)", opacity: 0 }], { duration: 1100, delay: 460, easing: EASE.out, fill: "both" });
  const out = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, delay: 1240, easing: "ease-in", fill: "forwards" });
  return out.finished.catch(() => {}).then(() => el.remove());
}

export function timerWidget() {
  const r = ring();
  const time = h("b", { class: "tm-time" });
  const label = h("span", { class: "tm-label" });
  const thenIco = h("span", { class: "tm-then", "aria-hidden": "true" });
  const more = h("button", { class: "tm-more chip sm", type: "button", hidden: true });
  const face = h("button", { class: "tm-face", type: "button", "aria-label": tr("Minutniki") }, r.el, h("span", { class: "tm-center" }, time, label));
  const plus = h("button", { class: "tm-btn icon-btn", type: "button", "aria-label": tr("Dodaj 5 minut"), "data-tip": tr("Jeszcze 5 minut") }, icon("plus"), h("span", { class: "tm-btn-txt", text: tr("5 min") }));
  const stop = h("button", { class: "tm-btn icon-btn danger", type: "button", "aria-label": tr("Zatrzymaj minutnik"), "data-tip": tr("Zatrzymaj") }, icon("x"));
  const guest = isGuest();
  const ctl = guest ? null : h("div", { class: "tm-ctl" }, plus, stop);
  const sideName = h("span", { class: "tm-side-name" });
  const active = h("div", { class: "tm-active" }, face, h("div", { class: "tm-side" }, h("span", { class: "tm-side-label" }, thenIco, sideName), ctl, guest ? null : more));
  const quick = h(
    "div",
    { class: "tm-quick" },
    h("span", { class: "w-title" }, icon("timer"), tr("Minutnik")),
    guest
      ? h("span", { class: "tm-none", text: tr("Nic nie odlicza") })
      : h(
          "div",
          { class: "tm-chips" },
          [5, 10, 25].map((m) => h("button", { class: "chip sm tm-chip", type: "button", "aria-label": tr`Minutnik ${m} minut`, onClick: (e) => { e.stopPropagation(); startTimer({ minutes: m }); } }, tr`${m} min`)),
          h("button", { class: "chip sm tm-chip", type: "button", "aria-label": tr("Własny minutnik"), onClick: (e) => { e.stopPropagation(); openTimers(); } }, icon("plus"))
        )
  );
  const miniIdle = h("button", { class: "tm-mini-idle", type: "button", "aria-label": guest ? tr("Minutnik: nic nie odlicza") : tr("Nowy minutnik"), disabled: guest, onClick: (e) => { e.stopPropagation(); openTimers(); } }, icon("timer"), h("small", { text: tr("Minutnik") }));
  const el = h("div", { class: "widget w-timer" }, active, quick, miniIdle, guest ? null : expandBtn(tr("Minutniki"), () => openTimers()));

  let cur = null;
  face.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!guest) openTimers();
  });
  plus.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!cur) return;
    haptic(8);
    animate(plus, [{ transform: "scale(0.86)" }, { transform: "scale(1)" }], { duration: 260, easing: EASE.spring });
    extendTimer(cur.id, 300);
  });
  stop.addEventListener("click", (e) => {
    e.stopPropagation();
    if (cur) cancelTimer(cur.id);
  });
  more.addEventListener("click", (e) => {
    e.stopPropagation();
    openTimers();
  });

  function paint() {
    const list = timerList();
    const t = list[0] || null;
    const changed = (t?.id || "") !== (cur?.id || "");
    cur = t;
    el.classList.toggle("is-idle", !t);
    if (!t) return;
    const left = remaining(t);
    rollText(time, clockText(left));
    r.set(t.total ? left / t.total : 0, { instant: changed });
    el.classList.toggle("is-ending", left <= 10);
    if (changed) {
      const name = t.label || tr("Minutnik");
      setText(label, name);
      setText(sideName, name);
      const th = thenOf(t.then);
      thenIco.replaceChildren(icon(th.icon));
      thenIco.dataset.tip = th.label;
      face.setAttribute("aria-label", tr`${name}: zostało ${clockText(left)}. Otwórz minutniki`);
    }
    more.hidden = list.length < 2;
    if (list.length > 1) setText(more, `+${list.length - 1}`);
  }

  const onDone = (t) => {
    const box = face.getBoundingClientRect().height ? face : quick.getBoundingClientRect().height ? quick : miniIdle;
    const side = Math.min(box.clientHeight, box.clientWidth);
    el.classList.add("is-done");
    animate(el, [{ transform: "scale(1)" }, { transform: "scale(1.025)" }, { transform: "scale(1)" }], { duration: 520, delay: 380, easing: EASE.out });
    timerEnd(el, { size: box === face ? side : clamp(side, 56, 180), over: box }).then(() => el.classList.remove("is-done"));
  };

  const stopModes = sizeModes(el, (w, hgt) => (w < 200 && hgt < 200 ? "mini" : hgt < 190 ? "bar" : "card"));
  paint();
  const offs = [on("live:timers", paint), on("timer-done", onDone), onTick(() => cur && paint()), stopModes];
  return { el, destroy: () => offs.forEach((f) => f()) };
}

const PRESETS = [5, 10, 15, 25, 30, 45, 60];

function timerRow(t) {
  const r = ring();
  const time = h("b", { class: "tmr-time" });
  const name = h("span", { class: "tmr-name" });
  const then = h("span", { class: "tmr-then" });
  const el = h(
    "div",
    { class: "tmr", role: "listitem" },
    h("span", { class: "tmr-ring" }, r.el),
    h("span", { class: "tmr-text" }, time, h("span", { class: "tmr-sub" }, name, then)),
    h("button", { class: "chip sm tmr-add", type: "button", "aria-label": tr("Dodaj 5 minut"), onClick: () => extendTimer(t.id, 300) }, icon("plus"), "5 min"),
    h("button", { class: "icon-btn danger", type: "button", "aria-label": tr("Zatrzymaj minutnik"), "data-tip": tr("Zatrzymaj"), onClick: () => cancelTimer(t.id) }, icon("x"))
  );
  return {
    el,
    paint(tm) {
      const left = remaining(tm);
      rollText(time, clockText(left));
      r.set(tm.total ? left / tm.total : 0);
      setText(name, tm.label || tr("Minutnik"));
      const th = thenOf(tm.then);
      setText(then, tm.then && tm.then !== "none" ? ` · ${lowerFirst(th.label)}` : "");
    },
  };
}

export function timePicker(initial, { max = 1440, times = PRESETS, label } = {}) {
  let mins = initial;
  const chips = h(
    "div",
    { class: "chips sm tm-presets" },
    times.map((m) => h("button", { class: "chip", type: "button", "aria-pressed": String(m === mins), dataset: { m: String(m) }, onClick: () => setMins(m) }, minutesText(m)))
  );
  const markChips = () => chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(Number(c.dataset.m) === mins)));
  const dial = timeDial({
    value: mins,
    max,
    label,
    onChange: (m) => {
      mins = m;
      markChips();
    },
  });
  function setMins(m) {
    dial.set(m);
    mins = dial.value;
    markChips();
    haptic(6);
  }
  const stepBtn = (d) => {
    const b = h("button", { class: "icon-btn nstep-btn", type: "button", "aria-label": d > 0 ? tr("Dodaj minutę") : tr("Odejmij minutę") }, icon(d > 0 ? "plus" : "minus"));
    holdRepeat(b, (mult) => {
      if (dial.set(mins + d * mult)) {
        mins = dial.value;
        markChips();
        haptic(4);
      }
    });
    return b;
  };
  return {
    el: h("div", { class: "tm-new" }, h("div", { class: "tm-dial-row" }, stepBtn(-1), dial.el, stepBtn(1)), chips),
    get value() {
      return mins;
    },
    windUp() {
      if (reduceMotion()) return;
      const want = mins;
      dial.set(1);
      requestAnimationFrame(() => requestAnimationFrame(() => dial.set(want)));
    },
  };
}

export function askTimerMinutes({ minutes = 25, label = "", then = "none" } = {}) {
  return new Promise((resolve) => {
    const picker = timePicker(clamp(Math.round(Number(minutes) || 25), 1, 1440));
    let picked = null;
    const after = then && then !== "none" ? TIMER_THEN.find((t) => t.value === then)?.label : "";
    openDialog({
      title: label || tr("Minutnik"),
      subtitle: after ? tr`Potem: ${after.toLowerCase()}` : tr("Przeciągnij po tarczy albo wybierz gotowy czas"),
      icon: "timer",
      size: "sm",
      className: "tm-ask",
      body: [picker.el],
      footer: (c) => [
        h("button", { class: "btn btn-ghost", type: "button", onClick: () => c.close() }, tr("Anuluj")),
        h("span", { class: "spacer" }),
        h("button", { class: "btn btn-primary", type: "button", onClick: () => ((picked = picker.value), c.close()) }, icon("play"), "Start"),
      ],
      onClose: () => resolve(picked),
    });
    picker.windUp();
  });
}

export function openTimers({ then = "none", minutes = 10, label = "", instant = false } = {}) {
  let thenV = then;
  let button = "";

  const list = h("div", { class: "tmr-list", role: "list" });
  const listWrap = h("div", { class: "field" }, h("span", { class: "section-title", text: tr("Odliczają") }), list);
  const rows = new Map();
  const paintList = () => {
    const ts = timerList();
    listWrap.hidden = !ts.length;
    const nodes = ts.map((t) => {
      let r = rows.get(t.id);
      if (!r) {
        r = timerRow(t);
        rows.set(t.id, r);
        if (list.isConnected) animate(r.el, [{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 260 });
      }
      r.paint(t);
      return r.el;
    });
    for (const id of rows.keys()) if (!ts.some((t) => t.id === id)) rows.delete(id);
    syncChildren(list, nodes);
  };

  const picker = timePicker(minutes);

  const btnOptions = allButtons()
    .filter(({ button: b }) => SERVER_TYPES.includes(b.action?.type))
    .map(({ button: b, page }) => ({ value: b.id, label: b.label || describeAction(b.action), desc: page.name, icon: buttonIconName(b) }));
  const btnSel = createSelect({ label: tr("Przycisk"), placeholder: tr("Wybierz przycisk"), options: btnOptions, searchable: btnOptions.length > 8, onChange: (v) => (button = v) });
  const btnField = h("div", { class: "field", hidden: thenV !== "button" }, h("span", { class: "field-label", text: tr("Który przycisk") }), btnSel.el);
  const thenChips = h(
    "div",
    { class: "chips sm" },
    TIMER_THEN.filter((t) => t.value !== "button" || btnOptions.length).map((t) =>
      h("button", { class: "chip", type: "button", "aria-pressed": String(t.value === thenV), dataset: { v: t.value }, onClick: () => setThen(t.value) }, icon(t.icon), t.label)
    )
  );
  function setThen(v) {
    thenV = v;
    thenChips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.v === v)));
    const show = v === "button";
    if (show !== !btnField.hidden) {
      btnField.hidden = !show;
      if (show) animate(btnField, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 200 });
    }
    haptic(6);
  }

  const nameIn = h("input", { class: "input", type: "text", maxlength: "40", placeholder: tr("Np. Pranie, Herbata, Skupienie"), value: label, autocomplete: "off", enterkeyhint: "go" });

  let dlg = null;
  const start = async () => {
    if (thenV === "button" && !button) {
      toast(tr("Wybierz przycisk do uruchomienia"), { type: "err" });
      return;
    }
    const mins = picker.value;
    const t = await startTimer({ minutes: mins, then: thenV, button: thenV === "button" ? button : undefined, label: nameIn.value.trim() });
    if (t) {
      haptic([10, 40, 14]);
      toast(`${t.label || tr("Minutnik")}: ${minutesText(mins)}`, { type: "ok", icon: "timer", duration: 2200 });
      dlg?.close();
    }
  };
  nameIn.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), start()));

  const body = [
    listWrap,
    picker.el,
    h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Po czasie") }), thenChips),
    btnField,
    h("div", { class: "field" }, h("label", { class: "field-label" }, tr("Nazwa"), h("span", { class: "opt", text: tr("opcjonalnie") })), nameIn),
  ];
  paintList();
  const offs = [on("live:timers", paintList), onTick(paintList)];
  dlg = openDialog({
    title: tr("Minutniki"),
    instant,
    subtitle: tr("Przeciągnij po tarczy albo wybierz gotowy czas"),
    icon: "timer",
    size: "md",
    body,
    footer: (c) => [h("button", { class: "btn btn-ghost", type: "button", onClick: () => c.close() }, tr("Zamknij")), h("span", { class: "spacer" }), h("button", { class: "btn btn-primary", type: "button", onClick: start }, icon("play"), "Start")],
    onClose: () => offs.forEach((f) => f()),
  });
  picker.windUp();
  return dlg;
}

export const sleepTimer = () => timerList().find((t) => t.then === "pause");

export function sleepTimerMenu(anchor) {
  const cur = sleepTimer();
  openMenu(
    anchor,
    [
      { head: h("span", { class: "menu-title" }, icon("moon-star"), h("span", { text: cur ? tr`Muzyka stop za ${clockText(remaining(cur))}` : tr("Zatrzymaj muzykę za…") })) },
      ...[15, 30, 45, 60, 90].map((m) => ({
        label: minutesText(m),
        iconNode: icon("timer"),
        onClick: async () => {
          if (cur) await cancelTimer(cur.id, { undo: false });
          const t = await startTimer({ minutes: m, then: "pause", label: tr("Wyłącznik") });
          if (t) toast(tr`Muzyka zatrzyma się za ${minutesText(m)}`, { type: "ok", icon: "moon-star", duration: 2400 });
        },
      })),
      cur ? "sep" : null,
      cur ? { label: tr("Wyłącz wyłącznik"), iconNode: icon("x"), danger: true, onClick: () => cancelTimer(cur.id) } : null,
    ].filter(Boolean),
    { title: tr("Wyłącznik czasowy") }
  );
}

export function mountTimers() {
  on("ws:hello", (msg) => msg.timers && setTimers(msg.timers));
  on("ws:timers", (msg) => setTimers(msg.timers));
  on("ws:timer-done", ({ timer }) => {
    if (!timer) return;
    setTimers(state.live.timers.filter((t) => t.id !== timer.id));
    const th = thenOf(timer.then);
    haptic([30, 60, 30, 60, 60]);
    sound.ok();
    toast(tr`${timer.label || tr("Minutnik")}: czas minął`, {
      type: "ok",
      icon: "alarm-clock",
      detail: timer.then && timer.then !== "none" ? tr`Wykonuję: ${lowerFirst(th.label)}` : tr`Odliczanie ${minutesText(timer.minutes || Math.round(timer.total / 60))} zakończone`,
      duration: 6000,
      action: { label: tr("Jeszcze 5 min"), onClick: () => startTimer({ minutes: 5, label: timer.label || tr("Minutnik") }) },
    });
    emit("timer-done", timer);
  });
}
