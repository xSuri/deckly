import { h, icon } from "./utils.js";
import { state, on, emit, isGuest } from "./state.js";
import { api } from "./api.js";
import { tr } from "./i18n.js";

export const projectLinks = () => state.info?.links || {};

export async function refreshLinks() {
  if (state.info?.links) return;
  try {
    const info = await api("/info");
    if (!info?.links) return;
    state.info = { ...state.info, links: info.links };
    emit("links");
  } catch {
  }
}

export function openSponsor() {
  const url = projectLinks().sponsor;
  if (url) window.open(url, "_blank", "noopener,noreferrer");
}

const linkBtn = (href, ico, text, cls) => h("a", { class: `btn ${cls} fx`, href, target: "_blank", rel: "noopener noreferrer" }, icon(ico), text);

export function supportButton() {
  const a = h("a", { class: "icon-btn support-btn hide-sm", target: "_blank", rel: "noopener noreferrer", "aria-label": tr("Wesprzyj Deckly"), "data-tip": tr("Wesprzyj Deckly na GitHubie") }, icon("heart"));
  const sync = () => {
    const url = projectLinks().sponsor;
    a.hidden = !url || isGuest();
    if (url) a.href = url;
  };
  sync();
  on("links", sync);
  return a;
}

export function supportTab(section) {
  const links = projectLinks();
  if (!links.sponsor) return [section(tr("Wesprzyj Deckly"), tr("Adres wsparcia pojawi się po ponownym uruchomieniu Deckly."))];
  return [
    h(
      "section",
      { class: "set-section sup-card fx-card" },
      h("span", { class: "sup-ico", "aria-hidden": "true" }, icon("heart")),
      h("h3", { class: "sup-title", text: tr("Deckly jest darmowy") }),
      h("p", {
        class: "sup-text",
        text: tr("Ma otwarty kod i działa w całości na Twoim komputerze. Jeśli ułatwia Ci pracę, możesz dorzucić się do jego rozwoju na GitHubie, jednorazowo albo co miesiąc."),
      }),
      h("div", { class: "btn-row sup-actions" }, linkBtn(links.sponsor, "heart", tr("Wesprzyj na GitHubie"), "btn-primary"), links.repo ? linkBtn(links.repo, "code", tr("Kod źródłowy"), "btn-ghost") : null)
    ),
    section(
      tr("Na co idzie wsparcie"),
      "",
      h(
        "ul",
        { class: "check-list" },
        [tr("Czas na nowe funkcje i poprawki zgłaszane przez użytkowników"), tr("Kolejne języki oraz wersje na Linuksa i macOS"), tr("Wszystkie funkcje zostają dla wszystkich: wpłata jest dobrowolna i niczego nie odblokowuje")].map((t) =>
          h("li", {}, icon("check"), h("span", { text: t }))
        )
      )
    ),
  ];
}
