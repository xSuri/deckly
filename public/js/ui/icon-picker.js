import { h, icon, ICON_NAMES, fold, finePointer, haptic } from "../utils.js";
import { openPopover } from "./popover.js";
import { tr } from "../i18n.js";

const ICON_SETS = [
  { name: tr("Media"), icon: "music", items: "play pause skip-forward skip-back square volume-2 volume-1 volume-x music disc-3 list-music mic mic-off mic-vocal headphones speaker radio podcast audio-lines waves shuffle repeat fast-forward rewind circle-play circle-pause circle-stop square-play film clapperboard video camera tv tv-minimal-play cast airplay keyboard-music" },
  { name: tr("Programista"), icon: "code", items: "code braces square-terminal terminal git-branch folder-code server database network ethernet-port bot brain cpu microchip circuit-board hard-drive monitor-cog boxes package blocks component hash list-checks workflow" },
  { name: tr("Aplikacje"), icon: "app-window", items: "globe app-window folder folder-open file-text mail message-circle phone calculator notebook-pen book-open newspaper code braces square-terminal terminal bot brain calendar calendar-days calendar-clock calendar-check clock alarm-clock timer hourglass image palette brush paintbrush pen-tool pipette shopping-cart briefcase archive package bookmark tag send share-2" },
  { name: "System", icon: "power", items: "power circle-power lock lock-open monitor monitor-off moon sun moon-star eclipse settings cog wrench hammer cpu memory-stick hard-drive server plug battery wifi wifi-off bluetooth signal activity gauge heart-pulse refresh-cw rotate-cw rotate-ccw trash trash-2 download upload save printer scan-line screen-share screen-share-off webcam cctv shield shield-check shield-alert key-round bell bell-ring vibrate smartphone tablet laptop" },
  { name: tr("Sterowanie"), icon: "keyboard", items: "keyboard mouse mouse-pointer-click pointer hand hand-metal move command layers layout-grid layout-dashboard grid-2x2 columns-2 panels-top-left sliders-horizontal toggle-left toggle-right arrow-right arrow-left arrow-up-right corner-down-left chevron-left chevron-right chevron-up chevron-down maximize minimize scissors copy clipboard clipboard-paste undo-2 link external-link plus minus x check search eye eye-off focus scan-face aperture" },
  { name: tr("Zabawa"), icon: "gamepad-2", items: "gamepad-2 joystick swords trophy crown ghost skull party-popper gift star heart sparkles sparkle zap flame rocket dumbbell bike footprints smile wand-sparkles shapes blocks box boxes component" },
  { name: tr("Dom i życie"), icon: "house", items: "house bed lamp lamp-desk door-open door-closed fan thermometer lightbulb coffee pizza utensils beer wine cake dog cat leaf trees mountain sailboat car plane map-pin compass sunrise sunset cloud cloud-moon droplet baby graduation-cap user users" },
];
const listed = new Set(ICON_SETS.flatMap((s) => s.items.split(" ")));
ICON_SETS.push({ name: tr("Pozostałe"), icon: "ellipsis", items: ICON_NAMES.filter((n) => !listed.has(n)).join(" ") });
for (const s of ICON_SETS) s.list = s.items.split(" ").filter((n) => ICON_NAMES.includes(n));

const ICON_WORDS = {
  play: tr("odtwórz start graj"), pause: tr("pauza"), "skip-forward": tr("następny dalej"), "skip-back": tr("poprzedni wstecz"), square: tr("stop kwadrat"),
  "volume-2": tr("głośno głośność dźwięk"), "volume-1": tr("ciszej głośność"), "volume-x": tr("wycisz cisza mute"), music: tr("muzyka nuta spotify"), "disc-3": tr("płyta album"),
  mic: tr("mikrofon"), "mic-off": tr("mikrofon wycisz"), headphones: tr("słuchawki"), speaker: tr("głośnik"), radio: "radio", film: "film", video: tr("wideo kamera nagrywanie"), camera: tr("aparat zdjęcie"),
  tv: tr("telewizor"), globe: tr("internet przeglądarka www świat"), folder: tr("folder katalog"), "folder-open": tr("folder otwarty eksplorator"), "file-text": tr("plik dokument"),
  mail: tr("poczta email"), "message-circle": tr("czat wiadomość discord"), phone: tr("telefon"), calculator: tr("kalkulator"), "notebook-pen": tr("notatnik notatka"),
  code: tr("kod programowanie"), "square-terminal": tr("terminal konsola powershell"), terminal: tr("terminal konsola"), bot: tr("bot robot ai"), brain: tr("mózg ai"),
  calendar: tr("kalendarz"), clock: tr("zegar godzina czas"), "alarm-clock": tr("budzik alarm"), timer: tr("minutnik stoper"), image: tr("obraz zdjęcie"), palette: tr("paleta kolory"),
  power: tr("zasilanie wyłącz"), lock: tr("kłódka zablokuj"), "lock-open": tr("odblokuj"), monitor: tr("monitor ekran pulpit"), "monitor-off": tr("wyłącz ekran"), moon: tr("noc uśpij sen"),
  sun: tr("dzień słońce jasność"), settings: tr("ustawienia"), cog: tr("ustawienia zębatka"), wrench: tr("klucz narzędzia"), cpu: tr("procesor cpu"), "memory-stick": tr("pamięć ram"),
  "hard-drive": tr("dysk"), battery: tr("bateria"), wifi: tr("sieć wifi internet"), bluetooth: "bluetooth", activity: tr("aktywność wydajność"), gauge: tr("wskaźnik licznik"),
  "refresh-cw": tr("odśwież"), "rotate-cw": tr("restart ponownie"), trash: tr("kosz"), "trash-2": tr("kosz usuń"), download: tr("pobierz pobrane"), upload: tr("wyślij"), save: tr("zapisz"),
  printer: tr("drukarka"), "screen-share": tr("udostępnij ekran"), webcam: tr("kamerka"), shield: tr("tarcza ochrona"), "key-round": tr("klucz hasło"), bell: tr("dzwonek powiadomienie"),
  keyboard: tr("klawiatura skrót"), mouse: tr("mysz"), "mouse-pointer-click": tr("klik kursor"), hand: tr("dłoń ręka"), command: tr("polecenie skrót"), layers: tr("warstwy strony"),
  "layout-grid": tr("siatka"), "layout-dashboard": tr("panel widżet"), "sliders-horizontal": tr("suwaki regulacja"), scissors: tr("nożyczki wycinek"), copy: tr("kopiuj"),
  clipboard: tr("schowek"), "clipboard-paste": tr("wklej schowek"), "undo-2": tr("cofnij"), link: tr("link łącze"), "external-link": tr("otwórz link"), search: tr("szukaj lupa"),
  eye: tr("oko widok"), "gamepad-2": tr("gra pad konsola"), joystick: tr("joystick gra"), swords: tr("miecze walka"), trophy: tr("puchar nagroda"), crown: tr("korona"),
  ghost: tr("duch"), skull: tr("czaszka"), "party-popper": tr("impreza konfetti"), gift: tr("prezent"), star: tr("gwiazda ulubione"), heart: tr("serce"), sparkles: tr("iskry magia"),
  zap: tr("błyskawica szybko"), flame: tr("ogień"), rocket: tr("rakieta start uruchom"), dumbbell: tr("siłownia trening"), house: tr("dom"), bed: tr("łóżko sen"), lamp: tr("lampa światło"),
  lightbulb: tr("żarówka pomysł światło"), coffee: tr("kawa przerwa"), pizza: tr("pizza jedzenie"), utensils: tr("jedzenie obiad"), beer: tr("piwo"), dog: tr("pies"), cat: tr("kot"),
  car: tr("auto samochód"), plane: tr("samolot"), "map-pin": tr("mapa pinezka"), cloud: tr("chmura"), user: tr("użytkownik osoba"), users: tr("ludzie zespół"), workflow: tr("makro przepływ"),
  "list-checks": tr("lista zadania"), "wand-sparkles": tr("różdżka magia"), smile: tr("uśmiech emoji"), "calendar-clock": tr("harmonogram"), history: tr("historia"),
};

const RECENT_KEY = "deckly-recent-icons";
const recent = () => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]").slice(0, 16);
  } catch {
    return [];
  }
};
function remember(token) {
  const list = [token, ...recent().filter((t) => t !== token)].slice(0, 16);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
  }
}

export function openIconPicker({ anchor, value = {}, onPick, allowNone = true, title = tr("Ikona przycisku") }) {
  const currentToken = value.icon ? `i:${value.icon}` : "";

  return openPopover({
    anchor,
    title,
    width: 380,
    className: "ipick-pop",
    content: (ctrl) => {
      const search = h("input", { class: "input", type: "search", placeholder: tr("Szukaj, np. muzyka, kawa, zablokuj…"), autocomplete: "off", spellcheck: "false", enterkeyhint: "search", "aria-label": tr("Szukaj ikony") });
      const cats = h("div", { class: "ipick-cats", role: "tablist", "aria-label": tr("Kategorie") });
      const body = h("div", { class: "ipick-body" });
      function pick(token) {
        haptic(8);
        remember(token);
        onPick?.({ icon: token.slice(2), emoji: "" });
        ctrl.close();
      }

      const cell = (token) => {
        const v = token.slice(2);
        return h(
          "button",
          {
            class: "ipick-cell",
            type: "button",
            "data-tip": ICON_WORDS[v]?.split(" ")[0] || v,
            "aria-label": tr`Ikona ${ICON_WORDS[v]?.split(" ")[0] || v}`,
            "aria-selected": String(token === currentToken),
            onClick: () => pick(token),
          },
          icon(v)
        );
      };

      const section = (title, tokens, id) =>
        tokens.length ? h("section", { dataset: { sec: id || title } }, h("div", { class: "ipick-title", text: title }), h("div", { class: "ipick-grid" }, tokens.map(cell))) : null;

      function render() {
        const q = fold(search.value.trim());
        body.replaceChildren();
        cats.replaceChildren();
        body.scrollTop = 0;
        if (q) {
          cats.hidden = true;
          const icons = ICON_NAMES.filter((n) => fold(`${n.replace(/-/g, " ")} ${ICON_WORDS[n] || ""}`).includes(q)).map((n) => `i:${n}`);
          if (icons.length) body.append(section(tr("Ikony"), icons));
          else body.append(h("div", { class: "list-empty", text: tr("Nic nie znaleziono. Spróbuj innego słowa.") }));
          return;
        }
        cats.hidden = false;
        const rec = recent().filter((t) => t.startsWith("i:") && ICON_NAMES.includes(t.slice(2)));
        const sets = ICON_SETS.map((s) => ({ name: s.name, icon: s.icon, tokens: s.list.map((n) => `i:${n}`) }));
        if (rec.length) sets.unshift({ name: tr("Ostatnio używane"), icon: "history", tokens: rec });
        for (const s of sets) {
          cats.append(
            h(
              "button",
              {
                class: "ipick-cat",
                type: "button",
                role: "tab",
                "data-tip": s.name,
                "aria-label": s.name,
                onClick: (e) => {
                  cats.querySelectorAll(".ipick-cat").forEach((c) => c.setAttribute("aria-selected", "false"));
                  e.currentTarget.setAttribute("aria-selected", "true");
                  body.querySelector(`[data-sec="${CSS.escape(s.name)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
                },
              },
              icon(s.icon)
            )
          );
          body.append(section(s.name, s.tokens));
        }
        cats.firstElementChild?.setAttribute("aria-selected", "true");
      }

      search.addEventListener("input", render);
      render();
      if (finePointer() && !ctrl.isSheet) requestAnimationFrame(() => search.focus());

      const foot = allowNone
        ? h(
            "div",
            { class: "pop-foot" },
            h(
              "button",
              {
                class: "btn btn-ghost btn-sm",
                type: "button",
                onClick: () => {
                  onPick?.({ icon: "", emoji: "" });
                  ctrl.close();
                },
              },
              icon("x"),
              tr("Bez ikony")
            )
          )
        : null;

      return h("div", { class: "ipick" }, h("div", { class: "ipick-head" }, search, cats), body, foot);
    },
  });
}
