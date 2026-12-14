import { h, icon, setText, syncChildren, plural, timeUntil, timeAgo, haptic, formatUptime, capFirst } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on, isGuest } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { openDialog } from "./ui/dialog.js";
import { toggleRow } from "./ui/controls.js";
import { setSetting } from "./mutations.js";
import { onTick, sizeModes, expandBtn, cascadeIn } from "./widget-kit.js";

const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const STATUS = {
  waiting: { label: "czeka na Ciebie", cls: "is-wait" },
  busy: { label: "pracuje", cls: "is-busy" },
  idle: { label: "gotowe", cls: "is-idle" },
};
const STALE_MS = 30 * 60_000;

const snap = () => state.live.claude || { installed: false, sessions: [], counts: { busy: 0, waiting: 0, idle: 0 }, usage: null, tokens: null, account: "off", statusLine: "none" };
const tone = (pct, m = snap().usage?.meter) => (pct >= (m?.critical ?? 90) ? "var(--rose)" : pct >= (m?.warning ?? 75) ? "var(--orange)" : "var(--claude)");
export function tokText(n) {
  const v = Math.max(0, Number(n) || 0);
  const f = (x, d) => (Math.round(x * 10 ** d) / 10 ** d).toLocaleString("pl-PL", { minimumFractionDigits: d, maximumFractionDigits: d });
  if (v < 1000) return String(Math.round(v));
  if (v < 1e6) return `${f(v / 1e3, v < 1e4 ? 1 : 0)} tys.`;
  if (v < 1e9) return `${f(v / 1e6, v < 1e7 ? 1 : 0)} mln`;
  return `${f(v / 1e9, 1)} mld`;
}
const secondLimit = (u) => (u?.five ? { name: "5 godzin", w: u.five } : u?.scoped?.[0] ? { name: `${u.scoped[0].name}, tydzień`, w: u.scoped[0] } : { name: "5 godzin", w: null });
function resetWhen(ms, now = Date.now()) {
  const d = new Date(ms);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const day = (x) => new Date(x).toDateString();
  if (day(ms) === day(now)) return `dziś ${hm}`;
  if (day(ms) === day(now + 864e5)) return `jutro ${hm}`;
  return `${d.toLocaleDateString("pl-PL", { weekday: "short" })} ${d.getDate()} ${d.toLocaleDateString("pl-PL", { month: "short" }).replace(/\.$/, "")} ${hm}`;
}

export function claudeSummary(c = snap().counts) {
  const parts = [];
  if (c.waiting) parts.push(`${c.waiting} ${plural(c.waiting, "czeka", "czekają", "czeka")}`);
  if (c.busy) parts.push(`${c.busy} w toku`);
  return parts.join(", ") || "nic nie robi";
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
    set(w, title) {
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
        el.style.setProperty("--sc", tone(w.pct));
      }
      setText(reset, w.renewed ? "odnowiony" : w.resets ? `odnowa ${resetWhen(w.resets)}` : "");
      reset.dataset.tip = w.resets ? `Odnowi się ${timeUntil(w.resets)}` : "";
    },
  };
}

function sessionRow(map, s) {
  let r = map.get(s.pid);
  if (!r) {
    const dot = h("span", { class: "cl-dot", "aria-hidden": "true" });
    const name = h("span", { class: "cl-sname" });
    const sub = h("span", { class: "cl-ssub" });
    const st = h("span", { class: "cl-sstate" });
    const sheen = h("span", { class: "w-sheen", "aria-hidden": "true" });
    r = { el: h("div", { class: "cl-session w-row fx-card", role: "listitem" }, sheen, dot, h("span", { class: "cl-stext" }, name, sub), st), name, sub, st, status: "" };
    map.set(s.pid, r);
  }
  const meta = STATUS[s.status] || STATUS.idle;
  if (r.status !== s.status) {
    for (const k of Object.values(STATUS)) r.el.classList.remove(k.cls);
    r.el.classList.add(meta.cls);
    r.status = s.status;
  }
  const last = s.lastAt || 0;
  const stale = s.status === "idle" && last > 0 && Date.now() - last > STALE_MS;
  r.el.classList.toggle("is-stale", stale);
  setText(r.name, s.name);
  const when = s.status === "idle" && last ? ` · ostatnio ${timeAgo(last)}` : s.startedAt ? ` · od ${formatUptime(Math.max(0, (Date.now() - s.startedAt) / 1000))}` : "";
  setText(r.sub, `${s.project || "bez folderu"}${s.kind === "background" ? " · w tle" : ""}${when}`);
  const bg = s.bg > 0 ? `${s.bg} ${plural(s.bg, "zadanie", "zadania", "zadań")} w tle` : "";
  setText(r.st, s.status === "waiting" ? s.waiting || meta.label : stale ? "bezczynna" : bg || meta.label);
  r.el.dataset.tip = stale ? "Otwarta karta Claude Code bez ruchu. Zamknij ją w VS Code, jeśli już niepotrzebna" : bg ? "Claude skończył odpowiedź i czeka na swoje zadania w tle" : "";
  return r.el;
}

export function claudeWidget() {
  const count = h("span", { class: "cl-count" });
  const head = h("div", { class: "cl-head" }, h("span", { class: "w-title" }, icon("bot"), "Claude"), count, expandBtn("Claude: limity i sesje", () => openClaude()));
  const five = limitRow("5 godzin");
  const week = limitRow("Tydzień");
  const limits = h("div", { class: "cl-limits" }, week.el, five.el);
  const noLimits = h("button", { class: "cl-nolimits fx", type: "button", onClick: () => openClaude() }, icon("gauge"), h("span", { text: "Pokaż limity w panelu" }));
  const list = h("div", { class: "cl-list", role: "list", "aria-label": "Sesje Claude Code" });
  const empty = h("div", { class: "cl-empty" }, h("span", { text: "Brak otwartych sesji" }));
  const miniN = h("b", { class: "cl-mini-n" });
  const miniL = h("span", { class: "cl-mini-l" });
  const mini = h("button", { class: "cl-mini fx", type: "button", "aria-label": "Claude: limity i sesje", onClick: () => openClaude() }, icon("bot"), miniN, miniL);
  const el = h("div", { class: "widget w-claude" }, head, limits, noLimits, list, empty, mini);
  const rows = new Map();

  function paint() {
    const c = snap();
    el.classList.toggle("is-missing", !c.installed);
    const u = c.usage;
    const hasLimits = Boolean(u && (u.five || u.week));
    el.classList.toggle("has-limits", hasLimits);
    const second = secondLimit(u);
    five.set(second.w, second.name);
    week.set(u?.week || null);
    for (const k of [...rows.keys()]) if (!c.sessions.some((s) => s.pid === k)) rows.delete(k);
    const els = c.sessions.map((s) => sessionRow(rows, s));
    syncChildren(list, els);
    cascadeIn(els);
    el.classList.toggle("is-empty", !c.sessions.length);
    setText(empty.firstChild, c.installed ? "Brak otwartych sesji" : "Nie znaleziono Claude Code na komputerze");
    const active = c.counts.busy + c.counts.waiting;
    rollText(count, active ? String(active) : "");
    count.classList.toggle("is-wait", c.counts.waiting > 0);
    count.dataset.tip = claudeSummary(c.counts);
    rollText(miniN, String(active));
    setText(miniL, hasLimits ? (u.five ? `5 h · ${u.five.pct}%` : `tydz. · ${u.week.pct}%`) : c.counts.waiting ? "czeka" : "w toku");
    el.classList.toggle("is-waiting", c.counts.waiting > 0);
  }

  const stopModes = sizeModes(el, (w, hgt) => (w < 170 || hgt < 70 ? "mini" : hgt < 150 ? "bar" : "list"));
  const offs = [on("live:claude", paint), onTick(() => el.isConnected && paint()), stopModes];
  paint();
  return { el, destroy: () => offs.forEach((f) => f()) };
}

let openCtrl = null;

export function openClaude() {
  if (isGuest()) return;
  if (openCtrl) return openCtrl;
  const five = limitRow("5 godzin");
  const week = limitRow("Tydzień");
  const scoped = limitRow("");
  const model = h("span", { class: "cl-model" });
  const shares = h("div", { class: "cl-shares", role: "list", "aria-label": "Gdzie poszedł limit tygodnia" });
  const sharesCap = h("span", { class: "cl-shares-cap", text: "Gdzie poszedł limit tygodnia" });
  const sharesBox = h("div", { class: "cl-shares-box" }, sharesCap, shares);
  const limitsCard = h("section", { class: "cl-card fx-card" }, h("header", { class: "cl-card-head" }, h("h3", {}, icon("gauge"), "Limity"), model), week.el, five.el, scoped.el, sharesBox);

  const tokStat = (name) => {
    const v = h("b", { class: "cl-tval" });
    const o = h("span", { class: "cl-tout" });
    const n = h("span", { class: "cl-tname", text: name });
    return { el: h("div", { class: "cl-tstat" }, n, v, o), v, o, n };
  };
  const tToday = tokStat("Dziś");
  const tFive = tokStat("5 godzin");
  const tWeek = tokStat("7 dni");
  const tMonth = tokStat("Ten miesiąc");
  const models = h("div", { class: "cl-models", role: "list", "aria-label": "Najczęstsze modele" });
  const modelRows = new Map();
  const tokensCard = h(
    "section",
    { class: "cl-card fx-card" },
    h("header", { class: "cl-card-head" }, h("h3", {}, icon("activity"), "Tokeny"), h("span", { class: "cl-model", text: "z plików Claude Code na komputerze" })),
    h("div", { class: "cl-tstats" }, tToday.el, tFive.el, tWeek.el, tMonth.el),
    models
  );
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
  const accountNote = h("p", { class: "cl-note" });

  const setupBtn = LOCAL
    ? h("button", { class: "btn btn-primary", type: "button", onClick: () => setupLimits(setupBtn) }, icon("gauge"), h("span", { text: "Pokaż limity" }))
    : null;
  const setup = h(
    "div",
    { class: "cl-setup" },
    h("p", { text: "Claude Code podaje zużycie limitów w swojej linii stanu. Włącz ją raz, a limity pojawią się tutaj i na pasku zadań po następnej wiadomości do Claude." }),
    setupBtn || h("p", { class: "cl-note", text: "Włączysz to w oknie panelu na komputerze." })
  );
  const other = h("p", { class: "cl-note", text: "Masz własną linię stanu w Claude Code. Panel pokaże limity, jeśli zapisuje dane do pliku usage-snapshot.json, tak jak skrypt statusline-usage.sh." });

  const rows = new Map();
  const list = h("div", { class: "cl-list", role: "list", "aria-label": "Sesje Claude Code" });
  const sum = h("span", { class: "cl-sum" });
  const empty = h("p", { class: "cl-note cl-list-empty", text: "Brak otwartych sesji. Uruchom Claude Code w VS Code albo w terminalu." });
  const sessionsCard = h("section", { class: "cl-card fx-card" }, h("header", { class: "cl-card-head" }, h("h3", {}, icon("bot"), "Sesje na komputerze"), sum), list, empty);

  const phoneCard = h(
    "section",
    { class: "cl-card fx-card" },
    h("header", { class: "cl-card-head" }, h("h3", {}, icon("smartphone"), "Z telefonu")),
    h("p", { text: "Odpowiadanie, zgody, zmiana modelu i wysyłanie zdjęć do sesji działają w aplikacji Claude na telefonie przez Remote Control. Panel pokazuje stan i daje znać, gdy Claude czeka." }),
    h(
      "ol",
      { class: "cl-steps" },
      h("li", {}, "Na komputerze w Claude Code wpisz ", h("code", { text: "/config" }), " i włącz ", h("b", { text: "Enable Remote Control for all sessions" }), "."),
      h("li", {}, "Na telefonie otwórz aplikację Claude, wejdź w ", h("b", { text: "Code" }), " i wybierz sesję."),
      h("li", {}, "Gdy Claude czeka na zgodę, aplikacja na telefonie wyśle powiadomienie. Zezwól na nie przy pierwszym uruchomieniu.")
    ),
    toggleRow({
      title: "Powiadomienia w panelu",
      desc: "Gdy sesja czeka na Ciebie albo skończyła pracę",
      iconName: "bell",
      checked: state.config?.settings?.claude?.notify !== false,
      onChange: (v) => setSetting("claude", { ...state.config.settings.claude, notify: v }),
    }).el
  );

  const sourceCard = h(
    "section",
    { class: "cl-card fx-card" },
    h("header", { class: "cl-card-head" }, h("h3", {}, icon("gauge"), "Źródło limitów")),
    toggleRow({
      title: "Limity z konta Claude",
      desc: "Plan, limit modelu i podział limitu prosto z konta. Deckly użyje logowania Claude Code z tego komputera i zapyta serwer Anthropic najwyżej co 5 minut. To nieoficjalny sposób, może kiedyś przestać działać. Bez tego limity idą z linii stanu.",
      iconName: "key-round",
      checked: state.config?.settings?.claude?.account === true,
      onChange: (v) => setSetting("claude", { ...state.config.settings.claude, account: v }),
    }).el
  );

  const host = h("div", { class: "cl-host" }, limitsCard, accountNote, setup, other, tokensCard, sessionsCard, sourceCard, phoneCard);

  function paint() {
    const c = snap();
    const u = c.usage;
    const has = Boolean(u && (u.five || u.week));
    five.set(u?.five || null);
    week.set(u?.week || null);
    const sc = u?.scoped?.[0];
    scoped.set(sc || null, sc ? `${sc.name}, tydzień` : "");
    const where = c.where;
    syncChildren(shares, (where?.rows || []).map(shareRow));
    sharesBox.hidden = !where?.rows?.length;
    if (where) {
      setText(sharesCap, where.basis === "account" ? "Gdzie poszedł limit tygodnia" : "Gdzie pracował Claude Code, 7 dni");
      sharesCap.dataset.tip = where.basis === "account" && where.cc !== null ? `Konto liczy VS Code, aplikację i terminal razem jako Claude Code (${where.cc}%). Podział z plików na komputerze` : "Udział w pracy z plików na komputerze";
    }
    limitsCard.hidden = !has;
    const meta = [u?.plan && `Plan ${u.plan}`, u?.model, u?.at && `odczyt ${timeAgo(u.at)}`].filter(Boolean).join(" · ");
    setText(model, meta);
    const acc = c.account;
    const note = has ? "" : acc === "expired" ? "Logowanie Claude Code wygasło. Limity wrócą, gdy Claude Code odświeży je sam przy następnej wiadomości." : acc === "denied" || acc === "error" ? "Nie udało się odczytać limitów z konta. Spróbuję ponownie za kilka minut." : acc === "idle" ? "Odczytuję limity z konta Claude…" : "";
    setText(accountNote, note);
    accountNote.hidden = !note;
    setup.hidden = has || Boolean(note) || c.statusLine === "other" || !c.installed;
    other.hidden = has || Boolean(note) || c.statusLine !== "other";
    const tk = c.tokens;
    tokensCard.hidden = !tk;
    if (tk) {
      for (const [st, v] of [[tToday, tk.today], [tFive, tk.five], [tWeek, tk.week], [tMonth, tk.month]]) {
        rollText(st.v, tokText(v?.total));
        setText(st.o, `wyjście ${tokText(v?.out)}`);
      }
      tMonth.el.hidden = !tk.month;
      if (tk.month) {
        setText(tMonth.n, capFirst(new Date(tk.month.start || Date.now()).toLocaleDateString("pl-PL", { month: "long" })));
        tMonth.el.dataset.tip = `${tk.month.days || 0} ${plural(tk.month.days || 0, "dzień", "dni", "dni")} z pracą w tym miesiącu`;
      }
      syncChildren(models, (tk.models || []).map(modelRow));
    }
    for (const k of [...rows.keys()]) if (!c.sessions.some((s) => s.pid === k)) rows.delete(k);
    const els = c.sessions.map((s) => sessionRow(rows, s));
    syncChildren(list, els);
    cascadeIn(els);
    empty.hidden = c.sessions.length > 0;
    setText(sum, c.sessions.length ? claudeSummary(c.counts) : "");
  }

  async function setupLimits(btn) {
    btn.disabled = true;
    try {
      const res = await api("/claude/statusline", { method: "POST" });
      state.live.claude = { ...snap(), statusLine: res.statusLine || "ours" };
      haptic(10);
      toast("Linia stanu włączona", { type: "ok", icon: "gauge", detail: "Limity pojawią się po następnej wiadomości do Claude." });
      paint();
    } catch (err) {
      if (!err.pin) toast("Nie udało się", { type: "err", detail: err.message });
    } finally {
      btn.disabled = false;
    }
  }

  const offs = [];
  openCtrl = openDialog({
    title: "Claude",
    subtitle: "Limity i sesje Claude Code na komputerze",
    icon: "bot",
    size: "lg",
    className: "claude-dlg",
    body: host,
    onClose: () => {
      offs.forEach((f) => f());
      openCtrl = null;
    },
  });
  offs.push(on("live:claude", paint), onTick(paint));
  paint();
  api("/claude").then((res) => {
    const c = { ...res };
    delete c.ok;
    state.live.claude = c;
    paint();
  }, () => {});
  return openCtrl;
}
