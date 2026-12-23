import { h, icon, swapIcon, haptic, setText, syncChildren, capFirst, plural } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on } from "./state.js";
import { openDialog, confirmDialog } from "./ui/dialog.js";
import { createSelect } from "./ui/select.js";
import { describeDate, dayDiff } from "./ui/datepicker.js";
import { cascadeIn, expandBtn, onTick, sizeModes } from "./widget-kit.js";
import { actButton, ask, hereLink, input, labelled, markWrong, offBox, openOnPc, part } from "./addon-kit.js";
import { calNow, hourOf, isNow, nextMeeting, whenText } from "./calendar-next.js";
import { tr } from "./i18n.js";

const SOON = 15 * 60e3;
const LEADS = [
  { value: 0, label: tr("Nie przypominaj"), icon: "bell-off" },
  { value: 5, label: tr("5 minut przed"), icon: "bell" },
  { value: 10, label: tr("10 minut przed"), icon: "bell" },
  { value: 15, label: tr("15 minut przed"), icon: "bell" },
];

const live = () => state.live.calendar || { on: false, lead: 5, max: 5, calendars: [], events: [] };
const dayOf = (ms) => new Date(ms - (state.live.clockOffset || 0));
const dayName = (ms) => {
  const d = dayOf(ms);
  const near = dayDiff(d);
  const { label } = describeDate(d);
  return near <= 0 ? tr("Dzisiaj") : near === 1 ? tr("Jutro") : capFirst(label);
};

export const setCalendar = async (change) => Boolean(await ask("POST", "/calendar", change));
export const joinMeeting = (link, title = "") => openOnPc(title || tr("Spotkanie"), "video", link);

const upcoming = (s = live()) => {
  const now = calNow();
  return s.on ? s.events.filter((e) => e.end > now) : [];
};

const PROBLEMS = {
  offline: tr("Nie udało się odświeżyć, pokazuję ostatni stan"),
  gone: tr("Ten adres już nie działa. Usuń kalendarz i dodaj nowy adres"),
  bad: tr("Pod tym adresem nie ma już kalendarza"),
};

function timeText(e) {
  if (e.allDay) return tr("cały dzień");
  if (isNow(e)) return whenText(e);
  return tr`${hourOf(e.start)} do ${hourOf(e.end)}`;
}

function rowsOf({ full = false } = {}) {
  const rows = new Map();
  function row(e, s) {
    let r = rows.get(e.id);
    if (!r) {
      const ico = h("span", { class: "pj-ico gh-ico" }, icon("calendar"));
      const name = h("span", { class: "pj-name" });
      const sub = h("span", { class: "pj-branch" });
      const join = h("button", { class: "btn btn-soft cl-join fx", type: "button", onClick: (ev) => (ev.stopPropagation(), haptic(10), joinMeeting(r.e.link, r.e.title)) }, icon("video"), h("span", { class: "btn-text", text: tr("Dołącz") }));
      const link = full ? hereLink() : null;
      r = { el: h("div", { class: "pj-row gh-row cl-row w-row" }, ...[h("div", { class: "pj-main" }, ico, h("span", { class: "pj-text" }, name, h("span", { class: "pj-sub" }, sub))), join, link].filter(Boolean)), join, link, ico, name, sub };
      rows.set(e.id, r);
    }
    r.e = e;
    const now = calNow();
    const soon = !e.allDay && e.start > now && e.start - now <= SOON;
    r.el.dataset.s = isNow(e, now) ? "run" : soon ? "soon" : "";
    r.el.style.setProperty("--cal", `var(--${e.color})`);
    r.el.style.setProperty("--text-cal", `var(--text-${e.color})`);
    swapIcon(r.ico, e.link ? "video" : e.allDay ? "calendar-days" : "calendar");
    setText(r.name, e.title);
    const day = full || dayDiff(dayOf(e.start)) <= 0 ? "" : dayName(e.start);
    const source = full && s.calendars.length > 1 ? s.calendars.find((c) => c.id === e.calendar)?.name : "";
    setText(r.sub, [day, soon ? `${whenText(e, now)}, ${hourOf(e.start)}` : timeText(e), e.where, source].filter(Boolean).join(" · "));
    r.join.hidden = !e.link;
    r.join.setAttribute("aria-label", tr`Dołącz na komputerze: ${e.title}`);
    if (r.link) {
      r.link.hidden = !e.link;
      if (e.link) r.link.setAttribute("href", e.link);
      r.link.setAttribute("aria-label", tr`Otwórz tutaj: ${e.title}`);
    }
    return r.el;
  }
  return {
    row,
    keep(events) {
      for (const id of [...rows.keys()]) if (!events.some((e) => e.id === id)) rows.delete(id);
    },
  };
}

export function leadSelect() {
  const sel = createSelect({ label: tr("Przypomnienie"), value: live().lead, options: LEADS, onChange: async (lead) => (await setCalendar({ lead })) || sel.set(live().lead, false) });
  return h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Przypomnienie o spotkaniu") }), sel.el, h("p", { class: "field-hint", text: tr("Przychodzi na komputer i na telefon, także w trakcie skupienia.") }));
}

export const calendarOff = () => offBox({ title: tr("Kalendarz jest wyłączony"), text: tr("Pokaże najbliższe spotkania z Google, Outlooka albo iCloud, przypomni o nich i jednym dotknięciem otworzy rozmowę. Bez logowania, wystarczy prywatny adres kalendarza."), turnOn: () => setCalendar({ on: true }) });

const GUIDE = [
  ["Google", tr("Na komputerze otwórz ustawienia kalendarza i w części „Integrowanie kalendarza” skopiuj „Tajny adres w formacie iCal”.")],
  ["Outlook", tr("W ustawieniach wejdź w Kalendarz i Kalendarze udostępnione, opublikuj kalendarz i skopiuj link ICS.")],
  ["iCloud", tr("W aplikacji Kalendarz włącz „Kalendarz publiczny” i skopiuj link.")],
];

export function openCalendar({ instant = false } = {}) {
  const help = calendarOff();
  const days = h("div", { class: "cl-days" });
  const empty = h("p", { class: "field-hint", text: tr("Przez najbliższy tydzień nic nie masz.") });
  const rows = rowsOf({ full: true });
  const groups = new Map();
  const list = h("div", { class: "pj-window" });
  const calendars = part(tr("Twoje kalendarze"), list);
  const url = input({ inputmode: "url", autocapitalize: "none", spellcheck: "false", maxlength: "2000", placeholder: "https://…/basic.ics" });
  const name = input({ maxlength: "60", placeholder: tr("Np. Praca") });
  const add = async () => {
    if (!url.value.trim()) return markWrong(url);
    if (!(await ask("POST", "/calendar/list", { url: url.value, name: name.value }, tr("Nie udało się dodać kalendarza")))) return;
    url.value = name.value = "";
    haptic([8, 30, 8]);
  };
  for (const el of [url, name]) el.addEventListener("keydown", (e) => e.key === "Enter" && add());
  const form = part(
    tr("Dodaj kalendarz"),
    h("dl", { class: "cl-guide" }, ...GUIDE.flatMap(([who, text]) => [h("dt", { text: who }), h("dd", { text })])),
    h("div", { class: "st-form" }, labelled(tr("Adres iCal"), url), labelled(tr("Nazwa (opcjonalnie)"), name), actButton("plus", tr("Dodaj"), add).el),
    h("p", { class: "field-hint", text: tr("Ten adres działa jak hasło: kto go zna, widzi Twoje spotkania. Zostaje tylko na tym komputerze i nie pokazuje się w panelu.") })
  );
  const lead = leadSelect();
  const refresh = actButton("refresh-cw", tr("Odśwież"), () => setCalendar({ refresh: true }));
  let shownCalendars = "";

  const remove = async (c) => {
    const yes = await confirmDialog({ title: tr`Usunąć kalendarz ${c.name}?`, message: tr("Zniknie z Deckly razem z zapisanym adresem. W Google czy Outlooku nic się nie zmieni."), confirmText: tr("Usuń"), danger: true, iconName: "trash-2" });
    if (yes) await ask("DELETE", `/calendar/list/${c.id}`);
  };
  const calRow = (c) =>
    h("div", { class: "pj-row cl-src", dataset: { bad: c.problem ? "1" : "" }, style: { "--cal": `var(--${c.color})`, "--text-cal": `var(--text-${c.color})` } },
      h("div", { class: "pj-main" }, h("span", { class: "pj-ico" }, icon("calendar-days")), h("span", { class: "pj-text" }, h("span", { class: "pj-name", text: c.name }), h("span", { class: "pj-sub" }, h("span", { class: "pj-branch", text: PROBLEMS[c.problem] || c.host })))),
      h("button", { class: "pj-btn fx", type: "button", "aria-label": tr`Usuń kalendarz: ${c.name}`, "data-tip": tr("Usuń"), onClick: () => remove(c) }, icon("trash-2")));

  function paint() {
    const s = live();
    const events = upcoming(s);
    help.hidden = s.on;
    days.hidden = !events.length;
    empty.hidden = !s.on || !s.calendars.length || events.length > 0;
    calendars.hidden = !s.on || !s.calendars.length;
    form.hidden = !s.on || s.calendars.length >= s.max;
    lead.hidden = refresh.el.hidden = !s.on || !s.calendars.length;
    const key = JSON.stringify(s.calendars);
    if (key !== shownCalendars) {
      shownCalendars = key;
      list.replaceChildren(...s.calendars.map(calRow));
    }
    rows.keep(events);
    const byDay = new Map();
    for (const e of events) {
      const title = dayName(e.start);
      byDay.set(title, [...(byDay.get(title) || []), rows.row(e, s)]);
    }
    for (const title of [...groups.keys()]) if (!byDay.has(title)) groups.delete(title);
    for (const [title, els] of byDay) {
      if (!groups.has(title)) {
        const box = h("div", { class: "pj-window" });
        groups.set(title, { box, el: part(title, box) });
      }
      syncChildren(groups.get(title).box, els);
      cascadeIn(els);
    }
    syncChildren(days, [...byDay.keys()].map((title) => groups.get(title).el));
  }
  const offs = [on("live:calendar", paint), onTick(paint)];
  paint();
  return openDialog({
    title: tr("Kalendarz"),
    subtitle: tr("Spotkania na najbliższy tydzień"),
    icon: "calendar-days",
    size: "md",
    className: "dlg-calendar",
    instant,
    body: [help, empty, days, calendars, form, lead],
    footer: [h("span", { class: "spacer" }), refresh.el],
    onClose: () => offs.forEach((off) => off()),
  });
}

export function calendarWidget() {
  const count = h("span", { class: "pj-count gh-count cl-count" });
  const list = h("div", { class: "pj-list" });
  const emptyTitle = h("b");
  const emptyText = h("span");
  const turnOn = actButton("power", tr("Włącz"), () => setCalendar({ on: true })).el;
  const addFirst = actButton("plus", tr("Dodaj kalendarz"), () => openCalendar()).el;
  const empty = h("div", { class: "pj-empty" }, icon("calendar-days"), emptyTitle, emptyText, h("div", { class: "gh-empty-btn" }, turnOn, addFirst));
  const miniWhen = h("b", { class: "gh-mini-n cl-mini-n" });
  const miniText = h("span", { class: "pj-mini-l" });
  const mini = h("button", { class: "pj-mini gh-mini fx", type: "button", onClick: () => (haptic(8), openCalendar()) }, icon("calendar-days"), miniWhen, miniText);
  const el = h("div", { class: "widget w-pj w-gh w-cl" }, h("div", { class: "pj-head" }, h("span", { class: "w-title" }, icon("calendar-days"), tr("Kalendarz")), count, expandBtn(tr("Otwórz kalendarz"), () => openCalendar())), list, empty, mini);
  const rows = rowsOf();

  function paint() {
    const s = live();
    const events = upcoming(s);
    const els = events.slice(0, 12).map((e) => rows.row(e, s));
    el.classList.toggle("is-empty", !events.length);
    rows.keep(events);
    syncChildren(list, els);
    cascadeIn(els);
    const none = !s.calendars.length;
    setText(emptyTitle, !s.on ? tr("Kalendarz jest wyłączony") : none ? tr("Nie ma jeszcze kalendarza") : tr("Wolne"));
    setText(emptyText, !s.on ? tr("Pokaże najbliższe spotkania i link do rozmowy") : none ? tr("Wklej adres z Google, Outlooka albo iCloud") : tr("Przez tydzień nic nie masz"));
    turnOn.hidden = s.on;
    addFirst.hidden = !s.on || !none;
    const today = events.filter((e) => dayDiff(dayOf(e.start)) <= 0).length;
    rollText(count, today ? String(today) : "");
    if (today) count.setAttribute("aria-label", tr`Dzisiaj: ${today} ${plural(today, "spotkanie", "spotkania", "spotkań")}`);
    else count.removeAttribute("aria-label");
    const next = nextMeeting();
    const near = next && dayDiff(dayOf(next.start)) <= 0;
    setText(miniWhen, near ? hourOf(next.start) : "");
    setText(miniText, near ? next.title : !s.on ? tr("wyłączony") : none ? tr("Kalendarz") : tr("dziś wolne"));
    mini.setAttribute("aria-label", `${tr("Kalendarz")}: ${near ? `${hourOf(next.start)} ` : ""}${miniText.textContent}`);
  }
  const offs = [on("live:calendar", paint), onTick(paint), sizeModes(el, (w, hgt) => (w < 215 || hgt < 70 ? "mini" : hgt < 150 ? "bar" : "list"))];
  paint();
  return { el, destroy: () => offs.forEach((off) => off()) };
}
