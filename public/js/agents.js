import { h, icon, setText, syncChildren, plural, timeUntil, timeAgo, haptic, formatUptime, capFirst, animate, flip, EASE } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on, emit, isGuest } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { openDialog } from "./ui/dialog.js";
import { createSegmented, toggleRow } from "./ui/controls.js";
import { setSetting } from "./mutations.js";
import { onTick, sizeModes, expandBtn, cascadeIn } from "./widget-kit.js";
import { tr, locale, trx } from "./i18n.js";
import { onMac, can } from "./platform.js";

const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const STATUS = {
  waiting: { label: tr("czeka na Ciebie"), cls: "is-wait" },
  busy: { label: tr("pracuje"), cls: "is-busy" },
  idle: { label: tr("gotowe"), cls: "is-idle" },
};
const STALE_MS = 30 * 60_000;
const ROW_GAP = 4;
const LIST_GAP = 8;

const AGENTS = {
  claude: {
    name: "Claude",
    open: tr("Claude: limity i sesje"),
    sub: tr("Limity i sesje Claude Code na komputerze"),
    sessions: tr("Sesje Claude Code"),
    missing: tr("Nie znaleziono Claude Code na komputerze"),
    start: tr("Brak otwartych sesji. Uruchom Claude Code w VS Code albo w terminalu."),
    files: tr("z plików Claude Code na komputerze"),
    work: tr("Gdzie pracował Claude Code, 7 dni"),
    stale: tr("Otwarta karta Claude Code bez ruchu. Zamknij ją w VS Code, jeśli już niepotrzebna"),
    bg: tr("Claude skończył odpowiedź i czeka na swoje zadania w tle"),
    setup: tr("Pokaż limity w panelu"),
    setupIcon: "gauge",
  },
  codex: {
    name: "Codex",
    open: tr("Codex: limity i sesje"),
    sub: tr("Limity ChatGPT i sesje Codexa na komputerze"),
    sessions: tr("Sesje Codexa"),
    missing: tr("Nie znaleziono Codexa na komputerze"),
    start: tr("Brak otwartych sesji. Uruchom Codex w VS Code, w aplikacji albo w terminalu."),
    files: tr("z plików Codexa na komputerze"),
    work: tr("Gdzie pracował Codex, 7 dni"),
    stale: tr("Otwarta sesja Codexa bez ruchu. Zamknij ją, jeśli już niepotrzebna"),
    bg: "",
    setup: tr("Włącz Codex"),
    setupIcon: "power",
  },
};

const EMPTY = { installed: false, on: false, sessions: [], counts: { busy: 0, waiting: 0, idle: 0 }, usage: null, tokens: null, account: "off", statusLine: "none" };
const snapOf = (id) => state.live[id] || EMPTY;
const isOff = (id, c) => id === "codex" && c.installed && !c.on;
export const agentTone = (pct, meter) => (pct >= (meter?.critical ?? 90) ? "var(--rose)" : pct >= (meter?.warning ?? 75) ? "var(--orange)" : "var(--agent)");

const HOUR = 3600e3;
const hoursOf = (w, long) => Math.round((w?.span || (long ? 168 : 5) * HOUR) / HOUR);
export function limitLabel(w, long) {
  const hrs = hoursOf(w, long);
  if (hrs === 5) return tr("5 godzin");
  if (hrs === 168) return tr("Tydzień");
  if (hrs >= 480) return tr("Miesiąc");
  const days = Math.round(hrs / 24);
  return hrs < 48 ? tr`${hrs} godz.` : `${days} ${plural(days, "dzień", "dni", "dni")}`;
}

function tokText(n) {
  const v = Math.max(0, Number(n) || 0);
  const f = (x, d) => (Math.round(x * 10 ** d) / 10 ** d).toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });
  if (v < 1000) return String(Math.round(v));
  if (v < 1e6) return tr`${f(v / 1e3, v < 1e4 ? 1 : 0)} tys.`;
  if (v < 1e9) return tr`${f(v / 1e6, v < 1e7 ? 1 : 0)} mln`;
  return tr`${f(v / 1e9, 1)} mld`;
}
const scopedName = (w) => (hoursOf(w, true) === 168 ? tr`${w.name}, tydzień` : w.name);
const secondLimit = (u) => (u?.five ? { name: limitLabel(u.five), w: u.five } : u?.scoped?.[0] ? { name: scopedName(u.scoped[0]), w: u.scoped[0] } : { name: tr("5 godzin"), w: null });
function resetWhen(ms, now = Date.now()) {
  const d = new Date(ms);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const day = (x) => new Date(x).toDateString();
  if (day(ms) === day(now)) return tr`dziś ${hm}`;
  if (day(ms) === day(now + 864e5)) return tr`jutro ${hm}`;
  return `${d.toLocaleDateString(locale(), { weekday: "short" })} ${d.getDate()} ${d.toLocaleDateString(locale(), { month: "short" }).replace(/\.$/, "")} ${hm}`;
}

function summary(c) {
  const parts = [];
  if (c.waiting) parts.push(`${c.waiting} ${plural(c.waiting, "czeka", "czekają", "czeka")}`);
  if (c.busy) parts.push(tr`${c.busy} w toku`);
  return parts.join(", ") || tr("nic nie robi");
}

function limitRow(name) {
  const pct = h("b", { class: "cl-pct" });
  const fill = h("i", { class: "cl-fill" });
  const reset = h("span", { class: "cl-reset" });
  const label = h("span", { class: "cl-lname", text: name });
  const el = h("div", { class: "cl-limit" }, label, h("span", { class: "cl-bar" }, fill), pct, reset);
  let last = -1;
  return {
    el,
    set(w, title, meter) {
      if (title) setText(label, title);
      el.classList.toggle("is-none", !w);
      if (!w) {
        setText(pct, "");
        setText(reset, "");
        fill.style.transform = "scaleX(0)";
        return;
      }
      if (w.pct !== last) {
        last = w.pct;
        rollText(pct, `${w.pct}%`);
        fill.style.transform = `scaleX(${Math.max(0.005, w.pct / 100)})`;
        el.style.setProperty("--sc", agentTone(w.pct, meter));
      }
      setText(reset, w.renewed ? tr("odnowiony") : w.resets ? tr`odnowa ${resetWhen(w.resets)}` : "");
      reset.dataset.tip = w.resets ? tr`Odnowi się ${timeUntil(w.resets)}` : "";
    },
  };
}

const keyOf = (s) => s.key ?? s.pid;

async function showSession(s) {
  haptic(10);
  try {
    const res = await api("/sys/act", { method: "POST", body: { id: `fly:${s.key ? "x" : "s"}:${keyOf(s)}` } });
    if (!LOCAL) toast(s.name, { type: "ok", icon: "app-window", detail: res.result });
  } catch (err) {
    if (!err.pin) toast(tr("Nie udało się przełączyć"), { type: "err", detail: err.message });
  }
}

function sessionRow(map, s, voice) {
  let r = map.get(keyOf(s));
  if (!r) {
    const dot = h("span", { class: "cl-dot", "aria-hidden": "true" });
    const name = h("span", { class: "cl-sname" });
    const sub = h("span", { class: "cl-ssub" });
    const st = h("span", { class: "cl-sstate" });
    const sheen = h("span", { class: "w-sheen", "aria-hidden": "true" });
    const inside = [dot, h("span", { class: "cl-stext" }, name, sub), st];
    const main = can("focus") ? h("button", { class: "cl-main", type: "button", onClick: () => showSession(r.s) }, inside) : h("div", { class: "cl-main" }, inside);
    r = { el: h("div", { class: "cl-session w-row fx-card", role: "listitem" }, sheen, main), main, name, sub, st, status: "" };
    map.set(keyOf(s), r);
  }
  r.s = s;
  const meta = STATUS[s.status] || STATUS.idle;
  if (r.status !== s.status) {
    for (const k of Object.values(STATUS)) r.el.classList.remove(k.cls);
    r.el.classList.add(meta.cls);
    if (s.status === "waiting" && (r.status || Date.now() - (s.statusAt || s.lastAt || 0) < 15000)) r.call = true;
    r.status = s.status;
  }
  const last = s.lastAt || 0;
  const stale = s.status === "idle" && last > 0 && Date.now() - last > STALE_MS;
  r.el.classList.toggle("is-stale", stale);
  setText(r.name, s.name);
  const when = s.status === "idle" && last ? tr`ostatnio ${timeAgo(last)}` : s.startedAt ? tr`od ${formatUptime(Math.max(0, (Date.now() - s.startedAt) / 1000))}` : "";
  setText(r.sub, [s.project || tr("bez folderu"), s.kind === "background" && tr("w tle"), when].filter(Boolean).join(" · "));
  const bg = s.bg > 0 ? tr`${s.bg} ${plural(s.bg, "zadanie", "zadania", "zadań")} w tle` : "";
  setText(r.st, s.status === "waiting" ? s.waiting || meta.label : stale ? tr("bezczynna") : bg || meta.label);
  r.main.dataset.tip = stale ? voice.stale : (bg && voice.bg) || (can("focus") ? tr("Pokaż okno tej sesji na komputerze") : "");
  return r.el;
}

function paintSessions(list, rows, sessions, voice) {
  const live = new Set(sessions.map(keyOf));
  for (const k of [...rows.keys()]) if (!live.has(k)) rows.delete(k);
  const els = sessions.map((s) => sessionRow(rows, s, voice));
  const moved = els.some((el, i) => list.children[i] !== el);
  const before = [...list.children].filter((el) => !el.hidden && el.offsetHeight);
  if (moved && before.length) flip(before, () => syncChildren(list, els), { duration: 460, easing: EASE.out });
  else syncChildren(list, els);
  cascadeIn(els);
  for (const s of sessions) {
    const r = rows.get(keyOf(s));
    if (!r.call) continue;
    r.call = false;
    callOut(r.el);
  }
}

function callOut(el) {
  const ring = h("span", { class: "cl-call", "aria-hidden": "true" });
  el.append(ring);
  const a = animate(ring, [{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { duration: 1500, delay: 260, easing: "ease-in-out" });
  Promise.resolve(a.finished).catch(() => {}).then(() => ring.remove());
}

const miniLimit = (u) => {
  if (u.five) return `${hoursOf(u.five)} h · ${u.five.pct}%`;
  return hoursOf(u.week, true) === 168 ? tr`tydz. · ${u.week.pct}%` : `${u.week.pct}%`;
};

export function agentWidget(id) {
  const voice = AGENTS[id];
  const open = () => openAgent(id);
  const count = h("span", { class: "cl-count" });
  const head = h("div", { class: "cl-head" }, h("span", { class: "w-title" }, icon("bot"), voice.name), count, expandBtn(voice.open, open));
  const five = limitRow(tr("5 godzin"));
  const week = limitRow(tr("Tydzień"));
  const limits = h("div", { class: "cl-limits" }, week.el, five.el);
  const setup = h("button", { class: "cl-nolimits fx", type: "button", onClick: open }, icon(voice.setupIcon), h("span", { text: voice.setup }));
  const list = h("div", { class: "cl-list", role: "list", "aria-label": voice.sessions });
  const empty = h("div", { class: "cl-empty" }, h("span", { text: tr("Brak otwartych sesji") }));
  const miniN = h("b", { class: "cl-mini-n" });
  const miniL = h("span", { class: "cl-mini-l" });
  const mini = h("button", { class: "cl-mini fx", type: "button", "aria-label": voice.open, onClick: open }, icon("bot"), miniN, miniL);
  const more = h("button", { class: "cl-more fx", type: "button", hidden: true, onClick: () => (haptic(6), open()) });
  const el = h("div", { class: "widget w-agent", "data-agent": id }, head, limits, setup, list, more, empty, mini);
  const rows = new Map();
  let listed = "";

  function fit() {
    const els = [...list.children];
    if (!els.length) more.hidden = true;
    if (!els.length || !list.clientHeight) return;
    const room = list.clientHeight + (more.hidden ? 0 : more.offsetHeight + LIST_GAP);
    els[0].hidden = false;
    const step = els[0].offsetHeight + ROW_GAP;
    let shown = els.length;
    more.hidden = els.length * step - ROW_GAP <= room;
    if (!more.hidden) shown = Math.max(0, Math.min(els.length - 1, Math.floor((room - more.offsetHeight - LIST_GAP + ROW_GAP) / step)));
    els.forEach((row, i) => (row.hidden = i >= shown));
    setText(more, shown ? tr`jeszcze ${els.length - shown}` : tr`Sesje: ${els.length}`);
    more.setAttribute("aria-label", `${more.textContent}. ${voice.open}`);
    more.classList.toggle("is-wait", snapOf(id).counts.waiting > shown);
  }

  function paint() {
    const c = snapOf(id);
    const off = isOff(id, c);
    const u = c.usage;
    const hasLimits = Boolean(u && (u.five || u.week));
    el.classList.toggle("has-limits", hasLimits);
    el.classList.toggle("wants-setup", off || (id === "claude" && c.installed && !hasLimits));
    const second = secondLimit(u);
    five.set(second.w, second.name, u?.meter);
    week.set(u?.week || null, limitLabel(u?.week, true), u?.meter);
    paintSessions(list, rows, c.sessions, voice);
    const now = c.sessions.map((s) => `${keyOf(s)}:${s.status}`).join();
    if (listed !== now) fit();
    listed = now;
    el.classList.toggle("is-empty", !c.sessions.length);
    setText(empty.firstChild, !c.installed ? voice.missing : off ? tr("Codex jest wyłączony w Deckly") : tr("Brak otwartych sesji"));
    const active = c.counts.busy + c.counts.waiting;
    rollText(count, active ? String(active) : "");
    count.classList.toggle("is-wait", c.counts.waiting > 0);
    count.dataset.tip = summary(c.counts);
    rollText(miniN, off ? "" : String(active));
    setText(miniL, off ? tr("wyłączony") : hasLimits ? miniLimit(u) : c.counts.waiting ? tr("czeka") : tr("w toku"));
    el.classList.toggle("is-waiting", c.counts.waiting > 0);
  }

  const stopModes = sizeModes(el, (w, hgt) => (w < 170 || hgt < 70 ? "mini" : hgt < 150 ? "bar" : "list"));
  const resized = new ResizeObserver(fit);
  resized.observe(list);
  const offs = [on(`live:${id}`, paint), onTick(() => el.isConnected && paint()), stopModes, () => resized.disconnect()];
  paint();
  return { el, destroy: () => offs.forEach((f) => f()) };
}

const tokStat = (name) => {
  const v = h("b", { class: "cl-tval" });
  const o = h("span", { class: "cl-tout" });
  const n = h("span", { class: "cl-tname", text: name });
  return { el: h("div", { class: "cl-tstat" }, n, v, o), v, o, n };
};

const card = (iconName, title, side, ...kids) => h("section", { class: "cl-card fx-card" }, h("header", { class: "cl-card-head" }, h("h3", {}, icon(iconName), title), side || null), ...kids);

function claudeParts(repaint) {
  const accountNote = h("p", { class: "cl-note" });
  const setupBtn = LOCAL
    ? h("button", { class: "btn btn-primary", type: "button", onClick: () => setupLimits(setupBtn) }, icon("gauge"), h("span", { text: tr("Pokaż limity") }))
    : null;
  const setup = h(
    "div",
    { class: "cl-setup" },
    h("p", { text: tr("Claude Code podaje zużycie limitów w swojej linii stanu. Włącz ją raz, a limity pojawią się tutaj i na pasku zadań po następnej wiadomości do Claude.") }),
    setupBtn || h("p", { class: "cl-note", text: tr("Włączysz to w oknie panelu na komputerze.") })
  );
  const other = h("p", { class: "cl-note", text: tr("Masz własną linię stanu w Claude Code. Panel pokaże limity, jeśli zapisuje dane do pliku usage-snapshot.json, tak jak skrypt statusline-usage.sh.") });

  async function setupLimits(btn) {
    btn.disabled = true;
    try {
      const res = await api("/claude/statusline", { method: "POST" });
      state.live.claude = { ...snapOf("claude"), statusLine: res.statusLine || "ours" };
      haptic(10);
      toast(tr("Linia stanu włączona"), { type: "ok", icon: "gauge", detail: tr("Limity pojawią się po następnej wiadomości do Claude.") });
      repaint();
    } catch (err) {
      if (!err.pin) toast(tr("Nie udało się"), { type: "err", detail: err.message });
    } finally {
      btn.disabled = false;
    }
  }

  const sourceCard = onMac
    ? null
    : card(
        "gauge",
        tr("Źródło limitów"),
        null,
        toggleRow({
          title: tr("Limity z konta Claude"),
          desc: tr("Plan, limit modelu i podział limitu prosto z konta. Deckly użyje logowania Claude Code z tego komputera i zapyta serwer Anthropic najwyżej co 5 minut. To nieoficjalny sposób, może kiedyś przestać działać. Bez tego limity idą z linii stanu."),
          iconName: "key-round",
          checked: state.config?.settings?.claude?.account === true,
          onChange: (v) => setSetting("claude", { ...state.config.settings.claude, account: v }),
        }).el
      );
  const phoneCard = card(
    "smartphone",
    tr("Z telefonu"),
    null,
    h("p", { text: tr("Odpowiadanie, zgody, zmiana modelu i wysyłanie zdjęć do sesji działają w aplikacji Claude na telefonie przez Remote Control. Panel pokazuje stan i daje znać, gdy Claude czeka.") }),
    h(
      "ol",
      { class: "cl-steps" },
      h("li", {}, ...trx("Na komputerze w Claude Code wpisz {0} i włącz {1}.", h("code", { text: "/config" }), h("b", { text: "Enable Remote Control for all sessions" }))),
      h("li", {}, ...trx("Na telefonie otwórz aplikację Claude, wejdź w {0} i wybierz sesję.", h("b", { text: "Code" }))),
      h("li", {}, tr("Gdy Claude czeka na zgodę, aplikacja na telefonie wyśle powiadomienie. Zezwól na nie przy pierwszym uruchomieniu."))
    ),
    toggleRow({
      title: tr("Powiadomienia w panelu"),
      desc: tr("Gdy sesja czeka na Ciebie albo skończyła pracę"),
      iconName: "bell",
      checked: state.config?.settings?.claude?.notify !== false,
      onChange: (v) => setSetting("claude", { ...state.config.settings.claude, notify: v }),
    }).el
  );

  return {
    top: [accountNote, setup, other],
    bottom: [sourceCard, phoneCard],
    paint(c, has) {
      const acc = c.account;
      const note = has ? "" : acc === "expired" ? tr("Logowanie Claude Code wygasło. Limity wrócą, gdy Claude Code odświeży je sam przy następnej wiadomości.") : acc === "denied" || acc === "error" ? tr("Nie udało się odczytać limitów z konta. Spróbuję ponownie za kilka minut.") : acc === "idle" ? tr("Odczytuję limity z konta Claude…") : "";
      setText(accountNote, note);
      accountNote.hidden = !note;
      setup.hidden = has || Boolean(note) || c.statusLine === "other" || !c.installed;
      other.hidden = has || Boolean(note) || c.statusLine !== "other";
    },
  };
}

async function saveCodex(patch) {
  const { ok, ...snap } = await api("/codex", { method: "POST", body: patch });
  state.live.codex = snap;
  emit("live:codex");
  return ok;
}

function codexParts() {
  const send = async (patch, undo) => {
    try {
      await saveCodex(patch);
      return true;
    } catch (err) {
      undo?.();
      if (!err.pin) toast(tr("Nie udało się"), { type: "err", detail: err.message });
      return false;
    }
  };
  const enable = h("button", { class: "btn btn-primary", type: "button" }, icon("power"), h("span", { text: tr("Włącz Codex") }));
  enable.addEventListener("click", async () => {
    enable.disabled = true;
    if (await send({ on: true })) {
      haptic(10);
      toast(tr("Codex włączony"), { type: "ok", icon: "bot", detail: snapOf("claude").installed && !onMac ? tr("Dwuklik na wskaźniku Claude na pasku zadań albo 5 sekund z myszą na nim przełącza na Codex i z powrotem.") : "" });
    }
    enable.disabled = false;
  });
  const setup = h(
    "div",
    { class: "cl-setup" },
    h("p", { text: tr("Deckly pokaże limity ChatGPT, tokeny i sesje Codexa, tak jak dla Claude. Wszystko bierze z plików, które Codex zapisuje na tym komputerze. Nie potrzebuje hasła ani klucza i nie łączy się z OpenAI.") }),
    enable
  );
  const note = h("p", { class: "cl-note", text: tr("Codex zapisuje limity po każdej odpowiedzi, więc pojawią się po następnej wiadomości. Przy kluczu API limitów nie ma.") });
  const onRow = toggleRow({
    title: tr("Codex w Deckly"),
    desc: tr("Limity, tokeny i sesje z plików Codexa. Wyłączenie usuwa to, co Deckly z nich policzył."),
    iconName: "power",
    checked: true,
    onChange: (v) => send({ on: v }, () => onRow.set(!v, false)),
  });
  const notifyRow = toggleRow({
    title: tr("Powiadomienia"),
    desc: tr("Gdy Codex czeka na Ciebie albo skończył pracę"),
    iconName: "bell",
    checked: state.config?.settings?.codex?.notify !== false,
    onChange: (v) => send({ notify: v }, () => notifyRow.set(!v, false)),
  });
  const options = card("sliders-horizontal", tr("Ustawienia"), null, onRow.el, notifyRow.el);

  return {
    top: [setup, note],
    bottom: [options],
    paint(c, has) {
      setup.hidden = !isOff("codex", c);
      note.hidden = has || !c.on;
      options.hidden = !c.on;
      if (c.on && !onRow.checked) onRow.set(true, false);
    },
  };
}

function agentView(id) {
  const voice = AGENTS[id];
  const five = limitRow(tr("5 godzin"));
  const week = limitRow(tr("Tydzień"));
  const scoped = limitRow("");
  const meta = h("span", { class: "cl-model" });
  const shares = h("div", { class: "cl-shares", role: "list", "aria-label": tr("Gdzie poszedł limit tygodnia") });
  const sharesCap = h("span", { class: "cl-shares-cap" });
  const sharesBox = h("div", { class: "cl-shares-box" }, sharesCap, shares);
  const limitsCard = card("gauge", tr("Limity"), meta, week.el, five.el, scoped.el, sharesBox);

  const tToday = tokStat(tr("Dziś"));
  const tFive = tokStat(tr("5 godzin"));
  const tWeek = tokStat(tr("7 dni"));
  const tMonth = tokStat(tr("Ten miesiąc"));
  const models = h("div", { class: "cl-models", role: "list", "aria-label": tr("Najczęstsze modele") });
  const modelRows = new Map();
  const tokensCard = card("activity", tr("Tokeny"), h("span", { class: "cl-model", text: voice.files }), h("div", { class: "cl-tstats" }, tToday.el, tFive.el, tWeek.el, tMonth.el), models);
  const modelRow = (m) => {
    let r = modelRows.get(m.name);
    if (!r) {
      const fill = h("i", { class: "cl-fill" });
      const pct = h("b", { class: "cl-pct" });
      r = { el: h("div", { class: "cl-limit cl-mrow", role: "listitem" }, h("span", { class: "cl-lname", text: m.name }), h("span", { class: "cl-bar" }, fill), pct), fill, pct };
      modelRows.set(m.name, r);
    }
    rollText(r.pct, `${m.pct}%`);
    r.fill.style.transform = `scaleX(${Math.max(0.005, m.pct / 100)})`;
    return r.el;
  };
  const shareRows = new Map();
  const shareRow = (s) => {
    let r = shareRows.get(s.key || s.name);
    if (!r) {
      const b = h("b");
      r = { el: h("span", { class: `cl-share${s.code ? " is-code" : ""}`, role: "listitem" }, b, ` ${s.name}`), b };
      shareRows.set(s.key || s.name, r);
    }
    setText(r.b, `${s.pct}%`);
    return r.el;
  };

  const rows = new Map();
  const list = h("div", { class: "cl-list", role: "list", "aria-label": voice.sessions });
  const sum = h("span", { class: "cl-sum" });
  const empty = h("p", { class: "cl-note cl-list-empty", text: voice.start });
  const sessionsCard = card("bot", tr("Sesje na komputerze"), sum, list, empty);

  const parts = (id === "codex" ? codexParts : claudeParts)(() => paint());
  const el = h("div", { class: "cl-host", "data-agent": id }, ...[limitsCard, ...parts.top, tokensCard, sessionsCard, ...parts.bottom].filter(Boolean));

  function paint() {
    const c = snapOf(id);
    const u = c.usage;
    const has = Boolean(u && (u.five || u.week));
    five.set(u?.five || null, limitLabel(u?.five), u?.meter);
    week.set(u?.week || null, limitLabel(u?.week, true), u?.meter);
    const sc = u?.scoped?.[0];
    scoped.set(sc || null, sc ? scopedName(sc) : "", u?.meter);
    const where = c.where;
    syncChildren(shares, (where?.rows || []).map(shareRow));
    sharesBox.hidden = !where?.rows?.length;
    if (where) {
      setText(sharesCap, where.basis === "account" ? tr("Gdzie poszedł limit tygodnia") : voice.work);
      sharesCap.dataset.tip = where.basis === "account" && where.cc !== null ? tr`Konto liczy VS Code, aplikację i terminal razem jako Claude Code (${where.cc}%). Podział z plików na komputerze` : tr("Udział w pracy z plików na komputerze");
    }
    limitsCard.hidden = !has;
    setText(meta, [u?.plan && tr`Plan ${u.plan}`, u?.model, Number.isFinite(u?.credits) && tr`kredyty: ${u.credits.toLocaleString(locale())}`, u?.at && tr`odczyt ${timeAgo(u.at)}`].filter(Boolean).join(" · "));
    const tk = c.tokens;
    tokensCard.hidden = !tk;
    if (tk) {
      for (const [st, v] of [[tToday, tk.today], [tFive, tk.five], [tWeek, tk.week], [tMonth, tk.month]]) {
        rollText(st.v, tokText(v?.total));
        setText(st.o, tr`wyjście ${tokText(v?.out)}`);
      }
      tMonth.el.hidden = !tk.month;
      if (tk.month) {
        setText(tMonth.n, capFirst(new Date(tk.month.start || Date.now()).toLocaleDateString(locale(), { month: "long" })));
        tMonth.el.dataset.tip = tr`${tk.month.days || 0} ${plural(tk.month.days || 0, "dzień", "dni", "dni")} z pracą w tym miesiącu`;
      }
      syncChildren(models, (tk.models || []).map(modelRow));
    }
    paintSessions(list, rows, c.sessions, voice);
    sessionsCard.hidden = isOff(id, c);
    empty.hidden = c.sessions.length > 0;
    setText(sum, c.sessions.length ? summary(c.counts) : "");
    parts.paint(c, has);
  }

  return { el, paint };
}

let opened = null;

export function openAgent(id = "claude") {
  if (isGuest()) return null;
  const ids = Object.keys(AGENTS).filter((k) => snapOf(k).installed);
  const want = ids.includes(id) || !ids.length ? id : ids[0];
  if (opened) {
    opened.show(want);
    return opened.ctrl;
  }
  const views = {};
  const viewOf = (k) => (views[k] ||= agentView(k));
  const load = (k) =>
    api(`/${k}`).then(({ ok, ...c }) => {
      state.live[k] = c;
      emit(`live:${k}`);
      return ok;
    }, () => {});
  let current = want;
  const slot = h("div", { class: "cl-slot" }, viewOf(want).el);
  const seg =
    ids.length > 1
      ? createSegmented({ full: true, label: tr("Asystent"), value: want, options: ids.map((k) => ({ value: k, label: k === "codex" ? "Codex (ChatGPT)" : AGENTS[k].name })), onChange: (k) => show(k, true) })
      : null;

  function show(k, fromSeg = false) {
    if (k === current) return;
    const dir = ids.indexOf(k) > ids.indexOf(current) ? 1 : -1;
    current = k;
    if (!fromSeg) seg?.set(k, false);
    const v = viewOf(k);
    v.paint();
    slot.replaceChildren(v.el);
    ctrl.setTitle(AGENTS[k].name, AGENTS[k].sub);
    slot.closest(".dlg-body")?.scrollTo({ top: 0 });
    animate(slot, [{ opacity: 0, transform: `translateX(${dir * 32}px)` }, { opacity: 1, transform: "none" }], { duration: 300 });
    load(k);
  }

  const paint = () => views[current].paint();
  const ctrl = openDialog({
    title: AGENTS[want].name,
    subtitle: AGENTS[want].sub,
    icon: "bot",
    size: "lg",
    className: `agent-dlg${seg ? " has-switch" : ""}`,
    body: [seg?.el, slot].filter(Boolean),
    onClose: () => {
      offs.forEach((f) => f());
      opened = null;
    },
  });
  const offs = [...Object.keys(AGENTS).map((k) => on(`live:${k}`, () => k === current && paint())), onTick(paint)];
  opened = { ctrl, show };
  paint();
  load(want);
  return ctrl;
}
