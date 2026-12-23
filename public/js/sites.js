import { h, icon, swapIcon, haptic, setText, syncChildren, plural, timeAgo } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on } from "./state.js";
import { toast } from "./ui/toast.js";
import { openDialog, confirmDialog } from "./ui/dialog.js";
import { openMenu } from "./ui/popover.js";
import { createSelect } from "./ui/select.js";
import { cascadeIn, expandBtn, onTick, sizeModes } from "./widget-kit.js";
import { actButton, ask, hereLink, input, labelled, markWrong, offBox, openOnPc, part } from "./addon-kit.js";
import { hourOf } from "./calendar-next.js";
import { tr } from "./i18n.js";

const DAY = 24 * 3600e3;
const CERT_SOON = 14;
const HISTORY = 24;
const STATE_ICON = { ok: "circle-check", down: "circle-x", busy: "loader-circle" };
const EVERY = [
  { value: 0, label: tr("Tylko po kliknięciu"), desc: tr("Deckly nie sprawdza niczego sam"), icon: "pointer" },
  { value: 5, label: tr("Co 5 minut"), icon: "clock" },
  { value: 15, label: tr("Co 15 minut"), icon: "clock" },
  { value: 60, label: tr("Co godzinę"), icon: "clock" },
];

const live = () => state.live.sites || { on: false, every: 5, notify: true, max: 30, sites: [] };
const host = (url) => new URL(url).hostname.replace(/^www\./, "");
const nameOf = (s) => s.name || host(s.url);
const here = (ms) => ms - (state.live.clockOffset || 0);
const certDays = (s) => (s.cert ? Math.floor((here(s.cert) - Date.now()) / DAY) : Infinity);
const toneOf = (s) => (s.busy ? "run" : s.state === "down" ? "fail" : s.state === "ok" ? "ok" : "");
const rank = (s) => (s.state === "down" ? 0 : certDays(s) <= CERT_SOON ? 1 : 2);

export const setSites = async (change) => Boolean(await ask("POST", "/sites", change));

const PROBLEMS = {
  timeout: tr("nie odpowiada na czas"),
  dns: tr("adres nie istnieje w sieci"),
  cert: tr("zły certyfikat"),
  offline: tr("serwer nie przyjmuje połączeń"),
  loop: tr("przekierowuje w kółko"),
};
const problemText = (s) => (s.problem === "status" ? tr`błąd ${s.status}` : PROBLEMS[s.problem] || tr("nie działa"));

function certText(s) {
  const days = certDays(s);
  if (days > CERT_SOON) return "";
  if (days < 0) return tr("certyfikat wygasł");
  return days ? tr`certyfikat wygaśnie za ${days} ${plural(days, "dzień", "dni", "dni")}` : tr("certyfikat wygasa dzisiaj");
}

function subOf(s) {
  if (!s.state) return s.busy ? tr("sprawdzam…") : tr("jeszcze niesprawdzona");
  if (s.state === "down") return [problemText(s), tr`od ${sinceText(s.since)}`].join(" · ");
  return [certText(s) || tr("działa"), `${s.ms}\u00a0ms`].join(" · ");
}

function sinceText(at) {
  const d = new Date(here(at));
  return Date.now() - d < DAY && d.getDate() === new Date().getDate() ? hourOf(d) : timeAgo(+d);
}

export function sitesSummary(s = live()) {
  const down = s.sites.filter((x) => x.state === "down").length;
  const busy = s.sites.some((x) => x.busy);
  const ok = s.sites.filter((x) => x.state === "ok").length;
  if (down) return { n: down, tone: "fail", text: plural(down, "strona nie działa", "strony nie działają", "stron nie działa") };
  if (busy) return { n: 0, tone: "run", text: tr("sprawdzam…") };
  if (ok) return { n: ok, tone: "ok", text: plural(ok, "strona działa", "strony działają", "stron działa") };
  return { n: 0, tone: "", text: s.sites.length ? tr("dotknij, by sprawdzić") : tr("brak stron") };
}

export async function checkSites(id = "") {
  const res = await ask("POST", "/sites/check", { id }, tr("Nie udało się sprawdzić stron"));
  if (!res) return;
  if (res.noNet) return void toast(tr("Komputer nie ma internetu"), { type: "err", detail: tr("Wyniki stron zostają bez zmian.") });
  const list = res.sites.filter((s) => !id || s.id === id);
  const down = list.filter((s) => s.state === "down");
  haptic(down.length ? [40, 60, 40] : [8, 30, 8]);
  if (!down.length) return void toast(id ? tr`${nameOf(list[0])} działa` : tr("Wszystkie strony działają"), { type: "ok", icon: "globe", detail: id ? `${list[0].ms} ms` : undefined });
  toast(down.length === 1 ? tr`${nameOf(down[0])}: strona nie działa` : tr`Nie działa: ${down.map(nameOf).join(", ")}`, { type: "err", detail: down.length === 1 ? problemText(down[0]) : undefined });
}

function historyView() {
  const bars = Array.from({ length: HISTORY }, () => h("i"));
  const el = h("span", { class: "st-hist", role: "img" }, ...bars);
  return {
    el,
    paint(list = []) {
      const top = Math.max(400, ...list);
      const bad = list.filter((x) => x < 0).length;
      el.hidden = list.length < 2;
      el.setAttribute("aria-label", bad ? tr`Ostatnie sprawdzenia: ${list.length}, nieudane: ${bad}` : tr`Ostatnie sprawdzenia: ${list.length}, wszystkie udane`);
      bars.forEach((bar, i) => {
        const v = list[i - (HISTORY - list.length)];
        const next = v === undefined ? "" : v < 0 ? "bad" : "ok";
        if (bar.dataset.s !== next) bar.dataset.s = next;
        const scale = `scaleY(${v === undefined ? 0.12 : v < 0 ? 1 : (0.2 + 0.8 * (v / top)).toFixed(2)})`;
        if (bar.style.transform !== scale) bar.style.transform = scale;
      });
    },
  };
}

function editSite(site) {
  const url = input({ value: site.url, inputmode: "url", autocapitalize: "none", spellcheck: "false", maxlength: "500" });
  const name = input({ value: site.name, maxlength: "60", placeholder: host(site.url) });
  const save = async () => {
    if (!url.value.trim()) return markWrong(url);
    if (await ask("PUT", `/sites/list/${site.id}`, { url: url.value, name: name.value })) dlg.close();
  };
  for (const el of [url, name]) el.addEventListener("keydown", (e) => e.key === "Enter" && save());
  const dlg = openDialog({ title: tr("Edytuj stronę"), icon: "globe", size: "sm", body: [labelled(tr("Adres"), url), labelled(tr("Nazwa"), name)], footer: [h("span", { class: "spacer" }), actButton("check", tr("Zapisz"), save, "btn-primary").el] });
}

async function removeSite(site) {
  const yes = await confirmDialog({ title: tr`Usunąć ${nameOf(site)}?`, message: tr("Deckly przestanie ją sprawdzać. Sama strona zostaje bez zmian."), confirmText: tr("Usuń"), danger: true, iconName: "trash-2" });
  if (yes) await ask("DELETE", `/sites/list/${site.id}`);
}

function rowsOf({ full = false } = {}) {
  const rows = new Map();
  function row(s) {
    let r = rows.get(s.id);
    if (!r) {
      const ico = h("span", { class: "pj-ico gh-ico" }, icon("globe"));
      const name = h("span", { class: "pj-name" });
      const sub = h("span", { class: "pj-branch" });
      const hist = full ? historyView() : null;
      const main = h("button", { class: "pj-main", type: "button", onClick: () => openOnPc(nameOf(r.s), "globe", r.s.url) }, ico, h("span", { class: "pj-text" }, name, h("span", { class: "pj-sub" }, sub)), hist?.el, h("span", { class: "w-go", "aria-hidden": "true" }, icon("arrow-up-right")));
      const check = h("button", { class: "pj-btn fx", type: "button", "data-tip": tr("Sprawdź teraz"), onClick: (e) => (e.stopPropagation(), haptic(8), checkSites(r.s.id)) }, icon("refresh-cw"));
      const link = full ? hereLink() : null;
      const more = full && h("button", { class: "pj-btn fx", type: "button", onClick: () => openMenu(more, [{ label: tr("Edytuj"), iconNode: icon("pencil"), onClick: () => editSite(r.s) }, { label: tr("Usuń"), iconNode: icon("trash-2"), danger: true, onClick: () => removeSite(r.s) }]) }, icon("ellipsis-vertical"));
      r = { el: h("div", { class: "pj-row gh-row st-row w-row fx-card" }, ...[main, check, link, more].filter(Boolean)), main, check, link, more, ico, name, sub, hist };
      rows.set(s.id, r);
    }
    r.s = s;
    const title = nameOf(s);
    const text = subOf(s);
    const tone = toneOf(s);
    r.el.dataset.s = tone;
    r.el.toggleAttribute("data-warn", s.state === "ok" && Boolean(certText(s)));
    swapIcon(r.ico, s.busy ? STATE_ICON.busy : STATE_ICON[s.state] || "globe");
    setText(r.name, title);
    setText(r.sub, text);
    r.main.setAttribute("aria-label", tr`Otwórz na komputerze: ${title}, ${text}`);
    r.check.setAttribute("aria-label", tr`Sprawdź teraz: ${title}`);
    r.check.disabled = s.busy;
    r.link?.setAttribute("href", s.url);
    r.link?.setAttribute("aria-label", tr`Otwórz tutaj: ${title}`);
    r.more?.setAttribute?.("aria-label", tr`Więcej: ${title}`);
    r.hist?.paint(s.history);
    return r.el;
  }
  return (list, sites) => {
    for (const id of [...rows.keys()]) if (!sites.some((s) => s.id === id)) rows.delete(id);
    const els = [...sites].sort((a, b) => rank(a) - rank(b)).map(row);
    syncChildren(list, els);
    cascadeIn(els);
  };
}

export function everySelect() {
  const sel = createSelect({ label: tr("Kiedy sprawdzać"), value: live().every, options: EVERY, onChange: async (every) => (await setSites({ every })) || sel.set(live().every) });
  return { el: h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Kiedy sprawdzać") }), sel.el), paint: () => sel.value !== live().every && sel.set(live().every) };
}

export const sitesOff = () => offBox({ title: tr("Monitor stron jest wyłączony"), text: tr("Sprawdzi, czy strony Twoich klientów działają, i da znać na telefon, gdy któraś padnie albo kończy się jej certyfikat. Tylko otwiera strony, nigdzie się nie loguje."), turnOn: () => setSites({ on: true }) });

export function openSites({ instant = false } = {}) {
  const help = sitesOff();
  const list = h("div", { class: "pj-window" });
  const sync = rowsOf({ full: true });
  const noNet = h("p", { class: "field-hint", role: "status", text: tr("Komputer nie ma internetu, więc wyniki stron zostają bez zmian.") });
  const empty = h("p", { class: "field-hint", text: tr("Dodaj adres pierwszej strony. Deckly od razu ją sprawdzi.") });
  const url = input({ inputmode: "url", autocapitalize: "none", spellcheck: "false", maxlength: "500", placeholder: "example.com" });
  const name = input({ maxlength: "60", placeholder: tr("Np. nazwa klienta") });
  const add = async () => {
    if (!url.value.trim()) return markWrong(url);
    if (!(await ask("POST", "/sites/list", { url: url.value, name: name.value }, tr("Nie udało się dodać strony")))) return;
    url.value = name.value = "";
    url.focus();
  };
  for (const el of [url, name]) el.addEventListener("keydown", (e) => e.key === "Enter" && add());
  const form = part(tr("Dodaj stronę"), h("div", { class: "st-form" }, labelled(tr("Adres"), url), labelled(tr("Nazwa (opcjonalnie)"), name), actButton("plus", tr("Dodaj"), add).el));
  const every = everySelect();
  const when = h("span", { class: "gh-when" });
  const all = actButton("refresh-cw", tr("Sprawdź wszystkie"), () => checkSites(), "btn-primary");

  function paint() {
    const s = live();
    const last = Math.max(0, ...s.sites.map((x) => x.at || 0));
    help.hidden = s.on;
    list.hidden = !s.on || !s.sites.length;
    empty.hidden = !s.on || s.sites.length > 0;
    noNet.hidden = !s.noNet;
    form.hidden = !s.on || s.sites.length >= s.max;
    every.el.hidden = !s.on;
    every.paint();
    all.el.hidden = !s.on || !s.sites.length;
    sync(list, s.on ? s.sites : []);
    setText(when, s.on && last ? tr`Sprawdzono ${timeAgo(here(last))}` : "");
  }
  const offs = [on("live:sites", paint), onTick(paint)];
  paint();
  return openDialog({
    title: tr("Monitor stron"),
    subtitle: tr("Czy strony Twoich klientów działają"),
    icon: "globe",
    size: "md",
    className: "dlg-sites",
    instant,
    body: [help, noNet, empty, list, every.el, form],
    footer: [when, all.el],
    onClose: () => offs.forEach((off) => off()),
  });
}

export function sitesWidget() {
  const count = h("span", { class: "pj-count gh-count" });
  const list = h("div", { class: "pj-list" });
  const emptyTitle = h("b");
  const emptyText = h("span");
  const turnOn = actButton("power", tr("Włącz"), () => setSites({ on: true })).el;
  const addFirst = actButton("plus", tr("Dodaj stronę"), () => openSites()).el;
  const empty = h("div", { class: "pj-empty" }, icon("globe"), emptyTitle, emptyText, h("div", { class: "gh-empty-btn" }, turnOn, addFirst));
  const all = h("button", { class: "w-expand st-all", type: "button", "aria-label": tr("Sprawdź wszystkie strony"), "data-tip": tr("Sprawdź wszystkie"), onClick: (e) => (e.stopPropagation(), haptic(8), checkSites()) }, icon("refresh-cw"));
  const miniN = h("b", { class: "gh-mini-n" });
  const miniText = h("span", { class: "pj-mini-l" });
  const byHand = (s) => s.on && !s.every && s.sites.length > 0;
  const mini = h("button", { class: "pj-mini gh-mini fx", type: "button", onClick: () => (haptic(8), byHand(live()) ? checkSites() : openSites()) }, icon("globe"), miniN, miniText);
  const el = h("div", { class: "widget w-pj w-gh w-st" }, h("div", { class: "pj-head" }, h("span", { class: "w-title" }, icon("globe"), tr("Strony")), count, all, expandBtn(tr("Otwórz monitor stron"), () => openSites())), list, empty, mini);
  const sync = rowsOf();

  function paint() {
    const s = live();
    const sites = s.on ? s.sites : [];
    const sum = sitesSummary(s);
    el.classList.toggle("is-empty", !sites.length);
    sync(list, sites);
    setText(emptyTitle, s.on ? tr("Nie ma jeszcze stron") : tr("Monitor stron jest wyłączony"));
    setText(emptyText, s.on ? tr("Dodaj adres, a Deckly sprawdzi, czy działa") : tr("Sprawdza, czy strony klientów działają"));
    turnOn.hidden = s.on;
    addFirst.hidden = !s.on;
    all.hidden = !sites.length;
    all.disabled = sites.some((x) => x.busy);
    rollText(count, s.on && sum.tone === "fail" ? String(sum.n) : "");
    el.dataset.tone = s.on ? sum.tone : "";
    rollText(miniN, s.on && sum.n ? String(sum.n) : "");
    setText(miniText, s.on ? sum.text : tr("wyłączony"));
    mini.setAttribute("aria-label", `${byHand(s) ? tr("Sprawdź wszystkie strony") : tr("Monitor stron")}: ${s.on && sum.n ? `${sum.n} ` : ""}${miniText.textContent}`);
  }
  const offs = [on("live:sites", paint), sizeModes(el, (w, hgt) => (w < 215 || hgt < 70 ? "mini" : hgt < 150 ? "bar" : "list"))];
  paint();
  return { el, destroy: () => offs.forEach((off) => off()) };
}
