import { h, icon, animate, EASE, haptic, timeUntil, toYMD, parseYMD, pad2, dayText, WEEKDAYS_SHORT, WEEKDAYS, isoDay, plural, uid } from "./utils.js";
import { state, on, allButtons, findButton } from "./state.js";
import { openDialog } from "./ui/dialog.js";
import { openWizard } from "./ui/wizard.js";
import { toast } from "./ui/toast.js";
import { createMultiSelect } from "./ui/multiselect.js";
import { createSegmented, createChips, createSwitch, toggleRow } from "./ui/controls.js";
import { createDateField, relativeDay, dayDiff } from "./ui/datepicker.js";
import { createTimeWheel } from "./ui/timepicker.js";
import { accentVar, describeAction } from "./action-types.js";
import { radioCards } from "./action-forms.js";
import { upsertSchedule, deleteSchedule, setScheduleEnabled } from "./mutations.js";
import { buttonIconName } from "./glyphs.js";
import { SERVER_TYPES } from "./run.js";
import { tr, forms } from "./i18n.js";

function atTime(d, time) {
  const [hh, mm] = time.split(":").map(Number);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm, 0, 0);
}

const EVENT_MODES = ["boot", "app", "idle", "temp"];
export const isEvent = (when) => EVENT_MODES.includes(when?.mode);

export function nextRun(when, from = new Date()) {
  if (!when || isEvent(when)) return null;
  if (when.mode === "once") {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(when.at || "");
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    return d > from ? d : null;
  }
  for (let i = 0; i < 8; i++) {
    const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    if (when.mode === "weekly" && !(when.days || []).includes(isoDay(day))) continue;
    const t = atTime(day, when.time || "00:00");
    if (t > from) return t;
  }
  return null;
}

const daysText = (days = []) => {
  const s = [...days].sort().join();
  if (s === "1,2,3,4,5") return tr("W dni robocze");
  if (s === "6,7") return tr("W weekendy");
  if (s === "1,2,3,4,5,6,7") return tr("Codziennie");
  return days.map((d) => WEEKDAYS_SHORT[d - 1]).join(", ");
};

const appLabel = (app) => (state.live?.recentApps || []).find((a) => a.app === app)?.name || app;

export function whenText(when) {
  if (!when) return "";
  if (when.mode === "boot") return when.delay ? tr`Po starcie komputera (po ${when.delay} min)` : tr("Po starcie komputera");
  if (when.mode === "app") return tr`Gdy na wierzchu jest ${appLabel(when.app)}`;
  if (when.mode === "idle") return tr`Po ${when.minutes} min bezczynności`;
  if (when.mode === "temp") return when.sensor === "gpu" ? tr`Gdy karta graficzna ma ${when.above}°C` : tr`Gdy procesor ma ${when.above}°C`;
  if (when.mode === "daily") return tr`Codziennie o ${when.time}`;
  if (when.mode === "weekly") return tr`${daysText(when.days)} o ${when.time}`;
  const d = parseYMD(when.at);
  if (!d) return tr("Jednorazowo");
  const time = (when.at || "").slice(11, 16);
  return tr`${dayText(d, { year: d.getFullYear() !== new Date().getFullYear() })} o ${time}`;
}

const WHEN_ICON = { once: "calendar", daily: "repeat", weekly: "calendar-days", boot: "power", app: "app-window", idle: "hourglass", temp: "thermometer" };

function eventText(s) {
  if (!s.lastRun) return tr("Czeka na zdarzenie");
  const d = new Date(s.lastRun);
  return tr`Ostatnio: ${relativeDay(d)} o ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const metaText = (s) => (s.enabled === false ? tr("Wyłączona") : isEvent(s.when) ? eventText(s) : nextText(s.when));

function nextText(when) {
  const n = nextRun(when);
  if (!n) return when?.mode === "once" ? tr("Już minęło") : tr("Brak terminu");
  const day = dayDiff(n) > 2 ? dayText(n, { weekday: true }) : relativeDay(n);
  const secs = Math.ceil((n.getTime() - Date.now()) / 1000);
  const until = secs > 0 && secs < 60 ? tr`za ${secs} s` : timeUntil(n.getTime());
  return tr`${day} o ${pad2(n.getHours())}:${pad2(n.getMinutes())} (${until})`;
}

export function openSchedules() {
  const list = h("div", { class: "list" });
  let off = null;
  let metas = [];

  function paint() {
    metas = [];
    const items = state.config?.schedules || [];
    if (!items.length) {
      list.replaceChildren(
        h(
          "div",
          { class: "empty" },
          h("div", { class: "empty-icon" }, icon("workflow")),
          h("h3", { text: tr("Nie ma jeszcze automatyzacji") }),
          h("p", { text: tr("Uruchamiaj przyciski same: o stałej porze, po starcie komputera, przy wybranym programie, po bezczynności albo gdy robi się gorąco.") }),
          h("button", { class: "btn btn-primary", type: "button", onClick: () => openScheduleWizard() }, icon("plus"), tr("Dodaj pierwszą"))
        )
      );
      return;
    }
    const sorted = [...items].sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled === false ? 1 : -1;
      return (nextRun(a.when)?.getTime() ?? Infinity) - (nextRun(b.when)?.getTime() ?? Infinity);
    });
    list.replaceChildren(
      ...sorted.map((s) => {
        const btns = s.buttons.map((id) => findButton(id)?.button).filter(Boolean);
        const first = btns[0];
        const sw = createSwitch({
          checked: s.enabled !== false,
          label: tr`Włącz ${s.name || tr("automatyzację")}`,
          onChange: (v) => {
            setScheduleEnabled(s.id, v);
            row.classList.toggle("is-off", !v);
            meta.textContent = metaText({ ...s, enabled: v });
            toast(v ? tr("Automatyzacja włączona") : tr("Automatyzacja wyłączona"), { type: "info", icon: v ? "alarm-clock-check" : "alarm-clock" });
          },
        });
        const meta = h("span", { class: "li-meta sched-next", text: metaText(s) });
        metas.push({ s, el: meta, at: nextRun(s.when)?.getTime() ?? null });
        const row = h(
          "div",
          { class: `list-item sched-item${s.enabled === false ? " is-off" : ""}` },
          h(
            "button",
            { class: "li-main", type: "button", onClick: () => openScheduleWizard(s), "aria-label": tr`Edytuj ${s.name || whenText(s.when)}` },
            h("span", { class: "li-icon", style: first ? { "--accent": accentVar(first.color) } : null }, icon(first ? buttonIconName(first) : s.notify ? "bell" : "calendar-clock")),
            h(
              "span",
              { class: "li-text" },
              h("span", { class: "li-title", text: s.name || btns.map((b) => b.label || describeAction(b.action)).join(", ") || tr("Automatyzacja") }),
              h(
                "span",
                { class: "li-sub" },
                icon(WHEN_ICON[s.when.mode] || "repeat"),
                whenText(s.when),
                btns.length > 1 ? h("span", { class: "tag", text: tr`${btns.length} przyciski` }) : null,
                s.notify ? h("span", { class: "tag", text: tr("powiadomienie") }) : null
              )
            ),
            meta
          ),
          sw.el
        );
        return row;
      })
    );
  }

  const dlg = openDialog({
    title: tr("Automatyzacje"),
    subtitle: tr("Przyciski i powiadomienia, które uruchamiają się same"),
    icon: "workflow",
    size: "lg",
    body: [h("div", { class: "note" }, icon("info"), h("span", { text: tr("Automatyzacje działają na komputerze, nawet gdy panel jest zamknięty. Komputer musi być włączony.") })), list],
    footer: (c) => [h("button", { class: "btn btn-ghost", type: "button", onClick: () => c.close() }, tr("Zamknij")), h("span", { class: "spacer" }), h("button", { class: "btn btn-primary", type: "button", onClick: () => openScheduleWizard() }, icon("plus"), tr("Nowy"))],
    onClose: () => off?.(),
  });
  paint();
  off = on("config", paint);
  const t = setInterval(() => {
    if (!dlg.el.isConnected) return clearInterval(t);
    if (metas.some((m) => (nextRun(m.s.when)?.getTime() ?? null) !== m.at)) return paint();
    for (const m of metas) {
      if (m.s.enabled === false) continue;
      const text = metaText(m.s);
      if (m.el.textContent !== text) m.el.textContent = text;
    }
  }, 1000);
  return dlg;
}

export function openScheduleWizard(existing = null, { preselect = [] } = {}) {
  const now = new Date();
  const soon = new Date(now.getTime() + 60 * 60000);
  const draft = existing
    ? structuredClone(existing)
    : {
        id: uid("s"),
        name: "",
        enabled: true,
        buttons: preselect,
        when: { mode: "daily", time: `${pad2(soon.getHours())}:00` },
      };
  draft.notify = draft.notify || "";
  const w0 = draft.when;
  const ui = {
    kind: isEvent(w0) ? w0.mode : "time",
    freq: isEvent(w0) ? "daily" : w0.mode,
    date: w0.mode === "once" ? w0.at.slice(0, 10) : toYMD(now),
    time: w0.mode === "once" ? w0.at.slice(11, 16) : w0.time || `${pad2(soon.getHours())}:00`,
    days: w0.mode === "weekly" ? w0.days : [1, 2, 3, 4, 5],
    delay: w0.mode === "boot" ? w0.delay : 1,
    app: w0.mode === "app" ? w0.app : "",
    minutes: w0.mode === "idle" ? w0.minutes : 15,
    sensor: w0.mode === "temp" ? w0.sensor : "cpu",
    above: w0.mode === "temp" ? w0.above : 85,
  };
  const buildWhen = () => {
    if (ui.kind === "boot") return { mode: "boot", delay: ui.delay };
    if (ui.kind === "app") return { mode: "app", app: ui.app.trim().toLowerCase().replace(/\.exe$/, "") };
    if (ui.kind === "idle") return { mode: "idle", minutes: ui.minutes };
    if (ui.kind === "temp") return { mode: "temp", sensor: ui.sensor, above: ui.above };
    if (ui.freq === "once") return { mode: "once", at: `${ui.date}T${ui.time}` };
    if (ui.freq === "weekly") return { mode: "weekly", time: ui.time, days: [...ui.days].sort() };
    return { mode: "daily", time: ui.time };
  };

  const runnable = allButtons().filter(({ button }) => SERVER_TYPES.includes(button.action?.type));

  function stepWhat() {
    const ms = createMultiSelect({
      label: tr("Przyciski"),
      placeholder: tr("Wybierz przyciski do uruchomienia"),
      values: draft.buttons,
      searchable: true,
      unit: forms("przycisk", "przyciski", "przycisków"),
      options: runnable.map(({ button: b, page }) => ({
        value: b.id,
        label: b.label || describeAction(b.action),
        desc: describeAction(b.action),
        icon: buttonIconName(b),
        group: page.name,
      })),
      onChange: (v) => (draft.buttons = v.slice(0, 10)),
    });
    const name = h("input", { class: "input", type: "text", maxlength: "60", autocomplete: "off", placeholder: tr("Np. Poranna muzyka"), value: draft.name || "" });
    name.addEventListener("input", () => (draft.name = name.value));
    const note = h("input", { class: "input", type: "text", maxlength: "200", autocomplete: "off", placeholder: tr("Np. Czas na przerwę"), value: draft.notify || "" });
    note.addEventListener("input", () => (draft.notify = note.value));
    return h(
      "div",
      { class: "form-stack" },
      runnable.length
        ? h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Co uruchomić") }), ms.el, h("p", { class: "field-hint", text: tr("Kilka przycisków uruchomi się po kolei. Maksymalnie 10.") }))
        : h("div", { class: "note" }, icon("info"), h("span", { text: tr("Nie masz przycisków wykonywanych na komputerze. Automatyzacja może wtedy tylko pokazać powiadomienie.") })),
      h("div", { class: "field" }, h("label", { class: "field-label", text: tr("Powiadomienie (opcjonalnie)") }), note, h("p", { class: "field-hint", text: tr("Dymek na komputerze i komunikat w panelu. {temp} wstawi temperaturę, {app} nazwę programu.") })),
      h("div", { class: "field" }, h("label", { class: "field-label", text: tr("Nazwa (opcjonalnie)") }), name)
    );
  }

  const preview = h("div", { class: "when-preview" });
  const whenCard = (w) => {
    if (isEvent(w)) {
      return [
        h("span", { class: "li-icon" }, icon(WHEN_ICON[w.mode])),
        h("span", { class: "li-text" }, h("span", { class: "li-title", text: whenText(w) }), h("span", { class: "li-sub", text: tr("Działa na komputerze, także przy zamkniętym panelu") })),
      ];
    }
    const n = nextRun(w);
    return [
      h("span", { class: "li-icon" }, icon(n ? "alarm-clock-check" : "alarm-clock")),
      h("span", { class: "li-text" }, h("span", { class: "li-title", text: whenText(w) }), h("span", { class: "li-sub", text: n ? tr`Najbliżej: ${nextText(w)}` : tr("Ten termin już minął") })),
    ];
  };
  function paintPreview() {
    const w = buildWhen();
    preview.replaceChildren(...whenCard(w));
    preview.classList.toggle("is-past", !isEvent(w) && !nextRun(w));
  }

  function stepWhen() {
    const modeHost = h("div", { class: "form-stack" });
    const wheel = createTimeWheel({
      value: ui.time,
      minuteStep: 1,
      onChange: (v) => {
        ui.time = v;
        paintPreview();
      },
    });
    const quickTimes = h(
      "div",
      { class: "chips sm" },
      ["07:00", "08:00", "12:00", "17:00", "20:00", "23:00"].map((t) =>
        h("button", { class: "chip", type: "button", onClick: () => { ui.time = t; wheel.set(t); paintPreview(); haptic(6); } }, t)
      )
    );

    const timeField = h("div", { class: "field" }, h("span", { class: "field-label", text: tr("O której") }), h("div", { class: "time-inline" }, wheel.el, quickTimes));
    const freqField = h("div", { class: "field" });
    const pick = (label, options, value, set) =>
      h(
        "div",
        { class: "field" },
        h("span", { class: "field-label", text: label }),
        createSegmented({ full: true, label, value, options, onChange: (v) => { set(v); paintPreview(); } }).el
      );

    function paintMode(animated) {
      modeHost.replaceChildren();
      freqField.hidden = timeField.hidden = ui.kind !== "time";
      if (ui.kind === "boot") {
        modeHost.append(pick(tr("Kiedy po starcie"), [0, 1, 5, 15].map((m) => ({ value: m, label: m ? tr`po ${m} min` : tr("od razu") })), ui.delay, (v) => (ui.delay = v)));
      } else if (ui.kind === "idle") {
        modeHost.append(pick(tr("Po ilu minutach bez myszy i klawiatury"), [5, 10, 15, 30, 60].map((m) => ({ value: m, label: tr`${m} min` })), ui.minutes, (v) => (ui.minutes = v)));
      } else if (ui.kind === "temp") {
        modeHost.append(
          pick(tr("Czujnik"), [{ value: "cpu", label: tr("Procesor"), icon: "cpu" }, { value: "gpu", label: tr("Karta graficzna"), icon: "gpu" }], ui.sensor, (v) => (ui.sensor = v)),
          pick(tr("Od temperatury"), [70, 75, 80, 85, 90].map((t) => ({ value: t, label: `${t}°C` })), ui.above, (v) => (ui.above = v)),
          h("p", { class: "field-hint", text: tr("Uruchomi się, gdy temperatura przekroczy próg. Kolejny raz dopiero, gdy spadnie o 5°C, najwcześniej po 10 minutach.") })
        );
      } else if (ui.kind === "app") {
        const input = h("input", { class: "input", type: "text", maxlength: "64", autocomplete: "off", spellcheck: "false", placeholder: tr("np. code, chrome, steam"), value: ui.app });
        input.addEventListener("input", () => {
          ui.app = input.value;
          paintPreview();
        });
        const recent = (state.live?.recentApps || []).slice(0, 8);
        modeHost.append(
          h(
            "div",
            { class: "field" },
            h("label", { class: "field-label", text: tr("Program (nazwa procesu)") }),
            input,
            recent.length
              ? h("div", { class: "chips sm" }, recent.map((a) => h("button", { class: "chip", type: "button", onClick: () => { ui.app = a.app; input.value = a.app; paintPreview(); haptic(6); } }, a.name || a.app)))
              : null,
            h("p", { class: "field-hint", text: tr("Gdy przełączysz się na ten program. Najwyżej raz na 15 minut, żeby przełączanie okien nie uruchamiało jej w kółko.") })
          )
        );
      } else if (ui.freq === "once") {
        const df = createDateField({ value: ui.date, min: new Date(), label: tr("Dzień"), onChange: (v) => { ui.date = v; paintPreview(); } });
        modeHost.append(h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Dzień") }), df.el));
      } else if (ui.freq === "weekly") {
        const chips = createChips({
          className: "days",
          label: tr("Dni tygodnia"),
          values: ui.days,
          options: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: d, label: WEEKDAYS_SHORT[d - 1], title: WEEKDAYS[d - 1], className: "day" })),
          onChange: (v) => { ui.days = v; paintPreview(); },
        });
        const presets = h(
          "div",
          { class: "chips sm" },
          [[tr("Dni robocze"), [1, 2, 3, 4, 5]], [tr("Weekend"), [6, 7]], [tr("Cały tydzień"), [1, 2, 3, 4, 5, 6, 7]]].map(([l, d]) =>
            h("button", { class: "chip", type: "button", onClick: () => { ui.days = d; paintMode(false); paintPreview(); } }, l)
          )
        );
        modeHost.append(h("div", { class: "field" }, h("span", { class: "field-label", text: tr("W które dni") }), chips.el, presets));
      }
      if (animated && modeHost.firstChild) animate(modeHost, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: EASE.out });
    }

    const seg = createSegmented({
      full: true,
      label: tr("Jak często"),
      value: ui.freq,
      options: [
        { value: "once", label: tr("Raz"), icon: "calendar" },
        { value: "daily", label: tr("Codziennie"), icon: "repeat" },
        { value: "weekly", label: tr("Wybrane dni"), icon: "calendar-days" },
      ],
      onChange: (v) => {
        ui.freq = v;
        paintMode(true);
        paintPreview();
      },
    });
    freqField.append(h("span", { class: "field-label", text: tr("Jak często") }), seg.el);

    const kinds = radioCards({
      compact: true,
      label: tr("Kiedy"),
      value: ui.kind,
      options: [
        { value: "time", label: tr("O godzinie"), icon: "alarm-clock", color: "cyan" },
        { value: "boot", label: tr("Po starcie komputera"), icon: "power", color: "green" },
        { value: "app", label: tr("Przy programie"), icon: "app-window", color: "violet" },
        { value: "idle", label: tr("Po bezczynności"), icon: "hourglass", color: "gold" },
        { value: "temp", label: tr("Gdy gorąco"), icon: "thermometer", color: "rose" },
      ],
      onChange: (v) => {
        ui.kind = v;
        paintMode(true);
        paintPreview();
      },
    });

    paintMode(false);
    paintPreview();
    return h("div", { class: "form-stack" }, h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Kiedy") }), kinds), freqField, modeHost, timeField, preview);
  }

  const summary = h("div", { class: "form-stack" });
  function paintSummary() {
    const w = buildWhen();
    const btns = draft.buttons.map((id) => findButton(id)?.button).filter(Boolean);
    const enabled = toggleRow({ title: tr("Włączona"), desc: tr("Wyłączona automatyzacja zostaje na liście, ale się nie uruchamia"), iconName: "alarm-clock-check", checked: draft.enabled !== false, onChange: (v) => (draft.enabled = v) });
    const note = draft.notify.trim();
    summary.replaceChildren(
      h("div", { class: "when-preview" }, ...whenCard(w)),
      note ? h("div", { class: "note" }, icon("bell"), h("span", { text: tr`Powiadomienie: ${note}` })) : null,
      btns.length ? h("h3", { class: "section-title", text: tr`Uruchomi ${btns.length} ${plural(btns.length, "przycisk", "przyciski", "przycisków")}` }) : null,
      h(
        "div",
        { class: "list" },
        btns.map((b, i) =>
          h(
            "div",
            { class: "list-item" },
            h("span", { class: "li-icon", style: { "--accent": accentVar(b.color) } }, icon(buttonIconName(b))),
            h("span", { class: "li-text" }, h("span", { class: "li-title", text: b.label || describeAction(b.action) }), h("span", { class: "li-sub", text: describeAction(b.action) })),
            h("span", { class: "li-meta", text: `${i + 1}.` })
          )
        )
      ),
      enabled.el
    );
  }

  return openWizard({
    title: existing ? tr("Edytuj automatyzację") : tr("Nowa automatyzacja"),
    subtitle: existing ? whenText(existing.when) : tr("Przyciski i powiadomienia, które uruchamiają się same"),
    icon: "workflow",
    size: "lg",
    free: Boolean(existing),
    finishText: existing ? tr("Zapisz") : tr("Dodaj"),
    finishIcon: "alarm-clock-check",
    steps: [
      { id: "what", title: tr("Co"), render: stepWhat, validate: () => (draft.buttons.length || draft.notify.trim() ? true : tr("Wybierz przycisk albo wpisz powiadomienie")) },
      {
        id: "when",
        title: tr("Kiedy"),
        render: stepWhen,
        onEnter: paintPreview,
        validate: () => {
          const w = buildWhen();
          if (w.mode === "app" && !/^[a-z0-9][a-z0-9 ._+-]{0,63}$/.test(w.app)) return tr("Wpisz nazwę programu, np. code");
          if (w.mode === "weekly" && !w.days.length) return tr("Wybierz co najmniej jeden dzień tygodnia");
          if (w.mode === "once" && !nextRun(w)) return tr("Wybierz termin w przyszłości");
          return true;
        },
      },
      {
        id: "summary",
        title: tr("Podsumowanie"),
        render: () => summary,
        onEnter: paintSummary,
        extra: existing
          ? (ctx) => h("button", { class: "btn btn-ghost danger", type: "button", onClick: () => { removeSchedule(existing); ctx.dialog.close(); } }, icon("trash-2"), tr("Usuń"))
          : undefined,
      },
    ],
    onFinish: () => {
      const w = buildWhen();
      const out = { id: draft.id, name: draft.name.trim(), enabled: draft.enabled !== false, buttons: draft.buttons.slice(0, 10), when: w };
      if (draft.notify.trim()) out.notify = draft.notify.trim().slice(0, 200);
      upsertSchedule(out);
      if (draft.enabled === false) toast(tr("Zapisano jako wyłączoną"), { type: "ok", icon: "alarm-clock", detail: tr("Włączysz ją przełącznikiem na liście.") });
      else toast(existing ? tr("Zapisano automatyzację") : tr("Dodano automatyzację"), { type: "ok", icon: "alarm-clock-check", detail: isEvent(w) ? whenText(w) : nextText(w) });
      return true;
    },
  }).dialog;
}

export function removeSchedule(s) {
  const undo = deleteSchedule(s.id);
  toast(tr("Usunięto automatyzację"), { type: "info", icon: "trash-2", action: { label: tr("Cofnij"), onClick: undo } });
}
