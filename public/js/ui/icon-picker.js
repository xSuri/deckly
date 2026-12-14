import { h, icon, ICON_NAMES, fold, finePointer, haptic } from "../utils.js";
import { openPopover } from "./popover.js";

const ICON_SETS = [
  { name: "Media", icon: "music", items: "play pause skip-forward skip-back square volume-2 volume-1 volume-x music disc-3 list-music mic mic-off mic-vocal headphones speaker radio podcast audio-lines waves shuffle repeat fast-forward rewind circle-play circle-pause circle-stop square-play film clapperboard video camera tv tv-minimal-play cast airplay keyboard-music" },
  { name: "Programista", icon: "code", items: "code braces square-terminal terminal git-branch folder-code server database network ethernet-port bot brain cpu microchip circuit-board hard-drive monitor-cog boxes package blocks component hash list-checks workflow" },
  { name: "Aplikacje", icon: "app-window", items: "globe app-window folder folder-open file-text mail message-circle phone calculator notebook-pen book-open newspaper code braces square-terminal terminal bot brain calendar calendar-days calendar-clock calendar-check clock alarm-clock timer hourglass image palette brush paintbrush pen-tool pipette shopping-cart briefcase archive package bookmark tag send share-2" },
  { name: "System", icon: "power", items: "power circle-power lock lock-open monitor monitor-off moon sun moon-star eclipse settings cog wrench hammer cpu memory-stick hard-drive server plug battery wifi wifi-off bluetooth signal activity gauge heart-pulse refresh-cw rotate-cw rotate-ccw trash trash-2 download upload save printer scan-line screen-share screen-share-off webcam cctv shield shield-check shield-alert key-round bell bell-ring vibrate smartphone tablet laptop" },
  { name: "Sterowanie", icon: "keyboard", items: "keyboard mouse mouse-pointer-click pointer hand hand-metal move command layers layout-grid layout-dashboard grid-2x2 columns-2 panels-top-left sliders-horizontal toggle-left toggle-right arrow-right arrow-left arrow-up-right corner-down-left chevron-left chevron-right chevron-up chevron-down maximize minimize scissors copy clipboard clipboard-paste undo-2 link external-link plus minus x check search eye eye-off focus scan-face aperture" },
  { name: "Zabawa", icon: "gamepad-2", items: "gamepad-2 joystick swords trophy crown ghost skull party-popper gift star heart sparkles sparkle zap flame rocket dumbbell bike footprints smile wand-sparkles shapes blocks box boxes component" },
  { name: "Dom i życie", icon: "house", items: "house bed lamp lamp-desk door-open door-closed fan thermometer lightbulb coffee pizza utensils beer wine cake dog cat leaf trees mountain sailboat car plane map-pin compass sunrise sunset cloud cloud-moon droplet baby graduation-cap user users" },
];
const listed = new Set(ICON_SETS.flatMap((s) => s.items.split(" ")));
ICON_SETS.push({ name: "Pozostałe", icon: "ellipsis", items: ICON_NAMES.filter((n) => !listed.has(n)).join(" ") });
for (const s of ICON_SETS) s.list = s.items.split(" ").filter((n) => ICON_NAMES.includes(n));

const ICON_PL = {
  play: "odtwórz start graj", pause: "pauza", "skip-forward": "następny dalej", "skip-back": "poprzedni wstecz", square: "stop kwadrat",
  "volume-2": "głośno głośność dźwięk", "volume-1": "ciszej głośność", "volume-x": "wycisz cisza mute", music: "muzyka nuta spotify", "disc-3": "płyta album",
  mic: "mikrofon", "mic-off": "mikrofon wycisz", headphones: "słuchawki", speaker: "głośnik", radio: "radio", film: "film", video: "wideo kamera nagrywanie", camera: "aparat zdjęcie",
  tv: "telewizor", globe: "internet przeglądarka www świat", folder: "folder katalog", "folder-open": "folder otwarty eksplorator", "file-text": "plik dokument",
  mail: "poczta email", "message-circle": "czat wiadomość discord", phone: "telefon", calculator: "kalkulator", "notebook-pen": "notatnik notatka",
  code: "kod programowanie", "square-terminal": "terminal konsola powershell", terminal: "terminal konsola", bot: "bot robot ai", brain: "mózg ai",
  calendar: "kalendarz", clock: "zegar godzina czas", "alarm-clock": "budzik alarm", timer: "minutnik stoper", image: "obraz zdjęcie", palette: "paleta kolory",
  power: "zasilanie wyłącz", lock: "kłódka zablokuj", "lock-open": "odblokuj", monitor: "monitor ekran pulpit", "monitor-off": "wyłącz ekran", moon: "noc uśpij sen",
  sun: "dzień słońce jasność", settings: "ustawienia", cog: "ustawienia zębatka", wrench: "klucz narzędzia", cpu: "procesor cpu", "memory-stick": "pamięć ram",
  "hard-drive": "dysk", battery: "bateria", wifi: "sieć wifi internet", bluetooth: "bluetooth", activity: "aktywność wydajność", gauge: "wskaźnik licznik",
  "refresh-cw": "odśwież", "rotate-cw": "restart ponownie", trash: "kosz", "trash-2": "kosz usuń", download: "pobierz pobrane", upload: "wyślij", save: "zapisz",
  printer: "drukarka", "screen-share": "udostępnij ekran", webcam: "kamerka", shield: "tarcza ochrona", "key-round": "klucz hasło", bell: "dzwonek powiadomienie",
  keyboard: "klawiatura skrót", mouse: "mysz", "mouse-pointer-click": "klik kursor", hand: "dłoń ręka", command: "polecenie skrót", layers: "warstwy strony",
  "layout-grid": "siatka", "layout-dashboard": "panel widżet", "sliders-horizontal": "suwaki regulacja", scissors: "nożyczki wycinek", copy: "kopiuj",
  clipboard: "schowek", "clipboard-paste": "wklej schowek", "undo-2": "cofnij", link: "link łącze", "external-link": "otwórz link", search: "szukaj lupa",
  eye: "oko widok", "gamepad-2": "gra pad konsola", joystick: "joystick gra", swords: "miecze walka", trophy: "puchar nagroda", crown: "korona",
  ghost: "duch", skull: "czaszka", "party-popper": "impreza konfetti", gift: "prezent", star: "gwiazda ulubione", heart: "serce", sparkles: "iskry magia",
  zap: "błyskawica szybko", flame: "ogień", rocket: "rakieta start uruchom", dumbbell: "siłownia trening", house: "dom", bed: "łóżko sen", lamp: "lampa światło",
  lightbulb: "żarówka pomysł światło", coffee: "kawa przerwa", pizza: "pizza jedzenie", utensils: "jedzenie obiad", beer: "piwo", dog: "pies", cat: "kot",
  car: "auto samochód", plane: "samolot", "map-pin": "mapa pinezka", cloud: "chmura", user: "użytkownik osoba", users: "ludzie zespół", workflow: "makro przepływ",
  "list-checks": "lista zadania", "wand-sparkles": "różdżka magia", smile: "uśmiech emoji", "calendar-clock": "harmonogram", history: "historia",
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

export function openIconPicker({ anchor, value = {}, onPick, allowNone = true, title = "Ikona przycisku" }) {
  const currentToken = value.icon ? `i:${value.icon}` : "";

  return openPopover({
    anchor,
    title,
    width: 380,
    className: "ipick-pop",
    content: (ctrl) => {
      const search = h("input", { class: "input", type: "search", placeholder: "Szukaj, np. muzyka, kawa, zablokuj…", autocomplete: "off", spellcheck: "false", enterkeyhint: "search", "aria-label": "Szukaj ikony" });
      const cats = h("div", { class: "ipick-cats", role: "tablist", "aria-label": "Kategorie" });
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
            "data-tip": ICON_PL[v]?.split(" ")[0] || v,
            "aria-label": `Ikona ${ICON_PL[v]?.split(" ")[0] || v}`,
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
          const icons = ICON_NAMES.filter((n) => fold(`${n.replace(/-/g, " ")} ${ICON_PL[n] || ""}`).includes(q)).map((n) => `i:${n}`);
          if (icons.length) body.append(section("Ikony", icons));
          else body.append(h("div", { class: "list-empty", text: "Nic nie znaleziono. Spróbuj innego słowa." }));
          return;
        }
        cats.hidden = false;
        const rec = recent().filter((t) => t.startsWith("i:") && ICON_NAMES.includes(t.slice(2)));
        const sets = ICON_SETS.map((s) => ({ name: s.name, icon: s.icon, tokens: s.list.map((n) => `i:${n}`) }));
        if (rec.length) sets.unshift({ name: "Ostatnio używane", icon: "history", tokens: rec });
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
              "Bez ikony"
            )
          )
        : null;

      return h("div", { class: "ipick" }, h("div", { class: "ipick-head" }, search, cats), body, foot);
    },
  });
}
