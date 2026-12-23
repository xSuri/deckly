import { h, icon } from "./utils.js";
import { state, on } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { toggleRow } from "./ui/controls.js";
import { githubHelp, openGithub, setGithub } from "./github.js";
import { everySelect, openSites, setSites } from "./sites.js";
import { leadSelect, openCalendar, setCalendar } from "./calendar.js";
import { openWorktime, setWorktime } from "./worktime.js";
import { actButton } from "./addon-kit.js";
import { tr } from "./i18n.js";

async function setCodex(change) {
  try {
    await api("/codex", { method: "POST", body: change });
    return true;
  } catch (err) {
    if (!err.pin) toast(tr("Nie udało się zapisać"), { type: "err", detail: err.message });
    return false;
  }
}

function addon({ name, iconName, color, text, isOn, save, extra = [] }) {
  const flip = toggleRow({ title: name, desc: text, iconName, checked: isOn(), onChange: async (v) => (await save({ on: v })) || flip.set(!v, false) });
  const more = h("div", { class: "ad-more" }, ...extra.map((x) => x.el));
  const el = h("section", { class: "set-section ad-card", style: { "--accent": `var(--${color})` } }, flip.el, more);
  return {
    el,
    paint() {
      const now = isOn();
      if (flip.checked !== now) flip.set(now, false);
      more.hidden = !now;
      for (const x of extra) x.paint?.();
    },
  };
}

export function addonsTab() {
  const status = h("p", { class: "ad-status" });
  const statusText = h("span");
  status.append(icon("circle-dot"), statusText);
  const act = h("div", { class: "ad-act" });
  let shown = null;
  const paintStatus = () => {
    const s = state.live.github || {};
    const tip = s.on ? githubHelp(s) : null;
    status.dataset.s = tip ? "bad" : s.ready ? "ok" : "";
    statusText.textContent = tip ? `${tip.title}. ${tip.text}` : s.ready ? tr`Połączono jako ${s.login}` : tr("Pytam GitHub…");
    const b = tip?.button || { label: tr("Otwórz GitHub"), icon: "git-pull-request", run: () => openGithub() };
    if (b.label === shown) return;
    shown = b.label;
    act.replaceChildren(h("button", { class: "btn btn-soft fx", type: "button", onClick: () => b.run() }, icon(b.icon), h("span", { class: "btn-text", text: b.label })));
  };
  const prefs = (id) => state.config?.settings?.[id] || {};
  const notify = toggleRow({
    title: tr("Powiadomienia"),
    desc: tr("Gdy testy w Twoim PR się skończą albo ktoś poprosi Cię o sprawdzenie zmian"),
    iconName: "bell",
    checked: prefs("github").notify === true,
    onChange: async (v) => (await setGithub({ notify: v })) || notify.set(!v, false),
  });
  const siteEvery = everySelect();
  const siteNotify = toggleRow({
    title: tr("Powiadomienia"),
    desc: tr("Gdy strona padnie, wróci albo kończy się jej certyfikat. Tylko przy sprawdzaniu co kilka minut"),
    iconName: "bell",
    checked: prefs("sites").notify !== false,
    onChange: async (v) => (await setSites({ notify: v })) || siteNotify.set(!v, false),
  });
  const cards = [
    addon({
      name: "GitHub",
      iconName: "git-pull-request",
      color: "violet",
      text: tr("Twoje PR-y, wyniki testów i prośby o sprawdzenie, w widżecie i w oknie. Tylko czyta, przez program gh, w którym jesteś zalogowany."),
      isOn: () => state.live.github?.on === true,
      save: setGithub,
      extra: [{ el: status, paint: paintStatus }, notify, { el: act }],
    }),
    addon({
      name: tr("Monitor stron"),
      iconName: "globe",
      color: "cyan",
      text: tr("Sprawdza, czy strony Twoich klientów działają: sam co kilka minut albo tylko po kliknięciu. Otwiera je jak przeglądarka, nigdzie się nie loguje."),
      isOn: () => state.live.sites?.on === true,
      save: setSites,
      extra: [siteEvery, siteNotify, { el: h("div", { class: "ad-act" }, actButton("globe", tr("Otwórz monitor stron"), async () => openSites()).el) }],
    }),
    addon({
      name: tr("Kalendarz"),
      iconName: "calendar-days",
      color: "blue",
      text: tr("Najbliższe spotkania z Google, Outlooka albo iCloud, przypomnienie i przycisk „Dołącz”. Bez logowania, przez prywatny adres kalendarza."),
      isOn: () => state.live.calendar?.on === true,
      save: setCalendar,
      extra: [{ el: leadSelect() }, { el: h("div", { class: "ad-act" }, actButton("calendar-days", tr("Otwórz kalendarz"), async () => openCalendar()).el) }],
    }),
    addon({
      name: tr("Czas pracy"),
      iconName: "hourglass",
      color: "gold",
      text: tr("Liczy, ile czasu idzie na każdy projekt, z sesji Claude i Codexa oraz ze skupienia. Zapis zostaje na tym komputerze."),
      isOn: () => state.live.worktime?.on === true,
      save: setWorktime,
      extra: [{ el: h("div", { class: "ad-act" }, actButton("hourglass", tr("Otwórz czas pracy"), async () => openWorktime()).el) }],
    }),
    state.live.codex?.installed && addon({
      name: "Codex",
      iconName: "bot",
      color: "codex",
      text: tr("Limity, tokeny i sesje z plików Codexa. Wyłączenie usuwa to, co Deckly z nich policzył."),
      isOn: () => state.live.codex?.on === true,
      save: setCodex,
    }),
  ].filter(Boolean);
  const root = h("div", { class: "ad-list" }, h("p", { class: "field-hint", text: tr("Funkcje, których nie każdy potrzebuje. Wyłączony dodatek niczego nie sprawdza i nie łączy się z siecią.") }), ...cards.map((c) => c.el));
  let seen = false;
  const paint = () => {
    seen ||= root.isConnected;
    if (seen && !root.isConnected) return offs.forEach((off) => off());
    for (const c of cards) c.paint();
  };
  const offs = [on("live:github", paint), on("live:codex", paint), on("live:sites", paint), on("live:calendar", paint), on("live:worktime", paint)];
  paint();
  return [root];
}
