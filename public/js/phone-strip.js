import { h, icon, haptic, plural } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on } from "./state.js";
import { agentTone, limitLabel } from "./agents.js";
import { tr, lowerFirst } from "./i18n.js";

const PHONE = matchMedia("(max-width: 719px)");

function nearestLimit(u) {
  const all = [u?.week && { name: lowerFirst(limitLabel(u.week, true)), pct: u.week.pct }, u?.five && { name: lowerFirst(limitLabel(u.five)), pct: u.five.pct }].filter((x) => x && Number.isFinite(x.pct));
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

function agentCard(id, name, label, onClick) {
  const c = card("ps-agent", "bot", name, label, onClick);
  c.el.dataset.agent = id;
  const counts = h("span", { class: "ps-counts" });
  const wait = h("span", { class: "ps-n is-wait" }, h("i", { "aria-hidden": "true" }), h("b"));
  const busy = h("span", { class: "ps-n is-busy" }, h("i", { "aria-hidden": "true" }), h("b"));
  const none = h("span", { class: "ps-none", text: tr("bez sesji") });
  counts.append(wait, busy, none);
  c.side.append(counts);

  return {
    el: c.el,
    paint(snap) {
      const shown = Boolean(snap?.installed && (id === "claude" || snap.on));
      c.el.hidden = !shown;
      if (!shown) return false;
      const n = snap.counts || { busy: 0, waiting: 0, idle: 0 };
      const lim = nearestLimit(snap.usage);
      if (lim) {
        c.sub.textContent = lim.name;
        rollText(c.big, `${Math.round(lim.pct)}%`);
        c.bar(lim.pct, agentTone(lim.pct, snap.usage.meter));
      } else {
        c.sub.textContent = tr("sesje");
        rollText(c.big, n.waiting ? `${n.waiting} ${plural(n.waiting, "czeka", "czekają", "czeka")}` : n.busy ? tr`${n.busy} w toku` : n.idle ? `${n.idle} ${plural(n.idle, "gotowa", "gotowe", "gotowych")}` : tr("brak"));
        c.bar(0, "var(--agent)");
      }
      const lead = lim ? "" : n.waiting ? "wait" : n.busy ? "busy" : "all";
      wait.hidden = !n.waiting || lead === "wait";
      busy.hidden = !n.busy || lead === "busy";
      none.hidden = Boolean(n.waiting || n.busy) || !lim;
      if (!wait.hidden) rollText(wait.lastChild, String(n.waiting));
      if (!busy.hidden) rollText(busy.lastChild, String(n.busy));
      c.el.classList.toggle("is-wait", Boolean(n.waiting));
      const parts = [lim ? `${lim.name} ${Math.round(lim.pct)}%` : "", n.waiting ? tr`${n.waiting} ${plural(n.waiting, "sesja czeka", "sesje czekają", "sesji czeka")} na Ciebie` : "", n.busy ? tr`${n.busy} w toku` : ""].filter(Boolean);
      c.el.setAttribute("aria-label", `${name}: ${parts.join(", ") || tr("bez sesji")}`);
      return true;
    },
  };
}

export function createPhoneStrip({ openAgent, openMonitor }) {
  const agents = {
    claude: agentCard("claude", "Claude", tr("Claude: limity i sesje"), () => openAgent("claude")),
    codex: agentCard("codex", "Codex", tr("Codex: limity i sesje"), () => openAgent("codex")),
  };
  const pc = card("ps-pc", "cpu", tr("Komputer"), tr("Monitor komputera"), openMonitor);
  const el = h("div", { class: "pstrip", role: "group", "aria-label": tr("Praca i komputer") }, agents.claude.el, agents.codex.el, pc.el);
  let three = false;

  function paintAgents() {
    const shown = Object.keys(agents).filter((id) => agents[id].paint(state.live[id]));
    if (three === shown.length > 1) return;
    three = shown.length > 1;
    el.classList.toggle("is-three", three);
    paintPc();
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
      rollText(pc.side, three ? `${Math.round(t.v)}°` : `${t.n} ${Math.round(t.v)}°`);
      pc.side.dataset.tone = t.v >= t.hot ? "hot" : t.v >= t.warm ? "warm" : "";
    } else {
      rollText(pc.side, three ? "" : `RAM ${Math.round(s.ram || 0)}%`);
      pc.side.dataset.tone = "";
    }
  }

  const paint = () => {
    if (!PHONE.matches) return;
    paintAgents();
    paintPc();
  };
  for (const id of Object.keys(agents)) on(`live:${id}`, () => PHONE.matches && paintAgents());
  on("live:stats", () => PHONE.matches && paintPc());
  PHONE.addEventListener("change", paint);
  paint();
  return { el };
}
