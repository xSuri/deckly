import { plural } from "./utils.js";
import { tr, lowerFirst } from "./i18n.js";
import { byOs, can, offers, onMac, onWindows } from "./platform.js";

export const COLORS = [
  { value: "cyan", label: tr("Turkus") },
  { value: "blue", label: tr("Niebieski") },
  { value: "violet", label: tr("Fiolet") },
  { value: "pink", label: tr("Róż") },
  { value: "rose", label: tr("Malina") },
  { value: "orange", label: tr("Pomarańcz") },
  { value: "gold", label: tr("Złoty") },
  { value: "lime", label: tr("Limonka") },
  { value: "green", label: tr("Zielony") },
  { value: "slate", label: tr("Grafit") },
].map((c) => ({ ...c, hex: `var(--${c.value})` }));

export const MAX_SPAN = 6;

export function parseSize(size) {
  const m = /^([1-6])x([1-6])$/.exec(String(size || ""));
  return m ? [Number(m[1]), Number(m[2])] : [1, 1];
}
export const sizeLabel = (size) => parseSize(size).join(" × ");

export const MEDIA_KEYS = [
  { value: "playpause", label: tr("Odtwórz / pauza"), icon: "play" },
  { value: "pause", label: tr("Tylko pauza"), icon: "pause", desc: tr("Zatrzymuje, nigdy nie wznawia") },
  { value: "next", label: tr("Następny utwór"), icon: "skip-forward" },
  { value: "prev", label: tr("Poprzedni utwór"), icon: "skip-back" },
  { value: "stop", label: tr("Zatrzymaj"), icon: "square" },
  { value: "shuffle", label: tr("Losowo (wł. / wył.)"), icon: "shuffle" },
  { value: "repeat", label: tr("Powtarzanie (zmień tryb)"), icon: "repeat" },
];

export const VOLUME_KEYS = [
  { value: "up", label: tr("Głośniej"), icon: "volume-2" },
  { value: "down", label: tr("Ciszej"), icon: "volume-1" },
  { value: "mute", label: tr("Wycisz / przywróć"), icon: "volume-x" },
  { value: "set", label: tr("Ustaw poziom"), icon: "sliders-horizontal" },
];

const ALL_SYSTEM_KEYS = [
  { value: "lock", label: tr("Zablokuj komputer"), icon: "lock", desc: onWindows ? tr("Jak Win + L") : tr("Ekran poprosi o hasło") },
  { value: "displayoff", label: tr("Wyłącz ekran"), icon: "monitor-off", desc: tr("Monitor gaśnie, komputer działa") },
  { value: "sleep", label: tr("Uśpij"), icon: "moon", desc: tr("Tryb uśpienia") },
  { value: "emptybin", label: tr("Opróżnij kosz"), icon: "trash-2", desc: tr("Bez pytania o potwierdzenie") },
  { value: "restart", label: tr("Uruchom ponownie"), icon: "rotate-cw", desc: tr("Po 5 sekundach"), danger: true },
  { value: "shutdown", label: tr("Wyłącz komputer"), icon: "power", desc: tr("Po 5 sekundach"), danger: true },
  { value: "abort", label: tr("Anuluj wyłączenie"), icon: "circle-x", desc: tr("Zatrzymuje restart albo wyłączenie") },
  { value: "dnsflush", label: tr("Wyczyść DNS"), icon: "globe", desc: tr("Gdy strona nie chce się otworzyć po zmianie adresu"), group: "dev" },
  { value: "explorer", label: tr("Restart Eksploratora"), icon: "refresh-cw", desc: tr("Zawieszony pasek zadań albo pulpit"), group: "dev" },
  { value: "wslstop", label: tr("Zatrzymaj WSL"), icon: "square-terminal", desc: tr("Zwalnia pamięć po pracy w Linuksie"), group: "dev" },
  { value: "power-high", label: tr("Plan: wydajność"), icon: "rocket", desc: tr("Plan zasilania na pełną moc"), group: "dev" },
  { value: "power-balanced", label: tr("Plan: zrównoważony"), icon: "gauge", desc: tr("Zwykły plan zasilania"), group: "dev" },
  { value: "power-saver", label: tr("Plan: oszczędzanie"), icon: "leaf", desc: tr("Mniej mocy, dłużej na baterii"), group: "dev" },
  { value: "audiofix", label: tr("Napraw dźwięk"), icon: "volume-2", desc: tr("Ponowne uruchomienie usługi dźwięku Windows"), admin: true },
  { value: "dockerfix", label: tr("Restart Dockera"), icon: "box", desc: tr("Usługa Docker Desktop"), admin: true },
  { value: "wslfix", label: tr("Restart usługi WSL"), icon: "refresh-cw", desc: tr("Gdy WSL przestał odpowiadać"), admin: true },
];
export const SYSTEM_KEYS = ALL_SYSTEM_KEYS.filter((s) => offers("system", s.value));

export const FAN_PROFILES = [
  { value: "quiet", label: tr("Cicho"), icon: "moon", desc: tr("Wolniej, póki nie jest ciepło") },
  { value: "balanced", label: tr("Zrównoważony"), icon: "gauge", desc: tr("Chłodniej przy pracy") },
  { value: "full", label: tr("Pełne obroty"), icon: "flame", desc: tr("Najmocniejsze chłodzenie") },
  { value: "custom", label: tr("Własna krzywa"), icon: "chart-line", desc: tr("Ustawiona na karcie Wentylatory") },
  { value: "auto", label: "BIOS", icon: "cpu", desc: tr("Oddaj sterowanie płycie głównej") },
];

export const WIDGETS = [
  { value: "nowplaying", label: tr("Teraz odtwarzane"), icon: "disc-3", desc: tr("Okładka, tytuł, postęp i sterowanie"), size: "2x2", color: "violet" },
  { value: "volume", label: tr("Głośność"), icon: "volume-2", desc: tr("Suwak głośności systemu i wyciszenie"), size: "2x1", color: "blue" },
  { value: "clock", label: tr("Zegar"), icon: "clock", desc: tr("Godzina i data"), size: "2x1", color: "cyan" },
  { value: "stats", label: tr("Wydajność"), icon: "activity", desc: tr("Procesor, pamięć i karta graficzna; większy kafelek pokaże też procesy, dyski i sieć"), size: "2x2", color: "green" },
  { value: "mixer", label: tr("Mikser"), icon: "audio-lines", desc: tr("Głośność każdej aplikacji osobno, wyjście dźwięku i mikrofon"), size: "2x2", color: "blue" },
  { value: "timer", label: tr("Minutnik"), icon: "timer", desc: tr("Odliczanie z pierścieniem; po czasie może np. zatrzymać muzykę"), size: "2x1", color: "orange" },
  { value: "devservers", label: tr("Serwery"), icon: "server", desc: tr("Programy i bazy danych na portach komputera (np. npm run dev, PostgreSQL): otwórz albo zatrzymaj"), size: "2x2", color: "green" },
  { value: "projects", label: tr("Projekty"), icon: "folder-open", desc: tr("Ostatnie foldery z VS Code z gałęzią Git i liczbą zmian; terminal i Claude Code w folderze"), size: "2x2", color: "blue" },
  { value: "claude", label: "Claude", icon: "bot", desc: tr("Limity Claude Code (5 godzin i tydzień) i sesje: co pracuje, co czeka na Ciebie"), size: "2x2", color: "orange" },
  { value: "codex", label: "Codex", icon: "bot", desc: tr("Limity ChatGPT i sesje Codexa: co pracuje, co czeka na Ciebie"), size: "2x2", color: "violet" },
  { value: "github", label: "GitHub", icon: "git-pull-request", desc: tr("Twoje PR-y, wyniki testów i prośby o sprawdzenie. Dotknięcie otwiera stronę na komputerze"), size: "2x2", color: "violet" },
  { value: "focus", label: tr("Skupienie"), icon: "focus", desc: tr("Praca bez powiadomień przez wybrany czas i podsumowanie tygodnia"), size: "2x1", color: "orange" },
  { value: "sites", label: tr("Monitor stron"), icon: "globe", desc: tr("Czy strony klientów działają: sam co kilka minut albo tylko po kliknięciu"), size: "2x2", color: "cyan" },
  { value: "calendar", label: tr("Kalendarz"), icon: "calendar-days", desc: tr("Najbliższe spotkania i przycisk, który otwiera rozmowę"), size: "2x2", color: "blue" },
  { value: "worktime", label: tr("Czas pracy"), icon: "hourglass", desc: tr("Ile czasu poszło dziś na każdy projekt"), size: "2x2", color: "gold" },
].filter((w) => canDo({ type: "widget", widget: w.value }));

export const AUDIO_OPS = [
  { value: "output", label: tr("Wyjście dźwięku"), icon: "speaker", desc: tr("Przełącza na wybrane głośniki lub słuchawki") },
  { value: "cycle", label: tr("Następne wyjście"), icon: "repeat", desc: tr("Po kolei przez wszystkie urządzenia") },
  { value: "mic", label: tr("Mikrofon"), icon: "mic", desc: tr("Wycisza lub włącza mikrofon; kafelek świeci na czerwono, gdy wyciszony") },
  { value: "appmute", label: tr("Wycisz aplikację"), icon: "volume-x", desc: tr("Np. tylko przeglądarkę albo grę") },
  { value: "appvol", label: tr("Głośność aplikacji"), icon: "sliders-horizontal", desc: tr("Ustawia poziom; przytrzymaj kafelek i przesuń, aby regulować") },
].filter((o) => canDo({ type: "audio", op: o.value }));

export const MUTE_MODES = [
  { value: "toggle", label: tr("Przełącz") },
  { value: "mute", label: tr("Wycisz") },
  { value: "unmute", label: tr("Włącz") },
];

export const TIMER_THEN = [
  { value: "none", label: tr("Tylko powiadomienie"), icon: "bell" },
  { value: "pause", label: tr("Zatrzymaj muzykę"), icon: "pause" },
  { value: "lock", label: tr("Zablokuj komputer"), icon: "lock" },
  { value: "displayoff", label: tr("Wygaś ekran"), icon: "monitor-off" },
  { value: "sleep", label: tr("Uśpij komputer"), icon: "moon" },
  { value: "button", label: tr("Uruchom przycisk"), icon: "mouse-pointer-click" },
];

export const PLACES = [
  { value: "left", label: tr("Lewa połowa"), icon: "panel-left" },
  { value: "right", label: tr("Prawa połowa"), icon: "panel-right" },
  { value: "top", label: tr("Górna połowa"), icon: "panel-top" },
  { value: "bottom", label: tr("Dolna połowa"), icon: "panel-bottom" },
  { value: "center", label: tr("Na środku"), icon: "app-window" },
  { value: "max", label: tr("Na cały ekran"), icon: "maximize-2" },
  { value: "next", label: tr("Na drugi ekran"), icon: "monitor" },
  { value: "min", label: tr("Schowaj na pasek"), icon: "minus" },
];

const HOLE = /(\$?)\{([\p{L}\d][\p{L}\d _-]{0,29})\}/gu;
export const ASK_FIELD = { ps: "command", terminal: "command", task: "command", text: "text" };
export const askNames = (text) => [...new Set([...String(text || "").matchAll(HOLE)].filter((m) => !m[1]).map((m) => m[2]))].slice(0, 4);
export const fillHoles = (text, values) => String(text || "").replace(HOLE, (all, code, name) => (code ? all : values[name] || all));

export const TOOLS = [
  { value: "touchpad", label: tr("Touchpad i klawiatura"), icon: "mouse-pointer-2", desc: tr("Steruj kursorem komputera palcem") },
  { value: "clipboard", label: tr("Schowek"), icon: "clipboard", desc: tr("Wyślij tekst lub link na komputer i z powrotem") },
  { value: "timer", label: tr("Nowy minutnik"), icon: "timer", desc: tr("Szybkie odliczanie z akcją na koniec") },
  { value: "mixer", label: tr("Mikser"), icon: "audio-lines", desc: tr("Głośność aplikacji na pełnym ekranie") },
  { value: "projects", label: tr("Wybór projektu"), icon: "folder-open", desc: tr("Lista projektów z VS Code: otwórz, terminal, Git") },
  { value: "scene", label: tr("Preset z obecnego stanu"), icon: "clapperboard", desc: tr("Obecna głośność, wyjście, światła i programy jako jeden przycisk") },
];

export function minutesText(m) {
  const n = Math.max(0, Math.round(Number(m) || 0));
  if (n < 60) return tr`${n} min`;
  const hh = Math.floor(n / 60);
  const mm = n % 60;
  return mm ? tr`${hh} h ${mm} min` : tr`${hh} h`;
}

export const ACTION_TYPES = {
  open: { label: tr("Uruchom"), desc: tr("Program, plik, folder, strona WWW. Też zamykanie programu"), icon: "rocket", color: "cyan" },
  media: { label: tr("Multimedia"), desc: tr("Odtwórz, pauza, następny, poprzedni"), icon: "music", color: "violet" },
  volume: { label: tr("Głośność"), desc: tr("Głośniej, ciszej, wycisz, ustaw poziom"), icon: "volume-2", color: "blue" },
  hotkey: { label: tr("Skrót klawiszowy"), desc: byOs({ macos: tr("Np. Cmd + C, Cmd + Tab, Ctrl + ↑"), linux: tr("Np. Ctrl + C, Super, Alt + Tab"), other: tr("Np. Ctrl + C, Win + D, Alt + Tab") }), icon: "keyboard", color: "gold" },
  text: { label: tr("Wpisz tekst"), desc: tr("Wpisuje tekst tam, gdzie jest kursor"), icon: "type", color: "lime" },
  system: { label: "System", desc: tr("Blokada, uśpienie, wyłączenie"), icon: "power", color: "rose" },
  macro: { label: "Preset", desc: tr("Zestaw na okazję: programy, terminale, dźwięk, światło (makro)"), icon: "workflow", color: "pink" },
  smart: { label: tr("Smarthome"), desc: tr("Lampki, taśmy LED, gniazdka (Smart Life)"), icon: "lightbulb", color: "gold" },
  audio: { label: tr("Dźwięk"), desc: tr("Wyjście, mikrofon, głośność aplikacji"), icon: "speaker", color: "blue" },
  timer: { label: tr("Minutnik"), desc: tr("Odliczanie, a na koniec np. pauza"), icon: "timer", color: "orange" },
  focus: { label: tr("Skupienie"), desc: tr("Przez wybrany czas powiadomienia czekają, a na koniec wraca dźwięk"), icon: "focus", color: "orange" },
  fans: { label: tr("Wentylatory"), desc: tr("Profil chłodzenia: cicho, pełne obroty, własna krzywa"), icon: "fan", color: "cyan" },
  service: { label: tr("Usługa"), desc: tr("Baza danych i inne usługi: włącz albo wyłącz jednym przyciskiem"), icon: "database", color: "blue" },
  widget: { label: tr("Widżet"), desc: tr("Muzyka, mikser, zegar, minutnik"), icon: "layout-dashboard", color: "green" },
  tool: { label: tr("Narzędzie"), desc: tr("Touchpad, schowek, preset ze stanu"), icon: "mouse-pointer-2", color: "cyan" },
  page: { label: tr("Przejdź do strony"), desc: tr("Przełącza stronę panelu"), icon: "layers", color: "slate" },
  terminal: { label: "Terminal", desc: onWindows ? tr("PowerShell w folderze z gotowym poleceniem") : tr("Terminal w folderze z gotowym poleceniem"), icon: "terminal", color: "green" },
  task: { label: tr("Polecenie z wynikiem"), desc: tr("Np. testy albo build: kafelek pokaże, czy się udało i ile trwało"), icon: "list-checks", color: "lime" },
  layout: { label: tr("Układ okna"), desc: tr("Połowa ekranu, środek, cały ekran, drugi monitor"), icon: "columns-2", color: "violet" },
  ps: { label: onWindows ? tr("PowerShell w tle") : tr("Skrypt w tle"), desc: tr("Skrypt bez okna, wynik w powiadomieniu"), icon: "square-terminal", color: "orange", advanced: true },
};

export function canDo(a) {
  switch (a?.type) {
    case "open": return !a.admin || can("admin");
    case "terminal": return can("terminal") && (!a.admin || can("admin"));
    case "system": return offers("system", a.key);
    case "service": return offers("services", a.name || "");
    case "fans": return can("fans");
    case "layout": return can("layout");
    case "hotkey":
    case "text": return can("keys");
    case "media": return can("media");
    case "audio": return can({ output: "outputs", cycle: "outputs", mic: "mic" }[a.op] || "mixer");
    case "widget": return a.widget !== "mixer" || can("mixer");
    case "tool": return a.tool === "touchpad" ? can("mouse") : a.tool === "mixer" ? can("mixer") : true;
    case "macro": return (a.steps || []).every((s) => canDo(s.action));
    default: return true;
  }
}

const HAS_SERVICES = offers("services", "postgres");
const offered = (t) => (t !== "fans" || can("fans")) && (t !== "service" || HAS_SERVICES) && (t !== "layout" || can("layout"));

export const TYPE_ORDER = ["open", "terminal", "task", "service", "media", "volume", "audio", "hotkey", "text", "layout", "system", "fans", "smart", "timer", "focus", "macro", "widget", "tool", "page", "ps"].filter(offered);
const TYPE_ART = new Set(["open", "terminal", "media", "volume", "audio", "hotkey", "text", "system", "smart", "timer", "macro", "widget"]);
export const typeArt = (t) => (TYPE_ART.has(t) ? `img/types/${t}.png` : null);
export const MACRO_STEP_TYPES = ["open", "terminal", "service", "media", "volume", "audio", "hotkey", "text", "layout", "system", "fans", "smart", "timer", "ps"].filter(offered);

export const SERVICES = [{ value: "postgres", label: "PostgreSQL", desc: tr("Baza danych"), icon: "database" }];
export const SERVICE_OPS = [
  { value: "toggle", label: tr("Włącz albo wyłącz"), desc: tr("Jedno dotknięcie zmienia stan, kafelek pokazuje, czy działa"), icon: "toggle-right" },
  { value: "start", label: tr("Włącz"), desc: tr("Uruchamia usługę"), icon: "play" },
  { value: "stop", label: tr("Wyłącz"), desc: tr("Zatrzymuje usługę"), icon: "square" },
  { value: "restart", label: tr("Uruchom ponownie"), desc: tr("Zatrzymuje i włącza"), icon: "rotate-cw" },
];

export const TERM_SHELLS = [
  { value: "auto", label: tr("Automatycznie"), desc: onWindows ? tr("PowerShell 7, jeśli jest, inaczej Windows PowerShell") : tr("Powłoka ustawiona w systemie"), icon: "circle-dot" },
  { value: "bash", label: "Bash", desc: "bash", icon: "terminal" },
  { value: "zsh", label: "Zsh", desc: "zsh", icon: "terminal" },
  { value: "fish", label: "Fish", desc: "fish", icon: "terminal" },
  { value: "pwsh", label: "PowerShell 7", desc: "pwsh.exe", icon: "terminal" },
  { value: "powershell", label: "Windows PowerShell", desc: tr("powershell.exe (wbudowany)"), icon: "square-terminal" },
  { value: "cmd", label: tr("Wiersz polecenia"), desc: tr("cmd.exe, polecenie zawsze się uruchamia"), icon: "hash" },
].filter((s) => offers("shells", s.value));
export const TERM_WINDOWS = [
  { value: "tab", label: tr("Nowa karta"), desc: onWindows ? tr("W otwartym Windows Terminal") : tr("W otwartym terminalu, jeśli to potrafi"), icon: "panels-top-left" },
  { value: "window", label: tr("Nowe okno"), desc: onWindows ? tr("Windows Terminal w osobnym oknie") : tr("Terminal w osobnym oknie"), icon: "app-window" },
  { value: "console", label: tr("Klasyczna konsola"), desc: tr("Bez Windows Terminal"), icon: "app-window-mac" },
].filter((w) => offers("termWindows", w.value));
export const folderName = (dir) => String(dir || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || String(dir || "");

export const SMART_OPS = [
  { value: "toggle", label: tr("Włącz / wyłącz"), short: tr("Przełącz"), icon: "power", desc: tr("Włącza wyłączoną lampę, wyłącza włączoną"), need: "switch", group: "power" },
  { value: "on", label: tr("Włącz"), short: tr("Włącz"), icon: "lightbulb", desc: tr("Zawsze włącza"), need: "switch", group: "power" },
  { value: "off", label: tr("Wyłącz"), short: tr("Wyłącz"), icon: "moon", desc: tr("Zawsze wyłącza"), need: "switch", group: "power" },
  { value: "sleep", label: tr("Wyłącz później"), short: tr("Wyłącz później"), icon: "timer", desc: tr("Wyłącznik czasowy w samej lampie, działa też przy wyłączonym komputerze"), need: "countdown", group: "power" },
  { value: "brightness", label: tr("Jasność"), short: tr("Ustaw"), icon: "sun", desc: tr("Konkretny poziom jasności"), need: "bright", group: "light" },
  { value: "brighter", label: tr("Jaśniej"), short: tr("Jaśniej"), icon: "plus", desc: tr("Każde dotknięcie trochę rozjaśnia"), need: "bright", group: "light" },
  { value: "dimmer", label: tr("Ciemniej"), short: tr("Ciemniej"), icon: "minus", desc: tr("Każde dotknięcie trochę przyciemnia"), need: "bright", group: "light" },
  { value: "color", label: tr("Kolor"), short: tr("Kolor"), icon: "palette", desc: tr("Wybrany kolor z jasnością albo gotowy nastrój"), need: "colour", group: "color" },
  { value: "cycle", label: tr("Kolejny kolor"), short: tr("Kolejny kolor"), icon: "repeat", desc: tr("Każde dotknięcie to następny kolor tęczy"), need: "colour", group: "color" },
  { value: "white", label: tr("Białe światło"), short: tr("Biel"), icon: "lightbulb", desc: tr("Z koloru wraca do białego światła"), need: "white", group: "color" },
  { value: "scene", label: tr("Scena z aplikacji"), short: tr("Scena"), icon: "layers", desc: tr("Scena ostatnio wybrana w aplikacji Smart Life"), need: "scene", group: "color" },
  { value: "open", label: tr("Otwórz"), short: tr("Otwórz"), icon: "door-open", desc: tr("Podnosi roletę albo otwiera bramę"), need: "cover", group: "move" },
  { value: "close", label: tr("Zamknij"), short: tr("Zamknij"), icon: "door-closed", desc: tr("Opuszcza roletę albo zamyka bramę"), need: "cover", group: "move" },
  { value: "stop", label: tr("Zatrzymaj"), short: tr("Zatrzymaj"), icon: "square", desc: tr("Zatrzymuje w tym miejscu"), need: "cover", group: "move" },
  { value: "run", label: tr("Uruchom"), short: tr("Uruchom"), icon: "play", desc: tr("Uruchamia scenę albo skrypt z Home Assistant"), need: "run", group: "run" },
];
const COVER_TOGGLE = { label: tr("Otwórz / zamknij"), short: tr("Przełącz"), icon: "arrow-down-up", desc: tr("Otwiera zamknięte, zamyka otwarte"), group: "move" };
export const isCover = (id) => /^ha-cover-/.test(String(id || ""));
export const isScene = (id) => /^ha-(scene|script)-/.test(String(id || ""));
export const smartOpsFor = (caps) => SMART_OPS.filter((o) => smartOpSupported(o.value, caps)).map((o) => (o.value === "toggle" && caps?.cover ? { ...o, ...COVER_TOGGLE } : o));
export const SMART_GROUPS = [
  { id: "power", label: tr("Zasilanie") },
  { id: "light", label: tr("Jasność") },
  { id: "color", label: tr("Kolor i tryb") },
  { id: "move", label: tr("Ruch") },
  { id: "run", label: tr("Uruchomienie") },
];

export const SMART_COLORS = ["#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#00c7be", "#007aff", "#5856d6", "#af52de", "#ff2d55", "#ffffff"];
export const SMART_COLOR_NAMES = [tr("Czerwony"), tr("Pomarańczowy"), tr("Żółty"), tr("Zielony"), tr("Turkusowy"), tr("Niebieski"), tr("Indygo"), tr("Fioletowy"), tr("Malinowy"), tr("Biały")];
export const SMART_MOODS = [
  { id: "morning", label: tr("Poranek"), icon: "sunrise", color: "#ffc65c", level: 80 },
  { id: "evening", label: tr("Wieczór"), icon: "sunset", color: "#ff8a3d", level: 45 },
  { id: "movie", label: tr("Kino"), icon: "film", color: "#3d5afe", level: 15 },
  { id: "night", label: tr("Na noc"), icon: "moon", color: "#ff4a1c", level: 5 },
  { id: "relax", label: tr("Relaks"), icon: "leaf", color: "#b05cff", level: 35 },
  { id: "focus", label: tr("Skupienie"), icon: "book-open", color: "#dcecff", level: 100 },
  { id: "sea", label: tr("Morze"), icon: "waves", color: "#00c7be", level: 60 },
  { id: "party", label: tr("Impreza"), icon: "party-popper", color: "#ff2d95", level: 100 },
];
export const SMART_CYCLE = [
  { h: 0, name: tr("czerwony") },
  { h: 30, name: tr("pomarańczowy") },
  { h: 55, name: tr("żółty") },
  { h: 120, name: tr("zielony") },
  { h: 180, name: tr("turkusowy") },
  { h: 220, name: tr("niebieski") },
  { h: 275, name: tr("fioletowy") },
  { h: 320, name: tr("różowy") },
];

export function smartDeviceIcon(category) {
  const c = String(category || "");
  if (["dj", "xdd", "fwd", "tyndj", "gyd"].includes(c)) return "lightbulb";
  if (["dd", "dc", "fsd", "tgq"].includes(c)) return "lamp-desk";
  if (["cz", "pc", "wkcz"].includes(c)) return "plug";
  if (["kg", "tgkg", "tdq", "clkg"].includes(c)) return "toggle-right";
  if (["fs", "fsd2", "kj"].includes(c)) return "fan";
  if (["wk", "wsdcg", "rs"].includes(c)) return "thermometer";
  if (c === "cover") return "door-open";
  if (c === "scene") return "clapperboard";
  if (c === "script") return "play";
  return "house";
}

export const smartOpSupported = (op, caps) => {
  const need = SMART_OPS.find((o) => o.value === op)?.need;
  if (!need) return true;
  if (!caps) return need !== "cover" && need !== "run";
  if (op === "toggle" && caps.cover) return true;
  if (need === "bright") return Boolean(caps.bright || caps.colour);
  if (need === "white" || need === "scene") return Array.isArray(caps.modes) ? caps.modes.includes(need) : need === "white" && Boolean(caps.mode);
  if (need === "countdown") return Boolean(caps.countdown);
  return Boolean(caps[need]);
};

export const LIMITS = { macroSteps: 25, stepDelayMs: 30000, macroTotalDelayMs: 120000, label: 40, panelName: 40, pages: 30, buttonsPerPage: 120 };

export const MODIFIERS = ["CTRL", "ALT", "SHIFT", "WIN"];

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

const MAC_LACKS = /^(PRINTSCREEN|PAUSE|SCROLLLOCK|F2[1-4]|(MEDIA|VOLUME|BROWSER)[A-Z]+)$/;

export const KEY_GROUPS = [
  { name: tr("Litery"), keys: range(26, (i) => String.fromCharCode(65 + i)) },
  { name: tr("Cyfry"), keys: range(10, String) },
  { name: tr("Funkcyjne"), keys: range(24, (i) => `F${i + 1}`) },
  { name: tr("Nawigacja i edycja"), keys: ["ENTER", "ESC", "TAB", "SPACE", "BACKSPACE", "DELETE", "INSERT", "HOME", "END", "PAGEUP", "PAGEDOWN", "LEFT", "UP", "RIGHT", "DOWN"] },
  { name: tr("Znaki"), keys: ["MINUS", "EQUALS", "BRACKETLEFT", "BRACKETRIGHT", "SEMICOLON", "QUOTE", "BACKSLASH", "COMMA", "PERIOD", "SLASH", "BACKQUOTE"] },
  { name: tr("Klawiatura numeryczna"), keys: [...range(10, (i) => `NUM${i}`), "NUMADD", "NUMSUBTRACT", "NUMMULTIPLY", "NUMDIVIDE", "NUMDECIMAL"] },
  { name: tr("Multimedia i przeglądarka"), keys: ["MEDIAPLAY", "MEDIANEXT", "MEDIAPREV", "MEDIASTOP", "VOLUMEUP", "VOLUMEDOWN", "VOLUMEMUTE", "BROWSERBACK", "BROWSERFORWARD", "BROWSERREFRESH", "BROWSERHOME"] },
  { name: tr("Inne"), keys: ["PRINTSCREEN", "PAUSE", "CAPSLOCK", "NUMLOCK", "SCROLLLOCK", "APPS"] },
]
  .map((g) => (onMac ? { ...g, keys: g.keys.filter((k) => !MAC_LACKS.test(k)) } : g))
  .filter((g) => g.keys.length);

const KEY_LABELS = {
  CTRL: tr("Ctrl"), ALT: onMac ? "Option" : "Alt", SHIFT: tr("Shift"), WIN: byOs({ macos: "Cmd", linux: "Super", other: "Win" }),
  ENTER: "Enter", ESC: tr("Esc"), TAB: "Tab", SPACE: tr("Spacja"), BACKSPACE: "Backspace", DELETE: tr("Delete"), INSERT: tr("Insert"),
  HOME: tr("Home"), END: tr("End"), PAGEUP: tr("PgUp"), PAGEDOWN: tr("PgDn"), LEFT: "←", UP: "↑", RIGHT: "→", DOWN: "↓",
  PRINTSCREEN: tr("PrtSc"), PAUSE: "Pause", CAPSLOCK: "Caps Lock", NUMLOCK: "Num Lock", SCROLLLOCK: "Scroll Lock", APPS: tr("Menu"),
  MINUS: "-", EQUALS: "=", BRACKETLEFT: "[", BRACKETRIGHT: "]", SEMICOLON: ";", QUOTE: "'", BACKSLASH: "\\", COMMA: ",", PERIOD: ".", SLASH: "/", BACKQUOTE: "`",
  NUMADD: "Num +", NUMSUBTRACT: "Num -", NUMMULTIPLY: "Num *", NUMDIVIDE: "Num /", NUMDECIMAL: "Num .",
  MEDIAPLAY: tr("Play / pauza"), MEDIANEXT: tr("Następny"), MEDIAPREV: tr("Poprzedni"), MEDIASTOP: "Stop",
  VOLUMEUP: tr("Głośniej"), VOLUMEDOWN: tr("Ciszej"), VOLUMEMUTE: tr("Wycisz"),
  BROWSERBACK: tr("Wstecz"), BROWSERFORWARD: tr("Do przodu"), BROWSERREFRESH: tr("Odśwież"), BROWSERHOME: tr("Strona domowa"),
};
for (let i = 0; i < 10; i++) KEY_LABELS[`NUM${i}`] = `Num ${i}`;

export const keyLabel = (k) => KEY_LABELS[k] || k;
export const ALL_KEYS = KEY_GROUPS.flatMap((g) => g.keys);

export function keyFromEvent(e) {
  const c = e.code || "";
  if (/^Key[A-Z]$/.test(c)) return c.slice(3);
  if (/^Digit\d$/.test(c)) return c.slice(5);
  if (/^F\d{1,2}$/.test(c)) return c;
  if (/^Numpad\d$/.test(c)) return `NUM${c.slice(6)}`;
  const map = {
    ControlLeft: "CTRL", ControlRight: "CTRL", AltLeft: "ALT", AltRight: "ALT", ShiftLeft: "SHIFT", ShiftRight: "SHIFT", MetaLeft: "WIN", MetaRight: "WIN", OSLeft: "WIN", OSRight: "WIN",
    Enter: "ENTER", NumpadEnter: "ENTER", Escape: "ESC", Tab: "TAB", Space: "SPACE", Backspace: "BACKSPACE", Delete: "DELETE", Insert: "INSERT",
    Home: "HOME", End: "END", PageUp: "PAGEUP", PageDown: "PAGEDOWN", ArrowLeft: "LEFT", ArrowUp: "UP", ArrowRight: "RIGHT", ArrowDown: "DOWN",
    PrintScreen: "PRINTSCREEN", Pause: "PAUSE", CapsLock: "CAPSLOCK", NumLock: "NUMLOCK", ScrollLock: "SCROLLLOCK", ContextMenu: "APPS",
    NumpadAdd: "NUMADD", NumpadSubtract: "NUMSUBTRACT", NumpadMultiply: "NUMMULTIPLY", NumpadDivide: "NUMDIVIDE", NumpadDecimal: "NUMDECIMAL",
    Minus: "MINUS", Equal: "EQUALS", BracketLeft: "BRACKETLEFT", BracketRight: "BRACKETRIGHT", Semicolon: "SEMICOLON", Quote: "QUOTE", Backslash: "BACKSLASH",
    Comma: "COMMA", Period: "PERIOD", Slash: "SLASH", Backquote: "BACKQUOTE",
    MediaPlayPause: "MEDIAPLAY", MediaTrackNext: "MEDIANEXT", MediaTrackPrevious: "MEDIAPREV", MediaStop: "MEDIASTOP",
    AudioVolumeUp: "VOLUMEUP", AudioVolumeDown: "VOLUMEDOWN", AudioVolumeMute: "VOLUMEMUTE",
    BrowserBack: "BROWSERBACK", BrowserForward: "BROWSERFORWARD", BrowserRefresh: "BROWSERREFRESH", BrowserHome: "BROWSERHOME",
  };
  return map[c] || null;
}

export function normalizeCombo(combo) {
  const keys = [...new Set(combo.map((k) => String(k).toUpperCase()))];
  return [...MODIFIERS.filter((m) => keys.includes(m)), ...keys.filter((k) => !MODIFIERS.includes(k))];
}

export const comboText = (combo) => normalizeCombo(combo).map(keyLabel).join(" + ");

export function parseSendKeys(str) {
  const m = /^([\^%+]*)(\{([A-Z0-9]+)\}|([a-zA-Z0-9]))$/.exec(String(str || "").trim());
  if (!m) return null;
  const mods = [];
  for (const ch of m[1]) mods.push(ch === "^" ? "CTRL" : ch === "%" ? "ALT" : "SHIFT");
  const raw = (m[3] || m[4]).toUpperCase();
  const alias = { ESCAPE: "ESC", DEL: "DELETE", INS: "INSERT", PGUP: "PAGEUP", PGDN: "PAGEDOWN", BS: "BACKSPACE", BKSP: "BACKSPACE", PRTSC: "PRINTSCREEN", BREAK: "PAUSE" };
  const key = alias[raw] || raw;
  if (!ALL_KEYS.includes(key)) return null;
  return normalizeCombo([...mods, key]);
}

export function defaultAction(type) {
  switch (type) {
    case "open": return { type, target: "" };
    case "media": return { type, key: "playpause" };
    case "volume": return { type, key: "up", steps: 3 };
    case "hotkey": return { type, combo: [] };
    case "text": return { type, text: "" };
    case "system": return { type, key: "lock" };
    case "fans": return { type, profile: "quiet" };
    case "service": return { type, name: "postgres", op: "toggle" };
    case "smart": return { type, device: "", op: "toggle" };
    case "audio": return { type, op: "mic", mode: "toggle" };
    case "timer": return { type, minutes: 25, then: "none" };
    case "focus": return { type, minutes: 25 };
    case "tool": return { type, tool: "touchpad" };
    case "macro": return { type, steps: [{ action: { type: "media", key: "playpause" }, delay: 0 }] };
    case "widget": return { type, widget: "nowplaying" };
    case "page": return { type, page: "" };
    case "ps": return { type, command: "" };
    case "task": return { type, command: "" };
    case "layout": return { type, place: "left" };
    case "terminal": return { type, shell: "auto", window: "tab", command: "", run: false };
    default: return { type: "open", target: "" };
  }
}

const find = (list, v) => list.find((x) => x.value === v);

const appNames = new Map();
export function rememberAppNames(list) {
  for (const a of list || []) appNames.set(a.id, a.name);
}
export const appTarget = (id) => (onWindows ? `shell:AppsFolder\\${id}` : `app:${id}`);
export const appIdFromTarget = (target) => /^(?:shell:AppsFolder\\|app:)(.+)$/i.exec(String(target || ""))?.[1] || "";
export function targetName(target) {
  const id = appIdFromTarget(target);
  if (!id) return target;
  if (appNames.has(id)) return appNames.get(id);
  const bang = id.lastIndexOf("!");
  const tail = (bang > -1 ? id.slice(0, bang).split("_")[0].split(".").pop() : id.split("\\").pop()).replace(/\.exe$/i, "");
  return tail || id;
}

export function describeAction(a, { pageName } = {}) {
  if (!a) return "";
  switch (a.type) {
    case "open":
      if (a.close) {
        const name = targetName(a.target) || tr("program");
        return a.force ? tr`Zamknij: ${name} (wymuś)` : tr`Zamknij: ${name}`;
      }
      return a.target ? tr`Uruchom: ${targetName(a.target)}` : tr("Uruchom");
    case "media": return find(MEDIA_KEYS, a.key)?.label || tr("Multimedia");
    case "volume": return a.key === "set" ? tr`Głośność ${a.level ?? 50}%` : a.key === "mute" ? tr("Wycisz / przywróć") : `${find(VOLUME_KEYS, a.key)?.label || tr("Głośność")} (${a.steps || 3} ${plural(a.steps || 3, "krok", "kroki", "kroków")})`;
    case "hotkey": return Array.isArray(a.combo) ? (a.combo.length ? comboText(a.combo) : tr("Skrót (nie wybrano)")) : `SendKeys: ${a.keys || ""}`;
    case "text": return tr`Tekst: ${String(a.text || "").replace(/\s+/g, " ").slice(0, 40)}${(a.text || "").length > 40 ? "…" : ""}`;
    case "system": return find(SYSTEM_KEYS, a.key)?.label || "System";
    case "fans": return tr`Wentylatory: ${lowerFirst(find(FAN_PROFILES, a.profile)?.label || tr("profil"))}`;
    case "service": {
      const name = find(SERVICES, a.name)?.label || tr("Usługa");
      return { start: tr`${name}: włącz`, stop: tr`${name}: wyłącz`, restart: tr`${name}: uruchom ponownie` }[a.op] || name;
    }
    case "smart": {
      const mood = a.op === "color" ? SMART_MOODS.find((m) => m.color === a.color && m.level === a.level) : null;
      const op =
        a.op === "brightness" ? tr`Jasność ${a.level ?? 100}%`
        : a.op === "brighter" ? tr`Jaśniej o ${a.step ?? 20}%`
        : a.op === "dimmer" ? tr`Ciemniej o ${a.step ?? 20}%`
        : a.op === "sleep" ? tr`Wyłącz za ${minutesText(a.minutes ?? 30)}`
        : mood ? mood.label
        : a.op === "color" ? tr`Kolor ${a.color || ""}${a.level ? `, ${a.level}%` : ""}`
        : a.op === "toggle" && isCover(a.device) ? COVER_TOGGLE.label
        : find(SMART_OPS, a.op)?.label || tr("Smarthome");
      return a.name ? `${op}: ${a.name}` : op;
    }
    case "macro": {
      const n = a.steps?.length || 0;
      return tr`Preset: ${n} ${plural(n, "krok", "kroki", "kroków")}`;
    }
    case "audio": {
      if (a.op === "output") return tr`Wyjście: ${a.name || tr("urządzenie")}`;
      if (a.op === "cycle") return tr("Następne wyjście dźwięku");
      if (a.op === "mic") return a.mode === "mute" ? tr("Wycisz mikrofon") : a.mode === "unmute" ? tr("Włącz mikrofon") : tr("Mikrofon wł. / wył.");
      const app = a.name || (a.app === "_system" ? tr("Dźwięki systemu") : a.app) || tr("aplikacja");
      if (a.op === "appvol") return `${app}: ${a.level ?? 50}%`;
      return a.mode === "unmute" ? tr`Włącz dźwięk: ${app}` : tr`Wycisz: ${app}`;
    }
    case "timer": {
      const text = a.ask ? tr`${a.label || tr("Minutnik")}, czas przy dotknięciu` : `${a.label || tr("Minutnik")} ${minutesText(a.minutes)}`;
      const then = a.then && a.then !== "none" ? find(TIMER_THEN, a.then)?.label || "" : "";
      return then ? tr`${text}, potem: ${lowerFirst(then)}` : text;
    }
    case "focus": return tr`Skupienie ${minutesText(a.minutes)}`;
    case "tool": return find(TOOLS, a.tool)?.label || tr("Narzędzie");
    case "widget": return tr`Widżet: ${find(WIDGETS, a.widget)?.label || ""}`;
    case "task": return tr`Polecenie: ${firstLine(a.command).slice(0, 40)}`;
    case "layout": {
      const place = find(PLACES, a.place)?.label || tr("Układ okna");
      return a.app ? `${a.name || a.app}: ${lowerFirst(place)}` : tr`Okno: ${lowerFirst(place)}`;
    }
    case "page": return tr`Strona: ${pageName?.(a.page) || "?"}`;
    case "ps": return onWindows ? `PowerShell: ${firstLine(a.command).slice(0, 40)}` : tr`Skrypt: ${firstLine(a.command).slice(0, 40)}`;
    case "terminal": {
      const cmd = String(a.command || "").split("\n")[0].slice(0, 40);
      const dir = a.dir ? folderName(a.dir) : "";
      if (!cmd) return [dir ? tr`Terminal w ${dir}` : "Terminal", a.admin && `(${tr("administrator")})`].filter(Boolean).join(" ");
      if (dir) return a.run ? tr`Uruchom w terminalu w ${dir}: ${cmd}` : tr`Wpisz w terminalu w ${dir}: ${cmd}`;
      return a.run ? tr`Uruchom w terminalu: ${cmd}` : tr`Wpisz w terminalu: ${cmd}`;
    }
    default: return "";
  }
}

const HEADS = [tr`Uruchom: ${""}`, tr`Tekst: ${""}${""}`, tr`Strona: ${""}`, tr`Skrypt: ${""}`, tr`Polecenie: ${""}`, "PowerShell: "];
export function plainName(a) {
  const text = describeAction(a);
  return text.slice(HEADS.find((head) => text.startsWith(head))?.length || 0);
}

const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const firstLine = (s) => String(s || "").split("\n").find((l) => l.trim())?.trim() || "";

export function actionDetail(a, label = "", { pageName } = {}) {
  if (!a) return null;
  let d = null;
  switch (a.type) {
    case "terminal": {
      const cmd = firstLine(a.command);
      const where = a.dir ? `${folderName(a.dir)}${a.admin ? " · admin" : ""}` : a.admin ? tr("administrator") : "";
      d = cmd && norm(cmd) !== norm(label) ? { text: `› ${cmd}`, mono: true } : where ? { text: where, mono: true } : null;
      break;
    }
    case "task":
      d = firstLine(a.command) && norm(firstLine(a.command)) !== norm(label) ? { text: `› ${firstLine(a.command)}`, mono: true } : a.dir ? { text: folderName(a.dir), mono: true } : null;
      break;
    case "layout":
      d = a.app ? { text: a.name || a.app } : null;
      break;
    case "ps":
      d = firstLine(a.command) ? { text: firstLine(a.command), mono: true } : null;
      break;
    case "hotkey":
      d = Array.isArray(a.combo) ? (a.combo.length ? { text: comboText(a.combo), mono: true } : null) : a.keys ? { text: a.keys, mono: true } : null;
      break;
    case "text":
      d = a.text ? { text: `„${String(a.text).replace(/\s+/g, " ").trim()}”`, mono: false } : null;
      break;
    case "macro": {
      const n = a.steps?.length || 0;
      d = { text: `${n} ${plural(n, "krok", "kroki", "kroków")}` };
      break;
    }
    case "page":
      d = pageName?.(a.page) ? { text: `→ ${pageName(a.page)}` } : null;
      break;
    case "timer":
      d = { text: a.ask ? tr("wybór czasu") : minutesText(a.minutes) };
      break;
    case "focus":
      d = { text: minutesText(a.minutes) };
      break;
    case "open":
      if (a.close) d = { text: a.force ? tr("Zamknij (wymuś)") : tr("Zamknij") };
      else if (/^https?:\/\//i.test(a.target || "")) d = { text: String(a.target).replace(/^https?:\/\//i, "").replace(/\/$/, ""), mono: true };
      break;
    case "audio":
      if (a.op === "appvol") d = { text: `${a.level ?? 50}%` };
      else if (a.op === "output" && a.name) d = { text: a.name };
      break;
    case "smart":
      if (a.op === "brightness" || (a.op === "color" && a.level)) d = { text: `${a.level ?? 100}%` };
      else if (a.op === "brighter" || a.op === "dimmer") d = { text: `${a.op === "brighter" ? "+" : "−"}${a.step ?? 20}%` };
      else if (a.op === "sleep") d = { text: tr`za ${minutesText(a.minutes ?? 30)}` };
      break;
    default:
      break;
  }
  if (!d || !d.text || norm(d.text) === norm(label) || norm(label).includes(norm(d.text))) return null;
  return d;
}

export function contentsText(buttons) {
  const all = buttons?.length || 0;
  const w = (buttons || []).filter((b) => b.action?.type === "widget").length;
  const n = all - w;
  return [
    n || !w ? `${n} ${plural(n, "przycisk", "przyciski", "przycisków")}` : "",
    w ? `${w} ${plural(w, "widżet", "widżety", "widżetów")}` : "",
  ].filter(Boolean).join(" · ");
}

export function actionIcon(a) {
  if (!a) return "circle-help";
  if (a.type === "media") return find(MEDIA_KEYS, a.key)?.icon || "music";
  if (a.type === "volume") return find(VOLUME_KEYS, a.key)?.icon || "volume-2";
  if (a.type === "system") return find(SYSTEM_KEYS, a.key)?.icon || "power";
  if (a.type === "fans") return "fan";
  if (a.type === "service") return find(SERVICES, a.name)?.icon || "database";
  if (a.type === "widget") return find(WIDGETS, a.widget)?.icon || "layout-dashboard";
  if (a.type === "smart") return a.op === "toggle" && isCover(a.device) ? COVER_TOGGLE.icon : a.op === "toggle" || a.op === "on" ? "lightbulb" : find(SMART_OPS, a.op)?.icon || "lightbulb";
  if (a.type === "audio") return a.op === "mic" ? (a.mode === "mute" ? "mic-off" : "mic") : a.op === "output" ? "headphones" : find(AUDIO_OPS, a.op)?.icon || "speaker";
  if (a.type === "tool") return find(TOOLS, a.tool)?.icon || "mouse-pointer-2";
  if (a.type === "layout") return find(PLACES, a.place)?.icon || "columns-2";
  if (a.type === "open" && a.close) return "circle-x";
  return ACTION_TYPES[a.type]?.icon || "circle-help";
}

export const isDangerous = (a) => a?.type === "system" && ["restart", "shutdown", "sleep"].includes(a.key);

export function validateAction(a, { inMacro = false, pages = [] } = {}) {
  if (!a || !ACTION_TYPES[a.type]) return tr("Wybierz typ akcji");
  if (inMacro && !MACRO_STEP_TYPES.includes(a.type)) return tr("Ten typ nie może być krokiem presetu");
  switch (a.type) {
    case "open":
      if (!String(a.target || "").trim()) return tr("Podaj, co uruchomić");
      if (a.target.length > 1024) return tr("Ścieżka jest za długa");
      return true;
    case "hotkey":
      if (Array.isArray(a.combo)) {
        if (!a.combo.length) return tr("Wybierz klawisze skrótu");
        if (a.combo.length > 5) return tr("Skrót może mieć najwyżej 5 klawiszy");
        if (a.combo.every((k) => MODIFIERS.includes(k)) && a.combo.length > 1) return tr("Dodaj klawisz główny (np. literę) do modyfikatorów");
        return true;
      }
      return String(a.keys || "").length ? true : tr("Wpisz sekwencję klawiszy");
    case "text":
      if (!String(a.text || "").length) return tr("Wpisz tekst");
      return a.text.length > 4000 ? tr("Tekst jest za długi (maks. 4000 znaków)") : true;
    case "ps":
      if (!String(a.command || "").trim()) return onWindows ? tr("Wpisz polecenie PowerShell") : tr("Wpisz polecenie");
      return a.command.length > 8000 ? tr("Polecenie jest za długie") : true;
    case "task":
      if (!String(a.command || "").trim()) return tr("Wpisz polecenie");
      if (/["<>|*?]/.test(String(a.dir || ""))) return tr("Folder zawiera niedozwolone znaki");
      return a.command.length > 4000 ? tr("Polecenie jest za długie (maks. 4000 znaków)") : true;
    case "layout":
      if (!PLACES.some((p) => p.value === a.place)) return tr("Wybierz, gdzie ma stanąć okno");
      return !a.app || /^[a-z0-9][a-z0-9 ._+-]{0,63}$/i.test(a.app) ? true : tr("Nieprawidłowa nazwa programu");
    case "terminal":
      if (/["<>|*?]/.test(String(a.dir || ""))) return tr("Folder zawiera niedozwolone znaki");
      if (String(a.dir || "").length > 260) return tr("Ścieżka folderu jest za długa");
      return String(a.command || "").length > 4000 ? tr("Polecenie jest za długie (maks. 4000 znaków)") : true;
    case "macro": {
      const steps = a.steps || [];
      if (!steps.length) return tr("Dodaj co najmniej jeden krok");
      if (steps.length > LIMITS.macroSteps) return tr`Preset może mieć najwyżej ${LIMITS.macroSteps} kroków`;
      let total = 0;
      for (let i = 0; i < steps.length; i++) {
        const r = validateAction(steps[i].action, { inMacro: true });
        if (r !== true) return tr`Krok ${i + 1}: ${r}`;
        total += Number(steps[i].delay) || 0;
      }
      return total > LIMITS.macroTotalDelayMs ? tr("Suma przerw w presecie przekracza 2 minuty") : true;
    }
    case "fans":
      return FAN_PROFILES.some((p) => p.value === a.profile) ? true : tr("Wybierz profil wentylatorów");
    case "service":
      if (!SERVICES.some((x) => x.value === a.name)) return tr("Wybierz usługę");
      return SERVICE_OPS.some((o) => o.value === (a.op || "toggle")) ? true : tr("Wybierz, co zrobić");
    case "smart":
      if (!a.device) return tr("Wybierz urządzenie");
      if (!/^([\w-]{6,64}|ha-[a-z_]+-[a-z0-9_]{1,200})$/.test(a.device)) return tr("Nieprawidłowe urządzenie");
      if (!SMART_OPS.some((o) => o.value === a.op)) return tr("Wybierz, co zrobić");
      if (a.op === "brightness" && !(Number(a.level) >= 1 && Number(a.level) <= 100)) return tr("Jasność od 1 do 100%");
      if (a.op === "color" && !/^#[0-9a-f]{6}$/i.test(String(a.color || ""))) return tr("Wybierz kolor");
      if (a.op === "color" && a.level != null && !(Number(a.level) >= 1 && Number(a.level) <= 100)) return tr("Jasność od 1 do 100%");
      if ((a.op === "brighter" || a.op === "dimmer") && !(Number(a.step ?? 20) >= 5 && Number(a.step ?? 20) <= 50)) return tr("Krok od 5 do 50%");
      if (a.op === "sleep" && !(Number(a.minutes ?? 30) >= 1 && Number(a.minutes ?? 30) <= 1440)) return tr("Czas od 1 minuty do 24 godzin");
      return true;
    case "audio":
      if (!AUDIO_OPS.some((o) => o.value === a.op)) return tr("Wybierz, co zrobić");
      if (a.op === "output" && !(onWindows ? /^\{[\d.]+\}\.\{[0-9a-f-]{36}\}$/i : /^[^\s-]/).test(String(a.device || ""))) return tr("Wybierz urządzenie dźwięku");
      if ((a.op === "appmute" || a.op === "appvol") && !/^(_system|[a-z0-9][\w .+-]{0,63})$/.test(String(a.app || ""))) return tr("Wybierz aplikację");
      if (a.op === "appvol" && !(Number(a.level) >= 0 && Number(a.level) <= 100)) return tr("Głośność od 0 do 100%");
      return true;
    case "timer":
      if (!(Number(a.minutes) >= 1 && Number(a.minutes) <= 1440)) return tr("Czas od 1 minuty do 24 godzin");
      if (!TIMER_THEN.some((t) => t.value === a.then)) return tr("Wybierz, co zrobić po czasie");
      if (a.then === "button" && !a.button) return tr("Wybierz przycisk do uruchomienia");
      return String(a.label || "").length > 40 ? tr("Nazwa minutnika jest za długa") : true;
    case "focus":
      return Number(a.minutes) >= 1 && Number(a.minutes) <= 480 ? true : tr("Czas od 1 minuty do 8 godzin");
    case "tool":
      return TOOLS.some((t) => t.value === a.tool) ? true : tr("Wybierz narzędzie");
    case "page":
      if (!a.page) return tr("Wybierz stronę");
      return pages.length && !pages.some((p) => p.id === a.page) ? tr("Ta strona już nie istnieje") : true;
    default:
      return true;
  }
}

const T = (category, label, iconName, color, action, extra = {}) => ({ category, label, icon: iconName, color, action, ...extra });

const S = (action, delay = 0) => ({ action, delay });
const TERM = (command, extra = {}) => ({ type: "terminal", shell: "auto", window: "tab", dir: "~", command, run: true, ...extra });

export const FOCUS_PRESET = {
  type: "macro",
  steps: [
    S({ type: "audio", op: "appmute", app: "discord", name: "Discord", mode: "mute" }, 150),
    S({ type: "audio", op: "appmute", app: "slack", name: "Slack", mode: "mute" }, 150),
    S({ type: "audio", op: "appmute", app: "_system", name: tr("Dźwięki systemowe"), mode: "mute" }, 150),
    S({ type: "media", key: "pause" }),
  ],
};

const CMD = onMac ? "WIN" : "CTRL";
const key = (...combo) => ({ type: "hotkey", combo });
const script = (windows, linux, macos = linux) => ({ type: "ps", command: byOs({ windows, linux, macos }) });

export const SHOT = byOs({ windows: key("SHIFT", "WIN", "S"), macos: key("SHIFT", "WIN", "4"), other: key("PRINTSCREEN") });
export const RECORD = byOs({ windows: key("ALT", "WIN", "R"), macos: key("SHIFT", "WIN", "5") });
export const COPY = key(CMD, "C");
export const PASTE = key(CMD, "V");
export const FILES = {
  label: byOs({ windows: tr("Eksplorator"), macos: "Finder", other: tr("Pliki") }),
  action: { type: "open", target: byOs({ windows: "explorer.exe", macos: "app:Finder", other: "~" }) },
};

const APP_TEMPLATES = byOs({
  windows: [
    ["Spotify", "music", "green", "spotify:"],
    [tr("Przeglądarka"), "globe", "blue", "https://"],
    [FILES.label, "folder-open", "gold", FILES.action.target],
    [tr("Pobrane"), "download", "gold", "shell:Downloads"],
    [tr("Notatnik"), "notebook-pen", "slate", "notepad.exe"],
    [tr("Kalkulator"), "calculator", "orange", "calc.exe"],
    [tr("Ustawienia"), "settings", "cyan", "ms-settings:"],
    [tr("Menedżer zadań"), "activity", "rose", "taskmgr.exe"],
  ],
  macos: [
    ["Spotify", "music", "green", "spotify:"],
    [tr("Przeglądarka"), "globe", "blue", "https://"],
    [FILES.label, "folder-open", "gold", FILES.action.target],
    [tr("Pobrane"), "download", "gold", "~/Downloads"],
    [tr("Notatnik"), "notebook-pen", "slate", "app:TextEdit"],
    [tr("Kalkulator"), "calculator", "orange", "app:Calculator"],
    [tr("Ustawienia"), "settings", "cyan", "app:System Settings"],
    [tr("Monitor systemu"), "activity", "rose", "app:Activity Monitor"],
  ],
  other: [
    ["Spotify", "music", "green", "spotify:"],
    [tr("Przeglądarka"), "globe", "blue", "https://"],
    [FILES.label, "folder-open", "gold", FILES.action.target],
    [tr("Pobrane"), "download", "gold", "~/Downloads"],
  ],
});

const SHORTCUT_TEMPLATES = byOs({
  windows: [
    [tr("Pokaż pulpit"), "monitor", "cyan", ["WIN", "D"]],
    [tr("Przełącz okno"), "app-window", "cyan", ["ALT", "TAB"]],
    [tr("Wycinek ekranu"), "scissors", "pink", SHOT.combo],
    [tr("Historia schowka"), "clipboard", "pink", ["WIN", "V"]],
    ["Emoji", "smile", "gold", ["WIN", "PERIOD"]],
    [tr("Nagraj ekran"), "video", "rose", ["ALT", "WIN", "R"]],
    ["Game Bar", "gamepad-2", "green", ["WIN", "G"]],
    [tr("Zamknij okno"), "x", "rose", ["ALT", "F4"]],
    [tr("Wycisz mikrofon (Teams)"), "mic-off", "violet", ["CTRL", "SHIFT", "M"]],
  ],
  macos: [
    ["Spotlight", "search", "cyan", ["WIN", "SPACE"]],
    [tr("Przegląd okien"), "layout-grid", "cyan", ["CTRL", "UP"]],
    [tr("Przełącz okno"), "app-window", "cyan", ["WIN", "TAB"]],
    [tr("Wycinek ekranu"), "scissors", "pink", SHOT.combo],
    ["Emoji", "smile", "gold", ["CTRL", "WIN", "SPACE"]],
    [tr("Nagraj ekran"), "video", "rose", ["SHIFT", "WIN", "5"]],
    [tr("Zamknij okno"), "x", "rose", ["WIN", "W"]],
    [tr("Wycisz mikrofon (Teams)"), "mic-off", "violet", ["SHIFT", "WIN", "M"]],
  ],
  other: [
    [tr("Przegląd okien"), "layout-grid", "cyan", ["WIN"]],
    [tr("Przełącz okno"), "app-window", "cyan", ["ALT", "TAB"]],
    [tr("Zrzut ekranu"), "camera", "pink", SHOT.combo],
    [tr("Zamknij okno"), "x", "rose", ["ALT", "F4"]],
    [tr("Wycisz mikrofon (Teams)"), "mic-off", "violet", ["CTRL", "SHIFT", "M"]],
  ],
});

const FREE_PORT = byOs({
  windows: tr("$p = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique\nif (-not $p) { 'Port 3000 jest wolny' } else { $p | ForEach-Object { $n = (Get-Process -Id $_).ProcessName; Stop-Process -Id $_ -Force; \"Zamknięto $n ($_)\" } }"),
  macos: `pids=$(lsof -tiTCP:3000 -sTCP:LISTEN); [ -n "$pids" ] && kill $pids && echo "${tr("Port 3000 zwolniony")}" || echo "${tr("Port 3000 jest wolny")}"`,
  other: `pids=$(ss -Hltnp 'sport = :3000' | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u); [ -n "$pids" ] && kill $pids && echo "${tr("Port 3000 zwolniony")}" || echo "${tr("Port 3000 jest wolny")}"`,
});

const ALL_TEMPLATES = [
  T(tr("Presety"), tr("Start pracy"), "briefcase", "green", {
    type: "macro",
    steps: [
      S(TERM("code ."), 2000),
      S(TERM("git pull"), 1000),
      S({ type: "volume", key: "set", level: 30 }, 300),
      S({ type: "timer", minutes: 50, then: "none", label: tr("Praca") }),
    ],
  }),
  T(tr("Presety"), tr("Spotkanie"), "users", "blue", {
    type: "macro",
    steps: [
      S({ type: "media", key: "pause" }, 300),
      S({ type: "audio", op: "mic", mode: "unmute" }, 300),
      S({ type: "volume", key: "set", level: 50 }, 300),
      S({ type: "open", target: "https://meet.google.com/" }),
    ],
  }),
  T(tr("Presety"), tr("Skupienie"), "focus", "orange", FOCUS_PRESET),
  T(tr("Presety"), tr("Granie"), "gamepad-2", "violet", {
    type: "macro",
    steps: [
      S({ type: "open", target: "steam:" }, 2000),
      S({ type: "open", target: "discord:" }, 2000),
      S({ type: "volume", key: "set", level: 60 }),
    ],
  }),
  T(tr("Presety"), tr("Wieczór z filmem"), "clapperboard", "violet", {
    type: "macro",
    steps: [
      S({ type: "open", target: "https://www.youtube.com/" }, 1000),
      S({ type: "volume", key: "set", level: 40 }, 300),
      S({ type: "timer", minutes: 90, then: "pause", label: tr("Wyłącznik") }),
    ],
  }),
  T(tr("Presety"), tr("Koniec dnia"), "moon-star", "slate", {
    type: "macro",
    steps: [
      S({ type: "open", target: "code", close: true }, 300),
      S({ type: "open", target: "discord:", close: true, force: true }, 300),
      S({ type: "media", key: "pause" }, 300),
      S({ type: "system", key: "lock" }),
    ],
  }, { confirm: true }),
  T(tr("Presety"), tr("Muzyka do pracy"), "headphones", "pink", {
    type: "macro",
    steps: [
      S({ type: "open", target: "spotify:" }, 3000),
      S({ type: "media", key: "playpause" }, 300),
      S({ type: "volume", key: "set", level: 35 }),
    ],
  }),
  T(tr("Presety"), tr("Przerwa"), "coffee", "pink", {
    type: "macro",
    steps: [
      S({ type: "media", key: "pause" }, 300),
      S({ type: "system", key: "lock" }),
    ],
  }),
  T(tr("Presety"), tr("Preset ze stanu"), "clapperboard", "pink", { type: "tool", tool: "scene" }),

  T(tr("Multimedia"), tr("Odtwórz / pauza"), "play", "violet", { type: "media", key: "playpause" }),
  T(tr("Multimedia"), tr("Następny"), "skip-forward", "violet", { type: "media", key: "next" }),
  T(tr("Multimedia"), tr("Poprzedni"), "skip-back", "violet", { type: "media", key: "prev" }),
  T(tr("Multimedia"), tr("Wycisz"), "volume-x", "blue", { type: "volume", key: "mute" }),
  T(tr("Multimedia"), tr("Głośniej"), "volume-2", "blue", { type: "volume", key: "up", steps: 3 }),
  T(tr("Multimedia"), tr("Ciszej"), "volume-1", "blue", { type: "volume", key: "down", steps: 3 }),
  T(tr("Multimedia"), tr("Głośność 30%"), "sliders-horizontal", "blue", { type: "volume", key: "set", level: 30 }),

  ...APP_TEMPLATES.map(([label, ico, color, target]) => T(tr("Aplikacje"), label, ico, color, { type: "open", target })),

  T(tr("Programista"), "Terminal", "terminal", "green", { type: "terminal", shell: "auto", window: "tab" }),
  T(tr("Programista"), tr("Terminal (administrator)"), "shield", "rose", { type: "terminal", shell: "auto", window: "window", admin: true }),
  T(tr("Programista"), "git status", "git-branch", "orange", { type: "terminal", shell: "auto", window: "tab", command: "git status", run: false }),
  T(tr("Programista"), "git pull", "git-branch", "orange", { type: "terminal", shell: "auto", window: "tab", command: "git pull", run: true }),
  T(tr("Programista"), "npm test", "list-checks", "lime", { type: "task", command: "npm test" }),
  T(tr("Programista"), tr("Zmień gałąź"), "git-branch", "orange", { type: "task", command: `git switch {${tr("gałąź")}}`, ask: true }),
  T(tr("Programista"), "npm run dev", "code", "green", { type: "terminal", shell: "auto", window: "tab", command: "npm run dev", run: true }),
  T(tr("Programista"), tr("Serwery na portach"), "server", "green", { type: "widget", widget: "devservers" }, { size: "2x2" }),
  T(tr("Programista"), tr("Projekty z VS Code"), "folder-open", "blue", { type: "widget", widget: "projects" }, { size: "2x2" }),
  T(tr("Programista"), tr("Claude: limity i sesje"), "bot", "orange", { type: "widget", widget: "claude" }, { size: "2x2" }),
  T(tr("Programista"), tr("Codex: limity i sesje"), "bot", "violet", { type: "widget", widget: "codex" }, { size: "2x2" }),
  T(tr("Programista"), tr("GitHub: PR-y i testy"), "git-pull-request", "violet", { type: "widget", widget: "github" }, { size: "2x2" }),
  T(tr("Programista"), tr("Monitor stron"), "globe", "cyan", { type: "widget", widget: "sites" }, { size: "2x2" }),
  T(tr("Programista"), tr("Czas pracy"), "hourglass", "gold", { type: "widget", widget: "worktime" }, { size: "2x2" }),
  T(tr("Programista"), "PostgreSQL", "database", "blue", { type: "service", name: "postgres", op: "toggle" }),
  T(tr("Programista"), "localhost:3000", "globe", "blue", { type: "open", target: "http://localhost:3000" }),
  T(tr("Programista"), tr("Kontenery Docker"), "boxes", "blue", { type: "terminal", shell: "auto", window: "tab", command: "docker ps", run: true }),
  T(tr("Programista"), tr("Zwolnij port 3000"), "plug", "rose", { type: "ps", command: FREE_PORT }, { confirm: true }),
  T(tr("Programista"), tr("Plik hosts"), "file-text", "slate", { type: "terminal", shell: "auto", window: "window", command: "notepad \"$env:WINDIR\\System32\\drivers\\etc\\hosts\"; exit", run: true, admin: true }),

  T(tr("Skróty"), tr("Kopiuj"), "copy", "gold", COPY),
  T(tr("Skróty"), tr("Wklej"), "clipboard-paste", "gold", PASTE),
  T(tr("Skróty"), tr("Cofnij"), "undo-2", "gold", key(CMD, "Z")),
  ...SHORTCUT_TEMPLATES.map(([label, ico, color, combo]) => T(tr("Skróty"), label, ico, color, { type: "hotkey", combo }, ico === "x" ? { confirm: true } : {})),

  ...PLACES.filter((p) => ["left", "right", "max", "next"].includes(p.value)).map((p) => T(tr("Okna"), p.label, p.icon, "violet", { type: "layout", place: p.value })),

  T("System", tr("Zablokuj"), "lock", "slate", { type: "system", key: "lock" }),
  T("System", tr("Wyłącz ekran"), "monitor-off", "slate", { type: "system", key: "displayoff" }),
  T("System", tr("Uśpij"), "moon", "violet", { type: "system", key: "sleep" }, { confirm: true }),
  T("System", tr("Opróżnij kosz"), "trash-2", "orange", { type: "system", key: "emptybin" }, { confirm: true }),
  T("System", tr("Uruchom ponownie"), "rotate-cw", "rose", { type: "system", key: "restart" }, { confirm: true }),
  T("System", tr("Wyłącz"), "power", "rose", { type: "system", key: "shutdown" }, { confirm: true }),

  T(tr("Widżety"), tr("Teraz odtwarzane"), "disc-3", "violet", { type: "widget", widget: "nowplaying" }, { size: "2x2" }),
  T(tr("Widżety"), tr("Głośność"), "volume-2", "blue", { type: "widget", widget: "volume" }, { size: "2x1" }),
  T(tr("Widżety"), tr("Zegar"), "clock", "cyan", { type: "widget", widget: "clock" }, { size: "2x1" }),
  T(tr("Widżety"), tr("Wydajność"), "activity", "green", { type: "widget", widget: "stats" }, { size: "2x1" }),
  T(tr("Widżety"), tr("Mikser"), "audio-lines", "blue", { type: "widget", widget: "mixer" }, { size: "2x2" }),
  T(tr("Widżety"), tr("Minutnik"), "timer", "orange", { type: "widget", widget: "timer" }, { size: "2x1" }),
  T(tr("Widżety"), tr("Skupienie"), "focus", "orange", { type: "widget", widget: "focus" }, { size: "2x1" }),
  T(tr("Widżety"), tr("Serwery"), "server", "green", { type: "widget", widget: "devservers" }, { size: "2x2" }),
  T(tr("Widżety"), tr("Projekty"), "folder-open", "blue", { type: "widget", widget: "projects" }, { size: "2x2" }),
  T(tr("Widżety"), "Claude", "bot", "orange", { type: "widget", widget: "claude" }, { size: "2x2" }),
  T(tr("Widżety"), "Codex", "bot", "violet", { type: "widget", widget: "codex" }, { size: "2x2" }),
  T(tr("Widżety"), "GitHub", "git-pull-request", "violet", { type: "widget", widget: "github" }, { size: "2x2" }),
  T(tr("Widżety"), tr("Kalendarz"), "calendar-days", "blue", { type: "widget", widget: "calendar" }, { size: "2x2" }),
  T(tr("Widżety"), tr("Monitor stron"), "globe", "cyan", { type: "widget", widget: "sites" }, { size: "2x2" }),
  T(tr("Widżety"), tr("Czas pracy"), "hourglass", "gold", { type: "widget", widget: "worktime" }, { size: "2x2" }),

  T(tr("Dźwięk i narzędzia"), tr("Mikrofon"), "mic", "rose", { type: "audio", op: "mic", mode: "toggle" }),
  T(tr("Dźwięk i narzędzia"), tr("Następne wyjście"), "headphones", "blue", { type: "audio", op: "cycle" }),
  T(tr("Dźwięk i narzędzia"), tr("Skupienie 25 min"), "focus", "orange", { type: "focus", minutes: 25 }),
  T(tr("Dźwięk i narzędzia"), tr("Skupienie 50 min"), "focus", "orange", { type: "focus", minutes: 50 }),
  T(tr("Dźwięk i narzędzia"), tr("Minutnik 25 min"), "timer", "orange", { type: "timer", minutes: 25, then: "none" }),
  T(tr("Dźwięk i narzędzia"), tr("Muzyka stop za 30 min"), "moon-star", "violet", { type: "timer", minutes: 30, then: "pause", label: tr("Wyłącznik") }),
  T(tr("Dźwięk i narzędzia"), "Touchpad", "mouse-pointer-2", "cyan", { type: "tool", tool: "touchpad" }),
  T(tr("Dźwięk i narzędzia"), tr("Schowek"), "clipboard", "lime", { type: "tool", tool: "clipboard" }),
  T(tr("Dźwięk i narzędzia"), tr("Wybór projektu"), "folder-open", "blue", { type: "tool", tool: "projects" }),
  T(tr("Dźwięk i narzędzia"), tr("Preset ze stanu"), "clapperboard", "pink", { type: "tool", tool: "scene" }),

  T(tr("Tekst i skrypty"), tr("Podpis e-mail"), "mail", "lime", { type: "text", text: `${tr("Pozdrawiam serdecznie,")}\n` }),
  T(tr("Tekst i skrypty"), "¯\\_(ツ)_/¯", "smile", "lime", { type: "text", text: "¯\\_(ツ)_/¯" }),
  T(tr("Tekst i skrypty"), onWindows ? tr("Wolne miejsce na C:") : tr("Wolne miejsce"), "hard-drive", "orange", script("\"{0:N1} GB wolnego na C:\" -f ((Get-PSDrive C).Free / 1GB)", "df -h / | awk 'NR == 2 { print $4 }'")),
  T(tr("Tekst i skrypty"), tr("Adres IP komputera"), "wifi", "orange", script("(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notmatch 'Loopback' -and $_.PrefixOrigin -ne 'WellKnown' } | Select-Object -First 1).IPAddress", "ip -4 route get 1.1.1.1 | grep -o 'src [0-9.]*' | cut -c5-", "ipconfig getifaddr en0 || ipconfig getifaddr en1")),
];

export const TEMPLATES = ALL_TEMPLATES.filter((t) => canDo(t.action));

export const TEMPLATE_CATEGORIES = [...new Set(TEMPLATES.map((t) => t.category))];

export const accentVar = (color) => `var(--${COLORS.some((c) => c.value === color) ? color : "cyan"})`;
