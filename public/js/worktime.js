import { h, icon, haptic, setText, syncChildren, copyText, toYMD, pad2 } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { openDialog, confirmDialog } from "./ui/dialog.js";
import { openMenu } from "./ui/popover.js";
import { createSegmented } from "./ui/controls.js";
import { createDateField } from "./ui/datepicker.js";
import { minutesText } from "./action-types.js";
import { cascadeIn, expandBtn, sizeModes } from "./widget-kit.js";
import { actButton, ask, input, labelled, markWrong, offBox } from "./addon-kit.js";
import { tr } from "./i18n.js";

const live = () => state.live.worktime || { on: false, day: "", today: [] };
const timeOf = (ms) => minutesText(Math.floor(ms / 60e3));
const total = (list) => list.reduce((all, p) => all + p.ms, 0);

export const setWorktime = async (change) => Boolean(await ask("POST", "/worktime", change));

const PERIODS = [
  { value: "day", label: tr("Dziś") },
  { value: "week", label: tr("Tydzień") },
  { value: "month", label: tr("Miesiąc") },
  { value: "last", label: tr("Zeszły") },
];

function rangeOf(period, now = new Date()) {
  const day = (y, m, d) => toYMD(new Date(y, m, d));
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
  if (period === "week") return [day(y, m, d - ((now.getDay() + 6) % 7)), toYMD(now)];
  if (period === "month") return [day(y, m, 1), toYMD(now)];
  if (period === "last") return [day(y, m - 1, 1), day(y, m, 0)];
  return [toYMD(now), toYMD(now)];
}

export async function recentProjects() {
  const now = new Date();
  try {
    const { projects } = await api(`/worktime?from=${toYMD(new Date(now - 60 * 24 * 3600e3))}&to=${toYMD(now)}`);
    return projects.map((p) => p.name);
  } catch {
    return [];
  }
}

export const worktimeOff = () => offBox({ title: tr("Czas pracy jest wyłączony"), text: tr("Policzy, ile czasu poszło na każdy projekt: z sesji Claude i Codexa oraz z trybu skupienia. Zapis zostaje na tym komputerze."), turnOn: () => setWorktime({ on: true }) });

function readTime(text) {
  const m = /^\s*(\d{1,2})\s*(?::|h)\s*(\d{1,2})?\s*(?:min|m)?\s*$/i.exec(text) || /^\s*()(\d{1,4})\s*(?:min|m)?\s*$/i.exec(text);
  if (!m) return NaN;
  const minutes = Number(m[1] || 0) * 60 + Number(m[2] || 0);
  return (m[1] && Number(m[2] || 0) > 59) || minutes > 1440 ? NaN : minutes;
}
const typed = (ms) => `${Math.floor(ms / 3600e3)}:${pad2(Math.floor(ms / 60e3) % 60)}`;

function editDay({ project = "", days = {}, done }) {
  let day = toYMD(new Date());
  const name = input({ value: project, maxlength: "80", placeholder: tr("Np. nazwa klienta") });
  const time = input({ inputmode: "text", maxlength: "10", placeholder: "1:30" });
  const fill = () => (time.value = days[day] ? typed(days[day]) : "");
  fill();
  const date = createDateField({ value: day, label: tr("Dzień"), onChange: (v) => {
    day = v || toYMD(new Date());
    fill();
  } });
  const save = async () => {
    if (!project && !name.value.trim()) return markWrong(name);
    const minutes = readTime(time.value);
    if (!Number.isFinite(minutes)) {
      toast(tr("Wpisz czas, np. 1:30 albo 45"), { type: "err" });
      return markWrong(time);
    }
    if (!(await ask("POST", "/worktime/day", { project: project || name.value, day, minutes }))) return;
    dlg.close();
    done();
  };
  time.addEventListener("keydown", (e) => e.key === "Enter" && save());
  const dlg = openDialog({
    title: project ? tr("Popraw czas") : tr("Dodaj czas"),
    subtitle: project,
    icon: "hourglass",
    size: "sm",
    body: [!project && labelled(tr("Projekt"), name), h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Dzień") }), date.el), labelled(tr("Czas w tym dniu"), time, tr("Godziny i minuty, np. 1:30. Zero usuwa wpis."))].filter(Boolean),
    footer: [h("span", { class: "spacer" }), actButton("check", tr("Zapisz"), save, "btn-primary").el],
  });
}

function renameProject(project, done) {
  const name = input({ value: project, maxlength: "80" });
  const save = async () => {
    if (!name.value.trim()) return markWrong(name);
    if (!(await ask("POST", "/worktime/project", { from: project, to: name.value }))) return;
    dlg.close();
    done();
  };
  name.addEventListener("keydown", (e) => e.key === "Enter" && save());
  const dlg = openDialog({
    title: tr("Zmień nazwę projektu"),
    icon: "pencil",
    size: "sm",
    body: [labelled(tr("Nazwa"), name, tr("Wpisz nazwę innego projektu, żeby połączyć oba w jeden. Następne sesje też trafią pod nową nazwę."))],
    footer: [h("span", { class: "spacer" }), actButton("check", tr("Zapisz"), save, "btn-primary").el],
  });
}

async function removeProject(project, done) {
  const yes = await confirmDialog({ title: tr`Usunąć czas projektu ${project}?`, message: tr("Zniknie cały zapisany czas tego projektu, ze wszystkich dni. Tego nie da się cofnąć."), confirmText: tr("Usuń"), danger: true, iconName: "trash-2" });
  if (yes && (await ask("DELETE", "/worktime/project", { name: project }))) done();
}

function rowsOf(menu) {
  const rows = new Map();
  return (list, projects) => {
    const top = Math.max(1, ...projects.map((p) => p.ms));
    for (const name of [...rows.keys()]) if (!projects.some((p) => p.name === name)) rows.delete(name);
    const els = projects.map((p) => {
      let r = rows.get(p.name);
      if (!r) {
        const time = h("span", { class: "wt-time" });
        const fill = h("i");
        const more = menu && h("button", { class: "pj-btn fx", type: "button", "aria-label": tr`Więcej: ${p.name}`, onClick: () => openMenu(more, menu(r.p)) }, icon("ellipsis-vertical"));
        const dot = h("span", { class: "wt-now", role: "img", "aria-label": tr("liczy się teraz") });
        r = { el: h("div", { class: "pj-row wt-row w-row" }, ...[h("div", { class: "wt-main" }, h("div", { class: "wt-line" }, h("span", { class: "pj-name", text: p.name }), dot, time), h("span", { class: "wt-bar", "aria-hidden": "true" }, fill)), more].filter(Boolean)), time, fill, dot };
        rows.set(p.name, r);
      }
      r.p = p;
      setText(r.time, timeOf(p.ms));
      r.dot.hidden = !p.now;
      const scale = `scaleX(${(p.ms / top).toFixed(3)})`;
      if (r.fill.style.transform !== scale) r.fill.style.transform = scale;
      return r.el;
    });
    syncChildren(list, els);
    cascadeIn(els);
  };
}

export function openWorktime({ instant = false } = {}) {
  let period = "day";
  let projects = [];
  let turn = 0;
  const help = worktimeOff();
  const list = h("div", { class: "pj-window" });
  const sum = h("b", { class: "wt-total" });
  const head = h("div", { class: "wt-head" }, h("span", { class: "section-title", text: tr("Razem") }), sum);
  const empty = h("p", { class: "field-hint" });
  const note = h("p", { class: "field-hint", text: tr("Liczy się czas, gdy Claude albo Codex pracuje w folderze projektu i gdy trwa skupienie z wybranym projektem. Przerwy do 10 minut wliczają się w pracę, dwa projekty naraz liczą się osobno. To przybliżenie, każdy dzień możesz poprawić.") });
  const reload = () => load();
  const sync = rowsOf((p) => [
    { label: tr("Popraw czas"), iconNode: icon("hourglass"), onClick: () => editDay({ project: p.name, days: p.days, done: reload }) },
    { label: tr("Zmień nazwę albo połącz"), iconNode: icon("pencil"), onClick: () => renameProject(p.name, reload) },
    { label: tr("Usuń"), iconNode: icon("trash-2"), danger: true, onClick: () => removeProject(p.name, reload) },
  ]);
  const seg = createSegmented({ options: PERIODS, value: period, full: true, label: tr("Okres"), onChange: (v) => {
    period = v;
    load();
  } });
  const copy = actButton("copy", tr("Kopiuj"), async () => {
    const text = [...projects.map((p) => `${p.name}\t${typed(p.ms)}`), `${tr("Razem")}\t${typed(total(projects))}`].join("\n");
    if (await copyText(text)) toast(tr("Skopiowano"), { type: "ok", icon: "copy", detail: tr("Wklej do arkusza albo wiadomości") });
    else toast(tr("Nie udało się skopiować"), { type: "err" });
  });
  const add = actButton("plus", tr("Dodaj czas"), async () => editDay({ done: reload }));

  function paint() {
    const { on: active, today } = live();
    const running = new Set(today.filter((p) => p.now).map((p) => p.name));
    help.hidden = active;
    head.hidden = copy.el.hidden = !projects.length;
    empty.hidden = !active || projects.length > 0;
    setText(empty, period === "last" ? tr("W poprzednim miesiącu nic się nie zapisało.") : tr("Jeszcze nic nie policzone. Zacznij pracę z Claude albo skupienie z wybranym projektem."));
    setText(sum, timeOf(total(projects)));
    sync(list, projects.map((p) => ({ ...p, now: period !== "last" && running.has(p.name) })));
  }
  async function load() {
    const mine = ++turn;
    const [from, to] = rangeOf(period);
    try {
      const res = await api(`/worktime?from=${from}&to=${to}`);
      if (mine === turn) projects = res.projects;
    } catch (err) {
      if (!err.pin) toast(tr("Nie udało się wczytać czasu pracy"), { type: "err", detail: err.message });
    }
    if (mine === turn) paint();
  }
  const off = on("live:worktime", () => (paint(), load()));
  paint();
  load();
  return openDialog({
    title: tr("Czas pracy"),
    subtitle: tr("Ile czasu poszło na każdy projekt"),
    icon: "hourglass",
    size: "md",
    className: "dlg-worktime",
    instant,
    body: [help, seg.el, head, list, empty, note],
    footer: [add.el, h("span", { class: "spacer" }), copy.el],
    onClose: off,
  });
}

export function worktimeWidget() {
  const count = h("span", { class: "wt-sum" });
  const list = h("div", { class: "pj-list" });
  const emptyTitle = h("b");
  const emptyText = h("span");
  const turnOn = actButton("power", tr("Włącz"), () => setWorktime({ on: true })).el;
  const empty = h("div", { class: "pj-empty" }, icon("hourglass"), emptyTitle, emptyText, h("div", { class: "gh-empty-btn" }, turnOn));
  const miniN = h("b", { class: "gh-mini-n" });
  const miniText = h("span", { class: "pj-mini-l" });
  const mini = h("button", { class: "pj-mini gh-mini fx", type: "button", onClick: () => (haptic(8), openWorktime()) }, icon("hourglass"), miniN, miniText);
  const el = h("div", { class: "widget w-pj w-gh w-wt" }, h("div", { class: "pj-head" }, h("span", { class: "w-title" }, icon("hourglass"), tr("Czas pracy")), count, expandBtn(tr("Otwórz czas pracy"), () => openWorktime())), list, empty, mini);
  const sync = rowsOf();

  function paint() {
    const { on: active, today } = live();
    const sum = total(today);
    el.classList.toggle("is-empty", !today.length);
    sync(list, today);
    setText(emptyTitle, active ? tr("Dziś jeszcze nic") : tr("Czas pracy jest wyłączony"));
    setText(emptyText, active ? tr("Liczy się praca z Claude, Codexem i skupienie") : tr("Policzy, ile czasu idzie na każdy projekt"));
    turnOn.hidden = active;
    rollText(count, today.length ? timeOf(sum) : "");
    setText(miniN, today.length ? typed(sum) : "");
    setText(miniText, active ? tr("dzisiaj") : tr("wyłączony"));
    mini.setAttribute("aria-label", `${tr("Czas pracy")}: ${today.length ? `${timeOf(sum)} ` : ""}${miniText.textContent}`);
  }
  const offs = [on("live:worktime", paint), sizeModes(el, (w, hgt) => (w < 215 || hgt < 70 ? "mini" : hgt < 150 ? "bar" : "list"))];
  paint();
  return { el, destroy: () => offs.forEach((off) => off()) };
}
