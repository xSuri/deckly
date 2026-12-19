import { h, icon, haptic, plural } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on } from "./state.js";
import { tr } from "./i18n.js";

const PHONE = matchMedia("(max-width: 719px)");

function nearestLimit(u) {
  const all = [u?.week && { name: tr("tydzień"), pct: u.week.pct }, u?.five && { name: tr("5 godzin"), pct: u.five.pct }].filter((x) => x && Number.isFinite(x.pct));
  return all.length ? all.reduce((a, b) => (b.pct > a.pct ? b : a)) : null;
}

function card(cls, iconName, title, label, onClick) {
  const sub = h("span", { class: "ps-sub" });
  const big = h("b", { class: "ps-big" });
  const side = h("span", { class: "ps-side" });
  const fill = h("i");
  const el = h(
    "button",
    { class: `ps-card fx-card ${cls}`, type: "button", "aria-label": label, onClick: () => (haptic(6), onClick()) },
    h("span", { class: "ps-head" }, icon(iconName), h("span", { class: "ps-title", text: title }), sub),
    h("span", { class: "ps-row" }, big, side),
    h("span", { class: "ps-bar", "aria-hidden": "true" }, fill)
  );
  let tone = "";
  let width = -1;
  return {
    el,
    sub,
    big,
    side,
    bar(pct, color) {
      const p = Math.round(Math.max(0, Math.min(100, Number(pct) || 0)));
      if (p !== width) fill.style.transform = `scaleX(${(width = p) / 100})`;
      if (color !== tone) el.style.setProperty("--ps-c", (tone = color));
    },
  };
}

export function createPhoneStrip({ openClaude, openMonitor }) {
  const claude = card("ps-claude", "bot", "Claude", tr("Claude: limity i sesje"), openClaude);
  const pc = card("ps-pc", "cpu", tr("Komputer"), tr("Monitor komputera"), openMonitor);
  const counts = h("span", { class: "ps-counts" });
  const wait = h("span", { class: "ps-n is-wait" }, h("i", { "aria-hidden": "true" }), h("b"));
  const busy = h("span", { class: "ps-n is-busy" }, h("i", { "aria-hidden": "true" }), h("b"));
  const none = h("span", { class: "ps-none", text: tr("bez sesji") });
  counts.append(wait, busy, none);
  claude.side.append(counts);
  const el = h("div", { class: "pstrip", role: "group", "aria-label": tr("Praca i komputer") }, claude.el, pc.el);

  function paintClaude() {
    const c = state.live.claude;
    claude.el.hidden = !c?.installed;
    if (!c?.installed) return;
    const n = c.counts || { busy: 0, waiting: 0, idle: 0 };
    const u = c.usage;
    const lim = nearestLimit(u);
    const warn = u?.meter?.warning ?? 75;
    const crit = u?.meter?.critical ?? 90;
    if (lim) {
      claude.sub.textContent = lim.name;
      rollText(claude.big, `${Math.round(lim.pct)}%`);
      claude.bar(lim.pct, lim.pct >= crit ? "var(--rose)" : lim.pct >= warn ? "var(--orange)" : "var(--claude)");
    } else {
      claude.sub.textContent = tr("sesje");
      rollText(claude.big, n.waiting ? `${n.waiting} ${plural(n.waiting, "czeka", "czekają", "czeka")}` : n.busy ? tr`${n.busy} w toku` : n.idle ? `${n.idle} ${plural(n.idle, "gotowa", "gotowe", "gotowych")}` : tr("brak"));
      claude.bar(0, "var(--claude)");
    }
    const lead = lim ? "" : n.waiting ? "wait" : n.busy ? "busy" : "all";
    wait.hidden = !n.waiting || lead === "wait";
    busy.hidden = !n.busy || lead === "busy";
    none.hidden = Boolean(n.waiting || n.busy) || !lim;
    if (!wait.hidden) rollText(wait.lastChild, String(n.waiting));
    if (!busy.hidden) rollText(busy.lastChild, String(n.busy));
    claude.el.classList.toggle("is-wait", Boolean(n.waiting));
    const parts = [lim ? `${lim.name} ${Math.round(lim.pct)}%` : "", n.waiting ? tr`${n.waiting} ${plural(n.waiting, "sesja czeka", "sesje czekają", "sesji czeka")} na Ciebie` : "", n.busy ? tr`${n.busy} w toku` : ""].filter(Boolean);
    claude.el.setAttribute("aria-label", `Claude: ${parts.join(", ") || tr("bez sesji")}`);
  }

  function paintPc() {
    const s = state.live.stats;
    if (!s) return;
    const cpu = Math.round(s.cpu || 0);
    pc.sub.textContent = tr("procesor");
    rollText(pc.big, `${cpu}%`);
    pc.bar(cpu, cpu >= 90 ? "var(--rose)" : cpu >= 75 ? "var(--orange)" : "var(--cyan)");
    const g = s.gpu?.temp;
    const t = Number.isFinite(g) && g > 0 ? { v: g, warm: 70, hot: 83, n: "GPU" } : Number.isFinite(s.cpuTemp) && s.cpuTemp > 0 ? { v: s.cpuTemp, warm: 80, hot: 90, n: "CPU" } : null;
    if (t) {
      rollText(pc.side, `${t.n} ${Math.round(t.v)}°`);
      pc.side.dataset.tone = t.v >= t.hot ? "hot" : t.v >= t.warm ? "warm" : "";
    } else {
      rollText(pc.side, `RAM ${Math.round(s.ram || 0)}%`);
      pc.side.dataset.tone = "";
    }
  }

  const paint = () => {
    if (!PHONE.matches) return;
    paintClaude();
    paintPc();
  };
  on("live:claude", () => PHONE.matches && paintClaude());
  on("live:stats", () => PHONE.matches && paintPc());
  PHONE.addEventListener("change", paint);
  paint();
  return { el };
}
