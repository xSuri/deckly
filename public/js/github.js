import { h, icon, swapIcon, haptic, setText, syncChildren, animate, plural, timeAgo } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { openDialog } from "./ui/dialog.js";
import { runButton } from "./run.js";
import { cascadeIn, expandBtn, onTick, sizeModes } from "./widget-kit.js";
import { can, onWindows } from "./platform.js";
import { tr } from "./i18n.js";

const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const STATE_ICON = { ok: "circle-check", fail: "circle-x", run: "loader-circle" };

const live = () => state.live.github || { on: false, mine: [], review: [], repos: [] };
const short = (repo) => repo.split("/").pop();
const stateOf = (x) => x.checks?.state || "none";

export async function setGithub(change) {
  try {
    await api("/github", { method: "POST", body: change });
    return true;
  } catch (err) {
    if (!err.pin) toast(tr("Nie udało się zapisać"), { type: "err", detail: err.message });
    return false;
  }
}

function checksText(c) {
  if (!c) return tr("bez testów");
  if (c.state === "run") return tr`${c.done} z ${c.total} gotowe`;
  if (c.state === "ok") return tr("testy przeszły");
  return c.failed[0] ? tr`nie przeszło: ${c.failed[0]}` : tr("testy nie przeszły");
}

function pullNote(p) {
  if (p.conflict) return tr("konflikt");
  if (p.review === "fix") return tr("do poprawy");
  if (p.draft) return tr("szkic");
  return p.review === "ok" ? tr("zaakceptowany") : "";
}

const subOf = (x) => (x.number ? [`${short(x.repo)} #${x.number}`, x.toReview && x.author, checksText(x.checks), pullNote(x)] : [x.branch, checksText(x.checks)]).filter(Boolean).join(" · ");

function pageOf(x) {
  const s = stateOf(x);
  if (x.number) return s === "run" || s === "fail" ? `${x.url}/checks` : x.url;
  return (s === "fail" && x.checks.url) || (s === "none" ? x.url : `${x.url}/actions`);
}

function sortedItems({ mine, review, repos }) {
  const rank = (x) => (x.number && stateOf(x) === "fail" ? 0 : x.toReview ? 1 : x.number ? (stateOf(x) === "run" ? 2 : 3) : 4);
  return [...mine, ...review.map((p) => ({ ...p, toReview: true })), ...repos].map((x, i) => [x, i]).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([x]) => x);
}

export function githubSummary(s = live()) {
  const failed = [...s.mine, ...s.repos].filter((x) => stateOf(x) === "fail").length;
  const running = [...s.mine, ...s.repos].filter((x) => stateOf(x) === "run").length;
  const need = failed + s.review.length;
  if (need) return { n: need, tone: failed ? "fail" : "review", text: tr("do sprawdzenia") };
  if (running) return { n: running, tone: "run", text: tr("testy w toku") };
  if (s.mine.length) return { n: s.mine.length, tone: "ok", text: plural(s.mine.length, "otwarty PR", "otwarte PR-y", "otwartych PR-ów") };
  return { n: 0, tone: "ok", text: tr("nic nie czeka") };
}

const PROBLEMS = {
  missing: { title: tr("Brakuje programu GitHub CLI"), text: tr("Deckly pyta GitHub przez program gh. Zainstaluj go, a potem zaloguj się w nim jeden raz.") },
  login: { title: tr("Zaloguj się w GitHub CLI"), text: tr("Otwórz terminal na komputerze i wpisz gh auth login. Hasło i token zostają w programie gh.") },
  limit: { title: tr("GitHub prosi o przerwę"), text: tr("Limit zapytań się skończył. Deckly spróbuje ponownie za kilka minut.") },
  offline: { title: tr("GitHub nie odpowiada"), text: tr("Sprawdź internet na komputerze. Deckly spróbuje ponownie sam.") },
};

const runTerminal = (label, command) => runButton({ id: "", label, icon: "terminal", color: "green", action: { type: "terminal", command, run: true } }, { source: "widget" });

export function githubHelp(s = live()) {
  if (!s.on) {
    return {
      title: tr("GitHub jest wyłączony"),
      text: tr("Pokaże Twoje PR-y, wyniki testów i prośby o sprawdzenie. Tylko czyta, przez program gh, w którym jesteś zalogowany."),
      brief: tr("PR-y, testy i prośby o sprawdzenie"),
      button: { label: tr("Włącz"), icon: "power", run: () => setGithub({ on: true }) },
    };
  }
  const p = PROBLEMS[s.problem];
  if (!p) return null;
  const again = { label: tr("Sprawdź ponownie"), icon: "refresh-cw", run: () => setGithub({ refresh: true }) };
  if (s.problem === "missing" && onWindows && can("terminal")) return { ...p, button: { label: tr("Zainstaluj w terminalu"), icon: "terminal", run: () => runTerminal(tr("Instalacja GitHub CLI"), "winget install --id GitHub.cli") }, again };
  if (s.problem === "login" && can("terminal")) return { ...p, button: { label: tr("Zaloguj się w terminalu"), icon: "terminal", run: () => runTerminal(tr("Logowanie do GitHub"), "gh auth login") }, again };
  return { ...p, button: again };
}

function helpButton(b, cls = "btn-soft") {
  const el = h("button", { class: `btn ${cls} fx gh-act`, type: "button" }, icon(b.icon), h("span", { class: "btn-text", text: b.label }));
  el.addEventListener("click", async (e) => {
    e.stopPropagation();
    haptic(10);
    el.disabled = true;
    await b.run();
    el.disabled = false;
  });
  return el;
}

function callOut(el, tone) {
  const ring = h("span", { class: "gh-call", dataset: { s: tone }, "aria-hidden": "true" });
  el.append(ring);
  const a = animate(ring, [{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { duration: 1500, easing: "ease-in-out" });
  Promise.resolve(a.finished).catch(() => {}).then(() => ring.remove());
}

function rowsOf() {
  const rows = new Map();
  const openOnPc = (x) => runButton({ id: "", label: x.number ? `${short(x.repo)} #${x.number}` : short(x.repo), icon: "git-pull-request", color: "violet", action: { type: "open", target: pageOf(x) } }, { source: "widget" });

  function row(x) {
    let r = rows.get(x.id);
    if (!r) {
      const ico = h("span", { class: "pj-ico gh-ico" }, icon("git-pull-request"));
      const name = h("span", { class: "pj-name" });
      const sub = h("span", { class: "pj-branch" });
      const bar = h("i", { class: "gh-bar", "aria-hidden": "true" });
      const main = h("button", { class: "pj-main", type: "button", onClick: () => openOnPc(r.x) }, ico, h("span", { class: "pj-text" }, name, h("span", { class: "pj-sub" }, sub)), h("span", { class: "w-go", "aria-hidden": "true" }, icon("arrow-up-right")));
      const here = LOCAL ? null : h("a", { class: "pj-btn fx", target: "_blank", rel: "noopener noreferrer", "data-tip": tr("Otwórz tutaj"), onClick: (e) => e.stopPropagation() }, icon("smartphone"));
      r = { el: h("div", { class: "pj-row gh-row w-row fx-card" }, main, here, bar), main, here, ico, name, sub, bar, was: "" };
      rows.set(x.id, r);
    }
    r.x = x;
    const s = stateOf(x);
    const title = x.number ? x.title : short(x.repo);
    const text = subOf(x);
    r.el.dataset.s = s;
    swapIcon(r.ico, STATE_ICON[s] || (x.number ? "git-pull-request" : "git-branch"));
    setText(r.name, title);
    setText(r.sub, text);
    r.main.setAttribute("aria-label", tr`Otwórz na komputerze: ${title}, ${text}`);
    r.here?.setAttribute("href", pageOf(x));
    r.here?.setAttribute("aria-label", tr`Otwórz tutaj: ${title}`);
    r.bar.style.transform = `scaleX(${s === "run" ? Math.max(0.03, x.checks.done / x.checks.total) : 0})`;
    if (r.was === "run" && (s === "ok" || s === "fail")) callOut(r.el, s);
    r.was = s;
    return r.el;
  }

  return {
    sync(list, items) {
      const els = items.map(row);
      syncChildren(list, els);
      cascadeIn(els);
    },
    keep(items) {
      for (const id of [...rows.keys()]) if (!items.some((x) => x.id === id)) rows.delete(id);
    },
  };
}

export function openGithub({ instant = false } = {}) {
  const rows = rowsOf();
  const help = h("div", { class: "gh-help" });
  const quiet = h("p", { class: "field-hint", text: tr("Nie masz otwartych PR-ów i nikt nie prosi Cię o sprawdzenie zmian.") });
  const part = (title) => {
    const list = h("div", { class: "pj-window" });
    return { list, el: h("section", { class: "gh-part" }, h("h3", { class: "section-title", text: title }), list) };
  };
  const review = part(tr("Do sprawdzenia przez Ciebie"));
  const mine = part(tr("Twoje PR-y"));
  const repos = part(tr("Ostatnie repozytoria"));
  const when = h("span", { class: "gh-when" });
  const again = h("button", { class: "btn btn-soft fx", type: "button" }, icon("refresh-cw"), h("span", { class: "btn-text", text: tr("Odśwież") }));
  again.addEventListener("click", async () => {
    haptic(8);
    again.disabled = true;
    await setGithub({ refresh: true });
    again.disabled = false;
  });
  let shown = "";

  function paint() {
    const s = live();
    const tip = githubHelp(s);
    const key = tip ? tip.title : "";
    if (key !== shown) {
      shown = key;
      help.replaceChildren(...(tip ? [h("b", { text: tip.title }), h("p", { text: tip.text }), h("div", { class: "gh-help-btns" }, ...[helpButton(tip.button, "btn-primary"), tip.again && helpButton(tip.again)].filter(Boolean))] : []));
    }
    help.hidden = !tip;
    const toReview = s.review.map((p) => ({ ...p, toReview: true }));
    rows.keep([...toReview, ...s.mine, ...s.repos]);
    for (const [box, items] of [[review, toReview], [mine, s.mine], [repos, s.repos]]) {
      rows.sync(box.list, items);
      box.el.hidden = !items.length;
    }
    quiet.hidden = !s.ready || s.mine.length + s.review.length > 0;
    again.hidden = !s.on || Boolean(tip);
    setText(when, s.at ? tr`Sprawdzono ${timeAgo(s.at - (state.live.clockOffset || 0))}` : s.on && !s.problem ? tr("Pytam GitHub…") : "");
  }
  const offs = [on("live:github", paint), onTick(paint)];
  paint();
  return openDialog({
    title: "GitHub",
    subtitle: tr("Dotknij, aby otworzyć na komputerze"),
    icon: "git-pull-request",
    size: "md",
    className: "dlg-github",
    instant,
    body: [help, quiet, review.el, mine.el, repos.el],
    footer: [when, again],
    onClose: () => offs.forEach((off) => off()),
  });
}

export function githubWidget() {
  const count = h("span", { class: "pj-count gh-count" });
  const list = h("div", { class: "pj-list" });
  const emptyTitle = h("b");
  const emptyText = h("span");
  const emptyBtn = h("div", { class: "gh-empty-btn" });
  const empty = h("div", { class: "pj-empty" }, icon("git-pull-request"), emptyTitle, emptyText, emptyBtn);
  const miniN = h("b", { class: "gh-mini-n" });
  const miniText = h("span", { class: "pj-mini-l" });
  const mini = h("button", { class: "pj-mini gh-mini fx", type: "button", onClick: () => (haptic(8), openGithub()) }, icon("git-pull-request"), miniN, miniText);
  const el = h("div", { class: "widget w-pj w-gh", "data-loading": "" }, h("div", { class: "pj-head" }, h("span", { class: "w-title" }, icon("git-pull-request"), "GitHub"), count, expandBtn(tr("Otwórz GitHub"), () => openGithub())), list, empty, mini);
  const rows = rowsOf();
  let shown = null;

  function paint() {
    const s = live();
    const tip = githubHelp(s);
    const wait = s.on && !s.ready && !tip;
    const items = s.ready ? sortedItems(s) : [];
    el.toggleAttribute("data-loading", wait);
    el.classList.toggle("is-empty", !wait && !items.length);
    rows.keep(items);
    rows.sync(list, items);
    const key = tip?.title || "";
    if (key !== shown) {
      shown = key;
      setText(emptyTitle, tip?.title || tr("Nic tu jeszcze nie ma"));
      setText(emptyText, tip?.brief || tip?.text || tr("Twoje repozytoria i PR-y pojawią się tutaj"));
      emptyBtn.replaceChildren(...(tip ? [helpButton(tip.button)] : []));
    }
    const sum = githubSummary(s);
    const attention = s.ready && (sum.tone === "fail" || sum.tone === "review");
    rollText(count, attention ? String(sum.n) : "");
    el.dataset.tone = s.ready ? sum.tone : "";
    rollText(miniN, s.ready && sum.n ? String(sum.n) : "");
    setText(miniText, s.ready ? sum.text : tip ? (s.on ? tr("brak danych") : tr("wyłączony")) : "GitHub");
    mini.setAttribute("aria-label", `GitHub: ${s.ready && sum.n ? `${sum.n} ` : ""}${miniText.textContent}`);
  }

  const offs = [on("live:github", paint), sizeModes(el, (w, hgt) => (w < 215 || hgt < 70 ? "mini" : hgt < 150 ? "bar" : "list"))];
  paint();
  return { el, destroy: () => offs.forEach((off) => off()) };
}
