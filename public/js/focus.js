import { h, icon, haptic, animate, clamp, EASE, setText, WEEKDAYS, WEEKDAYS_SHORT, pad2 } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { on, state, allButtons } from "./state.js";
import { openDialog, confirmDialog } from "./ui/dialog.js";
import { toggleRow } from "./ui/controls.js";
import { createSelect } from "./ui/select.js";
import { buttonIconName } from "./glyphs.js";
import { onTick, sizeModes, expandBtn } from "./widget-kit.js";
import { ring, timePicker, remaining, clockText, timerEnd } from "./timers.js";
import { focusSession, focusTotal, focusWeek, heldText, minutesOf, endsAt, startFocus, extendFocus, endFocus } from "./focus-mode.js";
import { input, labelled } from "./addon-kit.js";
import { tr } from "./i18n.js";

const QUICK = [25, 50];
const TIMES = [15, 25, 45, 50, 90];
const MAX_MINUTES = 480;

const shortTime = (ms) => {
  const m = Math.round(ms / 60e3);
  return `${Math.floor(m / 60)}:${pad2(m % 60)}`;
};

function weekView() {
  const total = h("b", { class: "fm-total" });
  const before = h("span", { class: "fm-before" });
  const cols = WEEKDAYS_SHORT.map((name) => {
    const fill = h("i");
    const value = h("span", { class: "fm-value", "aria-hidden": "true" });
    const el = h("li", { class: "fm-day" }, value, h("span", { class: "fm-bar", "aria-hidden": "true" }, fill), h("span", { class: "fm-name", "aria-hidden": "true", text: name }));
    return { el, fill, value };
  });
  const el = h("section", { class: "fm-week" }, h("div", { class: "fm-week-head" }, h("h3", { class: "section-title", text: tr("W tym tygodniu") }), total, before), h("ul", { class: "fm-days" }, ...cols.map((c) => c.el)));
  return {
    el,
    paint() {
      const week = focusWeek();
      const top = Math.max(...week.days.map((d) => d.ms), 3600e3);
      setText(total, minutesOf(week.total));
      setText(before, week.before ? tr`tydzień temu ${minutesOf(week.before)}` : "");
      week.days.forEach((d, i) => {
        const c = cols[i];
        c.el.classList.toggle("is-today", d.today);
        c.el.setAttribute("aria-label", `${WEEKDAYS[i]}: ${minutesOf(d.ms)}`);
        setText(c.value, d.ms ? shortTime(d.ms) : "");
        c.fill.style.transform = `scaleY(${d.ms ? Math.max(0.04, d.ms / top) : 0})`;
      });
    },
  };
}

function projectField(value) {
  const name = input({ value, maxlength: "80", placeholder: tr("Bez projektu") });
  const chips = h("div", { class: "chips sm fm-projects" });
  const pick = (v) => {
    name.value = v;
    mark();
  };
  const mark = () => chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c.textContent === name.value)));
  name.addEventListener("input", mark);
  import("./worktime.js").then((m) => m.recentProjects()).then((list) => {
    chips.replaceChildren(...list.slice(0, 5).map((p) => h("button", { class: "chip", type: "button", text: p, onClick: () => pick(name.value === p ? "" : p) })));
    mark();
  }).catch(() => {});
  return { el: h("div", { class: "field" }, labelled(tr("Projekt do czasu pracy"), name), chips), get value() { return name.value.trim(); } };
}

export async function askEndFocus() {
  const s = focusSession();
  if (!s) return false;
  const yes = await confirmDialog({
    title: tr("Zakończyć skupienie?"),
    message: tr`Zostało ${clockText(remaining(s))}. Wstrzymane powiadomienia pojawią się od razu.`,
    confirmText: tr("Zakończ"),
    iconName: "focus",
  });
  return yes && endFocus();
}

export function openFocus({ instant = false } = {}) {
  const saved = state.config?.settings?.focusMode || {};
  const choice = { mute: saved.mute === true, waiting: saved.waiting !== false, preset: String(saved.preset || "") };
  const picker = timePicker(clamp(Number(saved.minutes) || 25, 1, MAX_MINUTES), { max: MAX_MINUTES, times: TIMES, label: tr("Czas skupienia") });

  const presets = allButtons()
    .filter(({ button: b }) => b.action?.type === "macro")
    .map(({ button: b, page }) => ({ value: b.id, label: b.label || "Preset", desc: page.name, icon: buttonIconName(b) }));
  if (!presets.some((p) => p.value === choice.preset)) choice.preset = "";
  const presetSel = presets.length && createSelect({ label: tr("Uruchom preset"), value: choice.preset, options: [{ value: "", label: tr("Bez presetu"), icon: "x" }, ...presets], searchable: presets.length > 8, onChange: (v) => (choice.preset = v) });
  const project = state.live.worktime?.on ? projectField(String(saved.project || "")) : null;
  const setup = h(
    "div",
    { class: "fm-setup" },
    picker.el,
    project?.el,
    toggleRow({ title: tr("Wycisz dźwięk"), desc: tr("Na koniec wróci sam"), iconName: "volume-x", checked: choice.mute, onChange: (v) => (choice.mute = v) }).el,
    toggleRow({ title: tr("Przepuść pytania od Claude i Codexa"), desc: tr("Gdy któryś czeka na Twoją odpowiedź"), iconName: "bot", checked: choice.waiting, onChange: (v) => (choice.waiting = v) }).el,
    presetSel && h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Uruchom preset na początek") }), presetSel.el, h("p", { class: "field-hint", text: tr("Na koniec wróci stan sprzed presetu. Programy, które otworzył, zostaną otwarte.") }))
  );

  const r = ring();
  const time = h("b", { class: "tm-time" });
  const until = h("span", { class: "tm-label" });
  const held = h("p", { class: "fm-held", role: "status" });
  const running = h("div", { class: "fm-run" }, h("div", { class: "fm-face", role: "timer" }, r.el, h("span", { class: "tm-center" }, time, until)), held);

  const week = weekView();
  const btn = (cls, iconName, text, onClick) => h("button", { class: `btn ${cls}`, type: "button", onClick }, icon(iconName), h("span", { class: "btn-text", text }));
  const start = btn("btn-primary", "play", "Start", async () => {
    start.disabled = true;
    const ok = await startFocus({ minutes: picker.value, ...choice, ...(project && { project: project.value }), remember: true });
    start.disabled = false;
    if (ok) dlg.close();
  });
  const more = btn("btn-soft fx", "plus", tr("5 min"), () => (haptic(8), extendFocus(300)));
  more.setAttribute("aria-label", tr("Dodaj 5 minut"));
  const stop = btn("btn-primary", "square", tr("Zakończ"), () => endFocus());

  let was = null;
  function paint() {
    const s = focusSession();
    if (Boolean(s) !== was) {
      const changed = was !== null;
      was = Boolean(s);
      setup.hidden = start.hidden = was;
      running.hidden = more.hidden = stop.hidden = !was;
      if (changed) animate(was ? running : setup, [{ opacity: 0, transform: "scale(0.97)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: EASE.out });
    }
    if (s) {
      const left = remaining(s);
      rollText(time, clockText(left));
      r.set(left / focusTotal(s));
      setText(until, tr`do ${endsAt(s)}`);
      setText(held, s.held ? tr`Czeka na koniec: ${heldText(s.held)}` : tr("Na razie nic nie czeka"));
    }
    week.paint();
  }
  const offs = [on("live:focus-mode", paint), onTick(paint)];
  paint();
  const dlg = openDialog({
    title: tr("Skupienie"),
    subtitle: tr("Powiadomienia Deckly poczekają do końca, także te na telefonie"),
    icon: "focus",
    size: "md",
    className: "dlg-focus",
    instant,
    body: [setup, running, week.el],
    footer: [h("span", { class: "spacer" }), more, stop, start],
    onClose: () => offs.forEach((off) => off()),
  });
  if (!was) picker.windUp();
  return dlg;
}

export function focusWidget() {
  const r = ring();
  const time = h("b", { class: "tm-time" });
  const label = h("span", { class: "tm-label" });
  const name = h("span", { class: "tm-side-name", text: tr("Skupienie") });
  const tap = (fn) => (e) => {
    e.stopPropagation();
    haptic(8);
    fn();
  };
  const face = h("button", { class: "tm-face", type: "button", onClick: tap(() => openFocus()) }, r.el, h("span", { class: "tm-center" }, time, label));
  const plus = h("button", { class: "tm-btn icon-btn", type: "button", "aria-label": tr("Dodaj 5 minut"), "data-tip": tr("Jeszcze 5 minut"), onClick: tap(() => extendFocus(300)) }, icon("plus"), h("span", { class: "tm-btn-txt", text: tr("5 min") }));
  const stop = h("button", { class: "tm-btn icon-btn danger", type: "button", "aria-label": tr("Zakończ skupienie"), "data-tip": tr("Zakończ"), onClick: tap(askEndFocus) }, icon("x"));
  const active = h("div", { class: "tm-active" }, face, h("div", { class: "tm-side" }, h("span", { class: "tm-side-label" }, name), h("div", { class: "tm-ctl" }, plus, stop)));
  const today = h("span", { class: "tm-none" });
  const chips = QUICK.map((m) => h("button", { class: "chip sm tm-chip", type: "button", "aria-label": tr`Skupienie na ${m} minut`, onClick: tap(() => startFocus({ minutes: m })) }, tr`${m} min`));
  const own = h("button", { class: "chip sm tm-chip", type: "button", "aria-label": tr("Inny czas"), onClick: tap(() => openFocus()) }, icon("plus"));
  const quick = h("div", { class: "tm-quick" }, h("span", { class: "w-title" }, icon("focus"), tr("Skupienie")), h("div", { class: "tm-chips" }, ...chips, own), today);
  const mini = h("button", { class: "tm-mini-idle", type: "button", "aria-label": tr("Zacznij skupienie"), onClick: tap(() => openFocus()) }, icon("focus"), h("small", { text: tr("Skupienie") }));
  const el = h("div", { class: "widget w-timer w-focus" }, active, quick, mini, expandBtn(tr("Skupienie"), () => openFocus()));

  let shown = null;
  function paint() {
    const s = focusSession();
    el.classList.toggle("is-idle", !s);
    if (s) {
      const left = remaining(s);
      rollText(time, clockText(left));
      r.set(left / focusTotal(s), { instant: shown !== s.id });
      setText(label, tr`do ${endsAt(s)}`);
      if (shown !== s.id) face.setAttribute("aria-label", tr`Skupienie do ${endsAt(s)}. Otwórz`);
    } else {
      const ms = focusWeek().today;
      setText(today, ms ? tr`Dziś ${minutesOf(ms)}` : tr("Powiadomienia poczekają"));
    }
    shown = s?.id || "";
  }

  const onEnd = () => {
    const box = [face, quick, mini].find((x) => x.getBoundingClientRect().height) || quick;
    const side = Math.min(box.clientHeight, box.clientWidth);
    el.classList.add("is-done");
    timerEnd(el, { size: clamp(side, 56, 180), over: box }).then(() => el.classList.remove("is-done"));
  };
  const offs = [on("live:focus-mode", paint), on("focus-end", onEnd), onTick(paint), sizeModes(el, (w, hgt) => (w < 200 && hgt < 200 ? "mini" : hgt < 190 ? "bar" : "card"))];
  paint();
  return { el, destroy: () => offs.forEach((off) => off()) };
}
