import { h, icon, swapIcon, haptic, timeAgo, setText, pad2 } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, setPref, isGuest, on } from "./state.js";
import { toast } from "./ui/toast.js";
import { openPopover } from "./ui/popover.js";
import { openAgent } from "./agents.js";
import { joinMeeting, openCalendar, openFocus, openGithub, openSites, openTaskWindow } from "./lazy.js";
import { tr } from "./i18n.js";

const ICONS = new Set(["bell", "bot", "check", "thermometer", "clock", "shield", "triangle-alert", "calendar-clock", "circle-check", "circle-x", "shield-alert"]);
let btn = null;
let badge = null;
let bell = null;
let pop = null;

const seenAt = () => Number(state.prefs.noticesSeen) || 0;
const unread = () => state.live.notices.filter((n) => n.at > seenAt()).length;

const focused = () => state.live.focusMode?.session || null;
function quietText(s) {
  const d = new Date(s.ends - (state.live.clockOffset || 0));
  return tr`Powiadomienia wstrzymane do ${`${pad2(d.getHours())}:${pad2(d.getMinutes())}`}`;
}

function paintBadge() {
  if (!badge) return;
  const n = unread();
  const s = focused();
  swapIcon(bell, s ? "bell-off" : "bell");
  btn.dataset.tip = s ? quietText(s) : tr("Powiadomienia");
  rollText(badge, n ? String(Math.min(n, 9)) + (n > 9 ? "+" : "") : "");
  btn.classList.toggle("has-new", n > 0);
  const label = n ? tr`Powiadomienia, nowe: ${n}` : tr("Powiadomienia");
  btn.setAttribute("aria-label", s ? `${label}. ${quietText(s)}` : label);
}

export function noticeButton() {
  bell = h("span", { class: "nt-bell" });
  badge = h("span", { class: "nt-badge", "aria-hidden": "true" });
  btn = h("button", { class: "icon-btn nt-btn", type: "button", "aria-label": tr("Powiadomienia"), "data-tip": tr("Powiadomienia"), onClick: () => openNotices() }, bell, badge);
  paintBadge();
  on("live:focus-mode", paintBadge);
  return btn;
}

export function setNotices(list) {
  state.live.notices = list.filter((n) => n && n.id && n.title).slice(0, 30);
  paintBadge();
}

const openSecurity = () => import("./settings.js").then((m) => m.openSettings("security"));
const openerOf = (n) => (agentOf(n) ? () => openAgent(agentOf(n)) : n.kind === "pin" ? openSecurity : /^github-/.test(n.kind) ? () => openGithub() : /^site-/.test(n.kind) ? () => openSites() : n.kind === "meeting" ? () => (n.link ? joinMeeting(n.link, n.title) : openCalendar()) : n.kind === "task" && n.task ? () => openTaskWindow({ id: n.task }) : null);
const openLabel = (n) => (n.kind === "pin" ? tr("Ustaw PIN") : n.kind === "task" ? tr("Pokaż wynik") : n.kind === "meeting" && n.link ? tr("Dołącz") : tr("Pokaż"));
const agentOf = (n) => /^(claude|codex)-/.exec(n.kind || "")?.[1] || "";

export function addHeld(list) {
  const known = new Set(state.live.notices.map((n) => n.id));
  setNotices([...list.filter((n) => !known.has(n?.id)), ...state.live.notices].sort((a, b) => b.at - a.at));
  if (pop) renderList();
}

export function addNotice(n) {
  if (isGuest()) return;
  const item = { id: n.id || `l${Date.now()}`, at: n.at || Date.now(), kind: n.kind || "info", icon: n.icon || "bell", title: String(n.title), text: String(n.text || ""), ...(n.task ? { task: String(n.task) } : {}), ...(/^https:\/\//.test(n.link || "") ? { link: String(n.link) } : {}) };
  if (state.live.notices.some((x) => x.id === item.id)) return;
  state.live.notices = [item, ...state.live.notices].slice(0, 30);
  paintBadge();
  const agent = agentOf(item);
  const wait = agent && item.kind.endsWith("-wait");
  haptic(wait ? [40, 60, 40, 60, 80] : [20, 40, 20]);
  btn?.animate?.([{ rotate: "0deg" }, { rotate: "14deg" }, { rotate: "-12deg" }, { rotate: "8deg" }, { rotate: "0deg" }], { duration: 620, easing: "ease-out" });
  toast(item.title, {
    type: "info",
    icon: ICONS.has(item.icon) ? item.icon : "bell",
    detail: item.text,
    duration: wait ? 8000 : 5000,
    ...(openerOf(item) && { action: { label: openLabel(item), onClick: openerOf(item) } }),
  });
  if (pop) renderList();
}

let listEl = null;

function renderList() {
  if (!listEl) return;
  const list = state.live.notices;
  const seen = seenAt();
  listEl.replaceChildren(
    ...(list.length
      ? list.map((n) =>
          h(
            "button",
            {
              class: `nt-item fx${n.at > seen ? " is-new" : ""}`,
              type: "button",
              onClick: () => {
                pop?.close();
                openerOf(n)?.();
              },
            },
            h("span", { class: `nt-ico nt-${n.kind || "info"}` }, icon(ICONS.has(n.icon) ? n.icon : "bell")),
            h("span", { class: "nt-text" }, h("b", { text: n.title }), n.text ? h("span", { text: n.text }) : null, h("time", { text: timeAgo(n.at) }))
          )
        )
      : [h("div", { class: "nt-empty" }, icon("bell"), h("b", { text: tr("Cisza") }), h("span", { text: state.live.codex?.on ? tr("Tu pojawi się, gdy Claude albo Codex czeka na Ciebie lub zadziała automatyzacja.") : tr("Tu pojawi się, gdy Claude czeka na Ciebie albo zadziała automatyzacja.") }))])
  );
}

export function openNotices() {
  haptic(6);
  listEl = h("div", { class: "nt-list" });
  renderList();
  const head = h("div", { class: "nt-head" }, h("b", { text: tr("Powiadomienia") }), h("span", { class: "nt-sub" }));
  setText(head.lastChild, unread() ? tr`${unread()} nowe` : "");
  const s = focused();
  const quiet = s && h("button", { class: "nt-quiet fx", type: "button", onClick: () => (pop?.close(), openFocus()) }, icon("bell-off"), h("span", { text: quietText(s) }), s.held ? h("b", { text: String(s.held), "aria-label": tr`Czeka: ${s.held}` }) : null);
  pop = openPopover({
    anchor: btn,
    title: tr("Powiadomienia"),
    className: "nt-pop",
    width: 340,
    content: () => h("div", { class: "nt-wrap" }, head, quiet, listEl),
    onClose: () => {
      pop = null;
      listEl = null;
      const top = state.live.notices[0]?.at || 0;
      if (top > seenAt()) setPref("noticesSeen", top);
      paintBadge();
    },
  });
}
