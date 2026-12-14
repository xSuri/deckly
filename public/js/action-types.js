import { plural } from "./utils.js";

export const COLORS = [
  { value: "cyan", label: "Turkus" },
  { value: "blue", label: "Niebieski" },
  { value: "violet", label: "Fiolet" },
  { value: "pink", label: "Róż" },
  { value: "rose", label: "Malina" },
  { value: "orange", label: "Pomarańcz" },
  { value: "gold", label: "Złoty" },
  { value: "lime", label: "Limonka" },
  { value: "green", label: "Zielony" },
  { value: "slate", label: "Grafit" },
].map((c) => ({ ...c, hex: `var(--${c.value})` }));

export const MAX_SPAN = 6;

export function parseSize(size) {
  const m = /^([1-6])x([1-6])$/.exec(String(size || ""));
  return m ? [Number(m[1]), Number(m[2])] : [1, 1];
}
export const sizeLabel = (size) => parseSize(size).join(" × ");

export const MEDIA_KEYS = [
  { value: "playpause", label: "Odtwórz / pauza", icon: "play" },
  { value: "pause", label: "Tylko pauza", icon: "pause", desc: "Zatrzymuje, nigdy nie wznawia" },
  { value: "next", label: "Następny utwór", icon: "skip-forward" },
  { value: "prev", label: "Poprzedni utwór", icon: "skip-back" },
  { value: "stop", label: "Zatrzymaj", icon: "square" },
  { value: "shuffle", label: "Losowo (wł. / wył.)", icon: "shuffle" },
  { value: "repeat", label: "Powtarzanie (zmień tryb)", icon: "repeat" },
];

export const VOLUME_KEYS = [
  { value: "up", label: "Głośniej", icon: "volume-2" },
  { value: "down", label: "Ciszej", icon: "volume-1" },
  { value: "mute", label: "Wycisz / przywróć", icon: "volume-x" },
  { value: "set", label: "Ustaw poziom", icon: "sliders-horizontal" },
];

export const SYSTEM_KEYS = [
  { value: "lock", label: "Zablokuj komputer", icon: "lock", desc: "Jak Win + L" },
  { value: "displayoff", label: "Wyłącz ekran", icon: "monitor-off", desc: "Monitor gaśnie, komputer działa" },
  { value: "sleep", label: "Uśpij", icon: "moon", desc: "Tryb uśpienia" },
  { value: "emptybin", label: "Opróżnij kosz", icon: "trash-2", desc: "Bez pytania o potwierdzenie" },
  { value: "restart", label: "Uruchom ponownie", icon: "rotate-cw", desc: "Po 5 sekundach", danger: true },
  { value: "shutdown", label: "Wyłącz komputer", icon: "power", desc: "Po 5 sekundach", danger: true },
  { value: "abort", label: "Anuluj wyłączenie", icon: "circle-x", desc: "Zatrzymuje restart albo wyłączenie" },
  { value: "dnsflush", label: "Wyczyść DNS", icon: "globe", desc: "Gdy strona nie chce się otworzyć po zmianie adresu", group: "dev" },
  { value: "explorer", label: "Restart Eksploratora", icon: "refresh-cw", desc: "Zawieszony pasek zadań albo pulpit", group: "dev" },
  { value: "wslstop", label: "Zatrzymaj WSL", icon: "square-terminal", desc: "Zwalnia pamięć po pracy w Linuksie", group: "dev" },
  { value: "power-high", label: "Plan: wydajność", icon: "rocket", desc: "Plan zasilania na pełną moc", group: "dev" },
  { value: "power-balanced", label: "Plan: zrównoważony", icon: "gauge", desc: "Zwykły plan zasilania", group: "dev" },
  { value: "power-saver", label: "Plan: oszczędzanie", icon: "leaf", desc: "Mniej mocy, dłużej na baterii", group: "dev" },
  { value: "audiofix", label: "Napraw dźwięk", icon: "volume-2", desc: "Ponowne uruchomienie usługi dźwięku Windows", admin: true },
  { value: "dockerfix", label: "Restart Dockera", icon: "box", desc: "Usługa Docker Desktop", admin: true },
  { value: "wslfix", label: "Restart usługi WSL", icon: "refresh-cw", desc: "Gdy WSL przestał odpowiadać", admin: true },
];

export const FAN_PROFILES = [
  { value: "quiet", label: "Cicho", icon: "moon", desc: "Wolniej, póki nie jest ciepło" },
  { value: "balanced", label: "Zrównoważony", icon: "gauge", desc: "Chłodniej przy pracy" },
  { value: "full", label: "Pełne obroty", icon: "flame", desc: "Najmocniejsze chłodzenie" },
  { value: "custom", label: "Własna krzywa", icon: "chart-line", desc: "Ustawiona na karcie Wentylatory" },
  { value: "auto", label: "BIOS", icon: "cpu", desc: "Oddaj sterowanie płycie głównej" },
];

export const WIDGETS = [
  { value: "nowplaying", label: "Teraz odtwarzane", icon: "disc-3", desc: "Okładka, tytuł, postęp i sterowanie", size: "2x2", color: "violet" },
  { value: "volume", label: "Głośność", icon: "volume-2", desc: "Suwak głośności systemu i wyciszenie", size: "2x1", color: "blue" },
  { value: "clock", label: "Zegar", icon: "clock", desc: "Godzina i data", size: "2x1", color: "cyan" },
  { value: "stats", label: "Wydajność", icon: "activity", desc: "Procesor, pamięć i karta graficzna; większy kafelek pokaże też procesy, dyski i sieć", size: "2x2", color: "green" },
  { value: "mixer", label: "Mikser", icon: "audio-lines", desc: "Głośność każdej aplikacji osobno, wyjście dźwięku i mikrofon", size: "2x2", color: "blue" },
  { value: "timer", label: "Minutnik", icon: "timer", desc: "Odliczanie z pierścieniem; po czasie może np. zatrzymać muzykę", size: "2x1", color: "orange" },
  { value: "devservers", label: "Serwery", icon: "server", desc: "Programy i bazy danych na portach komputera (np. npm run dev, PostgreSQL): otwórz albo zatrzymaj", size: "2x2", color: "green" },
  { value: "projects", label: "Projekty", icon: "folder-open", desc: "Ostatnie foldery z VS Code z gałęzią Git i liczbą zmian; terminal i Claude Code w folderze", size: "2x2", color: "blue" },
  { value: "claude", label: "Claude", icon: "bot", desc: "Limity Claude Code (5 godzin i tydzień) i sesje: co pracuje, co czeka na Ciebie", size: "2x2", color: "orange" },
];

export const AUDIO_OPS = [
  { value: "output", label: "Wyjście dźwięku", icon: "speaker", desc: "Przełącza na wybrane głośniki lub słuchawki" },
  { value: "cycle", label: "Następne wyjście", icon: "repeat", desc: "Po kolei przez wszystkie urządzenia" },
  { value: "mic", label: "Mikrofon", icon: "mic", desc: "Wycisza lub włącza mikrofon; kafelek świeci na czerwono, gdy wyciszony" },
  { value: "appmute", label: "Wycisz aplikację", icon: "volume-x", desc: "Np. tylko przeglądarkę albo grę" },
  { value: "appvol", label: "Głośność aplikacji", icon: "sliders-horizontal", desc: "Ustawia poziom; przytrzymaj kafelek i przesuń, aby regulować" },
];

export const MUTE_MODES = [
  { value: "toggle", label: "Przełącz" },
  { value: "mute", label: "Wycisz" },
  { value: "unmute", label: "Włącz" },
];

export const TIMER_THEN = [
  { value: "none", label: "Tylko powiadomienie", icon: "bell" },
  { value: "pause", label: "Zatrzymaj muzykę", icon: "pause" },
  { value: "lock", label: "Zablokuj komputer", icon: "lock" },
  { value: "displayoff", label: "Wygaś ekran", icon: "monitor-off" },
  { value: "sleep", label: "Uśpij komputer", icon: "moon" },
  { value: "button", label: "Uruchom przycisk", icon: "mouse-pointer-click" },
];

export const TOOLS = [
  { value: "touchpad", label: "Touchpad i klawiatura", icon: "mouse-pointer-2", desc: "Steruj kursorem komputera palcem" },
  { value: "clipboard", label: "Schowek", icon: "clipboard", desc: "Wyślij tekst lub link na komputer i z powrotem" },
  { value: "timer", label: "Nowy minutnik", icon: "timer", desc: "Szybkie odliczanie z akcją na koniec" },
  { value: "mixer", label: "Mikser", icon: "audio-lines", desc: "Głośność aplikacji na pełnym ekranie" },
  { value: "scene", label: "Preset z obecnego stanu", icon: "clapperboard", desc: "Obecna głośność, wyjście, światła i programy jako jeden przycisk" },
];

export function minutesText(m) {
  const n = Math.max(0, Math.round(Number(m) || 0));
  if (n < 60) return `${n} min`;
  const hh = Math.floor(n / 60);
  const mm = n % 60;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}

export const ACTION_TYPES = {
  open: { label: "Uruchom", desc: "Program, plik, folder, strona WWW. Też zamykanie programu", icon: "rocket", color: "cyan" },
  media: { label: "Multimedia", desc: "Odtwórz, pauza, następny, poprzedni", icon: "music", color: "violet" },
  volume: { label: "Głośność", desc: "Głośniej, ciszej, wycisz, ustaw poziom", icon: "volume-2", color: "blue" },
  hotkey: { label: "Skrót klawiszowy", desc: "Np. Ctrl + C, Win + D, Alt + Tab", icon: "keyboard", color: "gold" },
  text: { label: "Wpisz tekst", desc: "Wpisuje tekst tam, gdzie jest kursor", icon: "type", color: "lime" },
  system: { label: "System", desc: "Blokada, uśpienie, wyłączenie", icon: "power", color: "rose" },
  macro: { label: "Preset", desc: "Zestaw na okazję: programy, terminale, dźwięk, światło (makro)", icon: "workflow", color: "pink" },
  smart: { label: "Smarthome", desc: "Lampki, taśmy LED, gniazdka (Smart Life)", icon: "lightbulb", color: "gold" },
  audio: { label: "Dźwięk", desc: "Wyjście, mikrofon, głośność aplikacji", icon: "speaker", color: "blue" },
  timer: { label: "Minutnik", desc: "Odliczanie, a na koniec np. pauza", icon: "timer", color: "orange" },
  fans: { label: "Wentylatory", desc: "Profil chłodzenia: cicho, pełne obroty, własna krzywa", icon: "fan", color: "cyan" },
  service: { label: "Usługa", desc: "Baza danych i inne usługi: włącz albo wyłącz jednym przyciskiem", icon: "database", color: "blue" },
  widget: { label: "Widżet", desc: "Muzyka, mikser, zegar, minutnik", icon: "layout-dashboard", color: "green" },
  tool: { label: "Narzędzie", desc: "Touchpad, schowek, preset ze stanu", icon: "mouse-pointer-2", color: "cyan" },
  page: { label: "Przejdź do strony", desc: "Przełącza stronę panelu", icon: "layers", color: "slate" },
  terminal: { label: "Terminal", desc: "PowerShell w folderze z gotowym poleceniem", icon: "terminal", color: "green" },
  ps: { label: "PowerShell w tle", desc: "Skrypt bez okna, wynik w powiadomieniu", icon: "square-terminal", color: "orange", advanced: true },
};

export const TYPE_ORDER = ["open", "terminal", "service", "media", "volume", "audio", "hotkey", "text", "system", "fans", "smart", "timer", "macro", "widget", "tool", "page", "ps"];
const TYPE_ART = new Set(["open", "terminal", "media", "volume", "audio", "hotkey", "text", "system", "smart", "timer", "macro", "widget"]);
export const typeArt = (t) => (TYPE_ART.has(t) ? `img/types/${t}.png` : null);
export const MACRO_STEP_TYPES = ["open", "terminal", "service", "media", "volume", "audio", "hotkey", "text", "system", "fans", "smart", "timer", "ps"];

export const SERVICES = [{ value: "postgres", label: "PostgreSQL", desc: "Baza danych", icon: "database" }];
export const SERVICE_OPS = [
  { value: "toggle", label: "Włącz albo wyłącz", desc: "Jedno dotknięcie zmienia stan, kafelek pokazuje, czy działa", icon: "toggle-right" },
  { value: "start", label: "Włącz", desc: "Uruchamia usługę", icon: "play" },
  { value: "stop", label: "Wyłącz", desc: "Zatrzymuje usługę", icon: "square" },
  { value: "restart", label: "Uruchom ponownie", desc: "Zatrzymuje i włącza", icon: "rotate-cw" },
];

export const TERM_SHELLS = [
  { value: "auto", label: "Automatycznie", desc: "PowerShell 7, jeśli jest, inaczej Windows PowerShell", icon: "circle-dot" },
  { value: "pwsh", label: "PowerShell 7", desc: "pwsh.exe", icon: "terminal" },
  { value: "powershell", label: "Windows PowerShell", desc: "powershell.exe (wbudowany)", icon: "square-terminal" },
  { value: "cmd", label: "Wiersz polecenia", desc: "cmd.exe, polecenie zawsze się uruchamia", icon: "hash" },
];
export const TERM_WINDOWS = [
  { value: "tab", label: "Nowa karta", desc: "W otwartym Windows Terminal", icon: "panels-top-left" },
  { value: "window", label: "Nowe okno", desc: "Windows Terminal w osobnym oknie", icon: "app-window" },
  { value: "console", label: "Klasyczna konsola", desc: "Bez Windows Terminal", icon: "app-window-mac" },
];
export const folderName = (dir) => String(dir || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || String(dir || "");

export const SMART_OPS = [
  { value: "toggle", label: "Włącz / wyłącz", short: "Przełącz", icon: "power", desc: "Włącza wyłączoną lampę, wyłącza włączoną", need: "switch", group: "power" },
  { value: "on", label: "Włącz", short: "Włącz", icon: "lightbulb", desc: "Zawsze włącza", need: "switch", group: "power" },
  { value: "off", label: "Wyłącz", short: "Wyłącz", icon: "moon", desc: "Zawsze wyłącza", need: "switch", group: "power" },
  { value: "sleep", label: "Wyłącz później", short: "Wyłącz później", icon: "timer", desc: "Wyłącznik czasowy w samej lampie, działa też przy wyłączonym komputerze", need: "countdown", group: "power" },
  { value: "brightness", label: "Jasność", short: "Ustaw", icon: "sun", desc: "Konkretny poziom jasności", need: "bright", group: "light" },
  { value: "brighter", label: "Jaśniej", short: "Jaśniej", icon: "plus", desc: "Każde dotknięcie trochę rozjaśnia", need: "bright", group: "light" },
  { value: "dimmer", label: "Ciemniej", short: "Ciemniej", icon: "minus", desc: "Każde dotknięcie trochę przyciemnia", need: "bright", group: "light" },
  { value: "color", label: "Kolor", short: "Kolor", icon: "palette", desc: "Wybrany kolor z jasnością albo gotowy nastrój", need: "colour", group: "color" },
  { value: "cycle", label: "Kolejny kolor", short: "Kolejny kolor", icon: "repeat", desc: "Każde dotknięcie to następny kolor tęczy", need: "colour", group: "color" },
  { value: "white", label: "Białe światło", short: "Biel", icon: "lightbulb", desc: "Z koloru wraca do białego światła", need: "white", group: "color" },
  { value: "scene", label: "Scena z aplikacji", short: "Scena", icon: "layers", desc: "Scena ostatnio wybrana w aplikacji Smart Life", need: "scene", group: "color" },
];
export const SMART_GROUPS = [
  { id: "power", label: "Zasilanie" },
  { id: "light", label: "Jasność" },
  { id: "color", label: "Kolor i tryb" },
];

export const SMART_COLORS = ["#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#00c7be", "#007aff", "#5856d6", "#af52de", "#ff2d55", "#ffffff"];
export const SMART_COLOR_NAMES = ["Czerwony", "Pomarańczowy", "Żółty", "Zielony", "Turkusowy", "Niebieski", "Indygo", "Fioletowy", "Malinowy", "Biały"];
export const SMART_MOODS = [
  { id: "morning", label: "Poranek", icon: "sunrise", color: "#ffc65c", level: 80 },
  { id: "evening", label: "Wieczór", icon: "sunset", color: "#ff8a3d", level: 45 },
  { id: "movie", label: "Kino", icon: "film", color: "#3d5afe", level: 15 },
  { id: "night", label: "Na noc", icon: "moon", color: "#ff4a1c", level: 5 },
  { id: "relax", label: "Relaks", icon: "leaf", color: "#b05cff", level: 35 },
  { id: "focus", label: "Skupienie", icon: "book-open", color: "#dcecff", level: 100 },
  { id: "sea", label: "Morze", icon: "waves", color: "#00c7be", level: 60 },
  { id: "party", label: "Impreza", icon: "party-popper", color: "#ff2d95", level: 100 },
];
export const SMART_CYCLE = [
  { h: 0, name: "czerwony" },
  { h: 30, name: "pomarańczowy" },
  { h: 55, name: "żółty" },
  { h: 120, name: "zielony" },
  { h: 180, name: "turkusowy" },
  { h: 220, name: "niebieski" },
  { h: 275, name: "fioletowy" },
  { h: 320, name: "różowy" },
];

export function smartDeviceIcon(category) {
  const c = String(category || "");
  if (["dj", "xdd", "fwd", "tyndj", "gyd"].includes(c)) return "lightbulb";
  if (["dd", "dc", "fsd", "tgq"].includes(c)) return "lamp-desk";
  if (["cz", "pc", "wkcz"].includes(c)) return "plug";
  if (["kg", "tgkg", "tdq", "clkg"].includes(c)) return "toggle-right";
  if (["fs", "fsd2", "kj"].includes(c)) return "fan";
  if (["wk", "wsdcg", "rs"].includes(c)) return "thermometer";
  return "house";
}

export const smartOpSupported = (op, caps) => {
  const need = SMART_OPS.find((o) => o.value === op)?.need;
  if (!caps || !need) return true;
  if (need === "bright") return Boolean(caps.bright || caps.colour);
  if (need === "white" || need === "scene") return Array.isArray(caps.modes) ? caps.modes.includes(need) : need === "white" && Boolean(caps.mode);
  if (need === "countdown") return Boolean(caps.countdown);
  return Boolean(caps[need]);
};

export const LIMITS = { macroSteps: 25, stepDelayMs: 30000, macroTotalDelayMs: 120000, label: 40, pages: 30, buttonsPerPage: 120 };

export const MODIFIERS = ["CTRL", "ALT", "SHIFT", "WIN"];

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

export const KEY_GROUPS = [
  { name: "Litery", keys: range(26, (i) => String.fromCharCode(65 + i)) },
  { name: "Cyfry", keys: range(10, String) },
  { name: "Funkcyjne", keys: range(24, (i) => `F${i + 1}`) },
  { name: "Nawigacja i edycja", keys: ["ENTER", "ESC", "TAB", "SPACE", "BACKSPACE", "DELETE", "INSERT", "HOME", "END", "PAGEUP", "PAGEDOWN", "LEFT", "UP", "RIGHT", "DOWN"] },
  { name: "Znaki", keys: ["MINUS", "EQUALS", "BRACKETLEFT", "BRACKETRIGHT", "SEMICOLON", "QUOTE", "BACKSLASH", "COMMA", "PERIOD", "SLASH", "BACKQUOTE"] },
  { name: "Klawiatura numeryczna", keys: [...range(10, (i) => `NUM${i}`), "NUMADD", "NUMSUBTRACT", "NUMMULTIPLY", "NUMDIVIDE", "NUMDECIMAL"] },
  { name: "Multimedia i przeglądarka", keys: ["MEDIAPLAY", "MEDIANEXT", "MEDIAPREV", "MEDIASTOP", "VOLUMEUP", "VOLUMEDOWN", "VOLUMEMUTE", "BROWSERBACK", "BROWSERFORWARD", "BROWSERREFRESH", "BROWSERHOME"] },
  { name: "Inne", keys: ["PRINTSCREEN", "PAUSE", "CAPSLOCK", "NUMLOCK", "SCROLLLOCK", "APPS"] },
];

const KEY_LABELS = {
  CTRL: "Ctrl", ALT: "Alt", SHIFT: "Shift", WIN: "Win",
  ENTER: "Enter", ESC: "Esc", TAB: "Tab", SPACE: "Spacja", BACKSPACE: "Backspace", DELETE: "Delete", INSERT: "Insert",
  HOME: "Home", END: "End", PAGEUP: "PgUp", PAGEDOWN: "PgDn", LEFT: "←", UP: "↑", RIGHT: "→", DOWN: "↓",
  PRINTSCREEN: "PrtSc", PAUSE: "Pause", CAPSLOCK: "Caps Lock", NUMLOCK: "Num Lock", SCROLLLOCK: "Scroll Lock", APPS: "Menu",
  MINUS: "-", EQUALS: "=", BRACKETLEFT: "[", BRACKETRIGHT: "]", SEMICOLON: ";", QUOTE: "'", BACKSLASH: "\\", COMMA: ",", PERIOD: ".", SLASH: "/", BACKQUOTE: "`",
  NUMADD: "Num +", NUMSUBTRACT: "Num -", NUMMULTIPLY: "Num *", NUMDIVIDE: "Num /", NUMDECIMAL: "Num .",
  MEDIAPLAY: "Play / pauza", MEDIANEXT: "Następny", MEDIAPREV: "Poprzedni", MEDIASTOP: "Stop",
  VOLUMEUP: "Głośniej", VOLUMEDOWN: "Ciszej", VOLUMEMUTE: "Wycisz",
  BROWSERBACK: "Wstecz", BROWSERFORWARD: "Dalej", BROWSERREFRESH: "Odśwież", BROWSERHOME: "Strona domowa",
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
    case "tool": return { type, tool: "touchpad" };
    case "macro": return { type, steps: [{ action: { type: "media", key: "playpause" }, delay: 0 }] };
    case "widget": return { type, widget: "nowplaying" };
    case "page": return { type, page: "" };
    case "ps": return { type, command: "" };
    case "terminal": return { type, shell: "auto", window: "tab", command: "", run: false };
    default: return { type: "open", target: "" };
  }
}

const find = (list, v) => list.find((x) => x.value === v);

const appNames = new Map();
export function rememberAppNames(list) {
  for (const a of list || []) appNames.set(a.id, a.name);
}
export function targetName(target) {
  const m = /^shell:AppsFolder\\(.+)$/i.exec(String(target || ""));
  if (!m) return target;
  const id = m[1];
  if (appNames.has(id)) return appNames.get(id);
  const bang = id.lastIndexOf("!");
  const tail = (bang > -1 ? id.slice(0, bang).split("_")[0].split(".").pop() : id.split("\\").pop()).replace(/\.exe$/i, "");
  return tail || id;
}

export function describeAction(a, { pageName } = {}) {
  if (!a) return "";
  switch (a.type) {
    case "open":
      if (a.close) return `Zamknij: ${targetName(a.target) || "program"}${a.force ? " (wymuś)" : ""}`;
      return a.target ? `Uruchom: ${targetName(a.target)}` : "Uruchom";
    case "media": return find(MEDIA_KEYS, a.key)?.label || "Multimedia";
    case "volume": return a.key === "set" ? `Głośność ${a.level ?? 50}%` : a.key === "mute" ? "Wycisz / przywróć" : `${find(VOLUME_KEYS, a.key)?.label || "Głośność"} (${a.steps || 3} ${plural(a.steps || 3, "krok", "kroki", "kroków")})`;
    case "hotkey": return Array.isArray(a.combo) ? (a.combo.length ? comboText(a.combo) : "Skrót (nie wybrano)") : `SendKeys: ${a.keys || ""}`;
    case "text": return `Tekst: ${String(a.text || "").replace(/\s+/g, " ").slice(0, 40)}${(a.text || "").length > 40 ? "…" : ""}`;
    case "system": return find(SYSTEM_KEYS, a.key)?.label || "System";
    case "fans": return `Wentylatory: ${(find(FAN_PROFILES, a.profile)?.label || "profil").toLowerCase()}`;
    case "service": {
      const name = find(SERVICES, a.name)?.label || "Usługa";
      return { start: `${name}: włącz`, stop: `${name}: wyłącz`, restart: `${name}: uruchom ponownie` }[a.op] || name;
    }
    case "smart": {
      const mood = a.op === "color" ? SMART_MOODS.find((m) => m.color === a.color && m.level === a.level) : null;
      const op =
        a.op === "brightness" ? `Jasność ${a.level ?? 100}%`
        : a.op === "brighter" ? `Jaśniej o ${a.step ?? 20}%`
        : a.op === "dimmer" ? `Ciemniej o ${a.step ?? 20}%`
        : a.op === "sleep" ? `Wyłącz za ${minutesText(a.minutes ?? 30)}`
        : mood ? mood.label
        : a.op === "color" ? `Kolor ${a.color || ""}${a.level ? `, ${a.level}%` : ""}`
        : find(SMART_OPS, a.op)?.label || "Smarthome";
      return a.name ? `${op}: ${a.name}` : op;
    }
    case "macro": {
      const n = a.steps?.length || 0;
      return `Preset: ${n} ${plural(n, "krok", "kroki", "kroków")}`;
    }
    case "audio": {
      if (a.op === "output") return `Wyjście: ${a.name || "urządzenie"}`;
      if (a.op === "cycle") return "Następne wyjście dźwięku";
      if (a.op === "mic") return a.mode === "mute" ? "Wycisz mikrofon" : a.mode === "unmute" ? "Włącz mikrofon" : "Mikrofon wł. / wył.";
      const app = a.name || (a.app === "_system" ? "Dźwięki systemu" : a.app) || "aplikacja";
      if (a.op === "appvol") return `${app}: ${a.level ?? 50}%`;
      return a.mode === "unmute" ? `Włącz dźwięk: ${app}` : `Wycisz: ${app}`;
    }
    case "timer": {
      const then = a.then && a.then !== "none" ? `, potem: ${(find(TIMER_THEN, a.then)?.label || "").toLowerCase()}` : "";
      return a.ask ? `${a.label || "Minutnik"}, czas przy dotknięciu${then}` : `${a.label || "Minutnik"} ${minutesText(a.minutes)}${then}`;
    }
    case "tool": return find(TOOLS, a.tool)?.label || "Narzędzie";
    case "widget": return `Widżet: ${find(WIDGETS, a.widget)?.label || ""}`;
    case "page": return `Strona: ${pageName?.(a.page) || "?"}`;
    case "ps": return `PowerShell: ${String(a.command || "").split("\n")[0].slice(0, 40)}`;
    case "terminal": {
      const cmd = String(a.command || "").split("\n")[0].slice(0, 40);
      const where = a.dir ? ` w ${folderName(a.dir)}` : "";
      if (!cmd) return `Terminal${where}${a.admin ? " (administrator)" : ""}`;
      return `${a.run ? "Uruchom" : "Wpisz"} w terminalu${where}: ${cmd}`;
    }
    default: return "";
  }
}

const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const firstLine = (s) => String(s || "").split("\n").find((l) => l.trim())?.trim() || "";

export function actionDetail(a, label = "", { pageName } = {}) {
  if (!a) return null;
  let d = null;
  switch (a.type) {
    case "terminal": {
      const cmd = firstLine(a.command);
      const where = a.dir ? `${folderName(a.dir)}${a.admin ? " · admin" : ""}` : a.admin ? "administrator" : "";
      d = cmd && norm(cmd) !== norm(label) ? { text: `› ${cmd}`, mono: true } : where ? { text: where, mono: true } : null;
      break;
    }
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
      d = { text: a.ask ? "wybór czasu" : minutesText(a.minutes) };
      break;
    case "open":
      if (a.close) d = { text: a.force ? "Zamknij (wymuś)" : "Zamknij" };
      else if (/^https?:\/\//i.test(a.target || "")) d = { text: String(a.target).replace(/^https?:\/\//i, "").replace(/\/$/, ""), mono: true };
      break;
    case "audio":
      if (a.op === "appvol") d = { text: `${a.level ?? 50}%` };
      else if (a.op === "output" && a.name) d = { text: a.name };
      break;
    case "smart":
      if (a.op === "brightness" || (a.op === "color" && a.level)) d = { text: `${a.level ?? 100}%` };
      else if (a.op === "brighter" || a.op === "dimmer") d = { text: `${a.op === "brighter" ? "+" : "−"}${a.step ?? 20}%` };
      else if (a.op === "sleep") d = { text: `za ${minutesText(a.minutes ?? 30)}` };
      break;
    default:
      break;
  }
  if (!d || !d.text || norm(d.text) === norm(label) || norm(label).includes(norm(d.text))) return null;
  return d;
}

export function actionIcon(a) {
  if (!a) return "circle-help";
  if (a.type === "media") return find(MEDIA_KEYS, a.key)?.icon || "music";
  if (a.type === "volume") return find(VOLUME_KEYS, a.key)?.icon || "volume-2";
  if (a.type === "system") return find(SYSTEM_KEYS, a.key)?.icon || "power";
  if (a.type === "fans") return "fan";
  if (a.type === "service") return find(SERVICES, a.name)?.icon || "database";
  if (a.type === "widget") return find(WIDGETS, a.widget)?.icon || "layout-dashboard";
  if (a.type === "smart") return a.op === "toggle" || a.op === "on" ? "lightbulb" : find(SMART_OPS, a.op)?.icon || "lightbulb";
  if (a.type === "audio") return a.op === "mic" ? (a.mode === "mute" ? "mic-off" : "mic") : a.op === "output" ? "headphones" : find(AUDIO_OPS, a.op)?.icon || "speaker";
  if (a.type === "tool") return find(TOOLS, a.tool)?.icon || "mouse-pointer-2";
  if (a.type === "open" && a.close) return "circle-x";
  return ACTION_TYPES[a.type]?.icon || "circle-help";
}

export const isDangerous = (a) => a?.type === "system" && ["restart", "shutdown", "sleep"].includes(a.key);

export function validateAction(a, { inMacro = false, pages = [] } = {}) {
  if (!a || !ACTION_TYPES[a.type]) return "Wybierz typ akcji";
  if (inMacro && !MACRO_STEP_TYPES.includes(a.type)) return "Ten typ nie może być krokiem presetu";
  switch (a.type) {
    case "open":
      if (!String(a.target || "").trim()) return "Podaj, co uruchomić";
      if (a.target.length > 1024) return "Ścieżka jest za długa";
      return true;
    case "hotkey":
      if (Array.isArray(a.combo)) {
        if (!a.combo.length) return "Wybierz klawisze skrótu";
        if (a.combo.length > 5) return "Skrót może mieć najwyżej 5 klawiszy";
        if (a.combo.every((k) => MODIFIERS.includes(k)) && a.combo.length > 1) return "Dodaj klawisz główny (np. literę) do modyfikatorów";
        return true;
      }
      return String(a.keys || "").length ? true : "Wpisz sekwencję klawiszy";
    case "text":
      if (!String(a.text || "").length) return "Wpisz tekst";
      return a.text.length > 4000 ? "Tekst jest za długi (maks. 4000 znaków)" : true;
    case "ps":
      if (!String(a.command || "").trim()) return "Wpisz polecenie PowerShell";
      return a.command.length > 8000 ? "Polecenie jest za długie" : true;
    case "terminal":
      if (/["<>|*?]/.test(String(a.dir || ""))) return "Folder zawiera niedozwolone znaki";
      if (String(a.dir || "").length > 260) return "Ścieżka folderu jest za długa";
      return String(a.command || "").length > 4000 ? "Polecenie jest za długie (maks. 4000 znaków)" : true;
    case "macro": {
      const steps = a.steps || [];
      if (!steps.length) return "Dodaj co najmniej jeden krok";
      if (steps.length > LIMITS.macroSteps) return `Preset może mieć najwyżej ${LIMITS.macroSteps} kroków`;
      let total = 0;
      for (let i = 0; i < steps.length; i++) {
        const r = validateAction(steps[i].action, { inMacro: true });
        if (r !== true) return `Krok ${i + 1}: ${r}`;
        total += Number(steps[i].delay) || 0;
      }
      return total > LIMITS.macroTotalDelayMs ? "Suma przerw w presecie przekracza 2 minuty" : true;
    }
    case "fans":
      return FAN_PROFILES.some((p) => p.value === a.profile) ? true : "Wybierz profil wentylatorów";
    case "service":
      if (!SERVICES.some((x) => x.value === a.name)) return "Wybierz usługę";
      return SERVICE_OPS.some((o) => o.value === (a.op || "toggle")) ? true : "Wybierz, co zrobić";
    case "smart":
      if (!a.device) return "Wybierz urządzenie";
      if (!/^[\w-]{6,64}$/.test(a.device)) return "Nieprawidłowe urządzenie";
      if (!SMART_OPS.some((o) => o.value === a.op)) return "Wybierz, co zrobić";
      if (a.op === "brightness" && !(Number(a.level) >= 1 && Number(a.level) <= 100)) return "Jasność od 1 do 100%";
      if (a.op === "color" && !/^#[0-9a-f]{6}$/i.test(String(a.color || ""))) return "Wybierz kolor";
      if (a.op === "color" && a.level != null && !(Number(a.level) >= 1 && Number(a.level) <= 100)) return "Jasność od 1 do 100%";
      if ((a.op === "brighter" || a.op === "dimmer") && !(Number(a.step ?? 20) >= 5 && Number(a.step ?? 20) <= 50)) return "Krok od 5 do 50%";
      if (a.op === "sleep" && !(Number(a.minutes ?? 30) >= 1 && Number(a.minutes ?? 30) <= 1440)) return "Czas od 1 minuty do 24 godzin";
      return true;
    case "audio":
      if (!AUDIO_OPS.some((o) => o.value === a.op)) return "Wybierz, co zrobić";
      if (a.op === "output" && !/^\{[\d.]+\}\.\{[0-9a-f-]{36}\}$/i.test(String(a.device || ""))) return "Wybierz urządzenie dźwięku";
      if ((a.op === "appmute" || a.op === "appvol") && !/^(_system|[a-z0-9][\w .+-]{0,63})$/.test(String(a.app || ""))) return "Wybierz aplikację";
      if (a.op === "appvol" && !(Number(a.level) >= 0 && Number(a.level) <= 100)) return "Głośność od 0 do 100%";
      return true;
    case "timer":
      if (!(Number(a.minutes) >= 1 && Number(a.minutes) <= 1440)) return "Czas od 1 minuty do 24 godzin";
      if (!TIMER_THEN.some((t) => t.value === a.then)) return "Wybierz, co zrobić po czasie";
      if (a.then === "button" && !a.button) return "Wybierz przycisk do uruchomienia";
      return String(a.label || "").length > 40 ? "Nazwa minutnika jest za długa" : true;
    case "tool":
      return TOOLS.some((t) => t.value === a.tool) ? true : "Wybierz narzędzie";
    case "page":
      if (!a.page) return "Wybierz stronę";
      return pages.length && !pages.some((p) => p.id === a.page) ? "Ta strona już nie istnieje" : true;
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
    S({ type: "audio", op: "appmute", app: "_system", name: "Dźwięki systemowe", mode: "mute" }, 150),
    S({ type: "media", key: "pause" }),
  ],
};

export const TEMPLATES = [
  T("Presety", "Start pracy", "briefcase", "green", {
    type: "macro",
    steps: [
      S(TERM("code ."), 2000),
      S(TERM("git pull"), 1000),
      S({ type: "volume", key: "set", level: 30 }, 300),
      S({ type: "timer", minutes: 50, then: "none", label: "Praca" }),
    ],
  }),
  T("Presety", "Spotkanie", "users", "blue", {
    type: "macro",
    steps: [
      S({ type: "media", key: "pause" }, 300),
      S({ type: "audio", op: "mic", mode: "unmute" }, 300),
      S({ type: "volume", key: "set", level: 50 }, 300),
      S({ type: "open", target: "https://meet.google.com/" }),
    ],
  }),
  T("Presety", "Skupienie", "focus", "orange", FOCUS_PRESET),
  T("Presety", "Granie", "gamepad-2", "violet", {
    type: "macro",
    steps: [
      S({ type: "open", target: "steam:" }, 2000),
      S({ type: "open", target: "discord:" }, 2000),
      S({ type: "volume", key: "set", level: 60 }),
    ],
  }),
  T("Presety", "Wieczór z filmem", "clapperboard", "violet", {
    type: "macro",
    steps: [
      S({ type: "open", target: "https://www.youtube.com/" }, 1000),
      S({ type: "volume", key: "set", level: 40 }, 300),
      S({ type: "timer", minutes: 90, then: "pause", label: "Wyłącznik" }),
    ],
  }),
  T("Presety", "Koniec dnia", "moon-star", "slate", {
    type: "macro",
    steps: [
      S({ type: "open", target: "code", close: true }, 300),
      S({ type: "open", target: "discord:", close: true, force: true }, 300),
      S({ type: "media", key: "pause" }, 300),
      S({ type: "system", key: "lock" }),
    ],
  }, { confirm: true }),
  T("Presety", "Muzyka do pracy", "headphones", "pink", {
    type: "macro",
    steps: [
      S({ type: "open", target: "spotify:" }, 3000),
      S({ type: "media", key: "playpause" }, 300),
      S({ type: "volume", key: "set", level: 35 }),
    ],
  }),
  T("Presety", "Przerwa", "coffee", "pink", {
    type: "macro",
    steps: [
      S({ type: "media", key: "pause" }, 300),
      S({ type: "system", key: "lock" }),
    ],
  }),
  T("Presety", "Preset ze stanu", "clapperboard", "pink", { type: "tool", tool: "scene" }),

  T("Multimedia", "Odtwórz / pauza", "play", "violet", { type: "media", key: "playpause" }),
  T("Multimedia", "Następny", "skip-forward", "violet", { type: "media", key: "next" }),
  T("Multimedia", "Poprzedni", "skip-back", "violet", { type: "media", key: "prev" }),
  T("Multimedia", "Wycisz", "volume-x", "blue", { type: "volume", key: "mute" }),
  T("Multimedia", "Głośniej", "volume-2", "blue", { type: "volume", key: "up", steps: 3 }),
  T("Multimedia", "Ciszej", "volume-1", "blue", { type: "volume", key: "down", steps: 3 }),
  T("Multimedia", "Głośność 30%", "sliders-horizontal", "blue", { type: "volume", key: "set", level: 30 }),

  T("Aplikacje", "Spotify", "music", "green", { type: "open", target: "spotify:" }),
  T("Aplikacje", "Przeglądarka", "globe", "blue", { type: "open", target: "https://" }),
  T("Aplikacje", "Eksplorator", "folder-open", "gold", { type: "open", target: "explorer.exe" }),
  T("Aplikacje", "Pobrane", "download", "gold", { type: "open", target: "shell:Downloads" }),
  T("Aplikacje", "Notatnik", "notebook-pen", "slate", { type: "open", target: "notepad.exe" }),
  T("Aplikacje", "Kalkulator", "calculator", "orange", { type: "open", target: "calc.exe" }),
  T("Aplikacje", "Ustawienia", "settings", "cyan", { type: "open", target: "ms-settings:" }),
  T("Aplikacje", "Menedżer zadań", "activity", "rose", { type: "open", target: "taskmgr.exe" }),

  T("Programista", "Terminal", "terminal", "green", { type: "terminal", shell: "auto", window: "tab" }),
  T("Programista", "Terminal (administrator)", "shield", "rose", { type: "terminal", shell: "auto", window: "window", admin: true }),
  T("Programista", "git status", "git-branch", "orange", { type: "terminal", shell: "auto", window: "tab", command: "git status", run: false }),
  T("Programista", "git pull", "git-branch", "orange", { type: "terminal", shell: "auto", window: "tab", command: "git pull", run: true }),
  T("Programista", "npm run dev", "code", "green", { type: "terminal", shell: "auto", window: "tab", command: "npm run dev", run: true }),
  T("Programista", "Serwery na portach", "server", "green", { type: "widget", widget: "devservers" }, { size: "2x2" }),
  T("Programista", "Projekty z VS Code", "folder-open", "blue", { type: "widget", widget: "projects" }, { size: "2x2" }),
  T("Programista", "Claude: limity i sesje", "bot", "orange", { type: "widget", widget: "claude" }, { size: "2x2" }),
  T("Programista", "PostgreSQL", "database", "blue", { type: "service", name: "postgres", op: "toggle" }),
  T("Programista", "localhost:3000", "globe", "blue", { type: "open", target: "http://localhost:3000" }),
  T("Programista", "Kontenery Docker", "boxes", "blue", { type: "terminal", shell: "auto", window: "tab", command: "docker ps", run: true }),
  T("Programista", "Zwolnij port 3000", "plug", "rose", {
    type: "ps",
    command: "$p = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique\nif (-not $p) { 'Port 3000 jest wolny' } else { $p | ForEach-Object { $n = (Get-Process -Id $_).ProcessName; Stop-Process -Id $_ -Force; \"Zamknięto $n ($_)\" } }",
  }, { confirm: true }),
  T("Programista", "Plik hosts", "file-text", "slate", { type: "terminal", shell: "auto", window: "window", command: "notepad \"$env:WINDIR\\System32\\drivers\\etc\\hosts\"; exit", run: true, admin: true }),

  T("Skróty", "Kopiuj", "copy", "gold", { type: "hotkey", combo: ["CTRL", "C"] }),
  T("Skróty", "Wklej", "clipboard-paste", "gold", { type: "hotkey", combo: ["CTRL", "V"] }),
  T("Skróty", "Cofnij", "undo-2", "gold", { type: "hotkey", combo: ["CTRL", "Z"] }),
  T("Skróty", "Pokaż pulpit", "monitor", "cyan", { type: "hotkey", combo: ["WIN", "D"] }),
  T("Skróty", "Przełącz okno", "app-window", "cyan", { type: "hotkey", combo: ["ALT", "TAB"] }),
  T("Skróty", "Wycinek ekranu", "scissors", "pink", { type: "hotkey", combo: ["SHIFT", "WIN", "S"] }),
  T("Skróty", "Historia schowka", "clipboard", "pink", { type: "hotkey", combo: ["WIN", "V"] }),
  T("Skróty", "Emoji", "smile", "gold", { type: "hotkey", combo: ["WIN", "PERIOD"] }),
  T("Skróty", "Nagraj ekran", "video", "rose", { type: "hotkey", combo: ["ALT", "WIN", "R"] }),
  T("Skróty", "Game Bar", "gamepad-2", "green", { type: "hotkey", combo: ["WIN", "G"] }),
  T("Skróty", "Zamknij okno", "x", "rose", { type: "hotkey", combo: ["ALT", "F4"] }, { confirm: true }),
  T("Skróty", "Wycisz mikrofon (Teams)", "mic-off", "violet", { type: "hotkey", combo: ["CTRL", "SHIFT", "M"] }),

  T("System", "Zablokuj", "lock", "slate", { type: "system", key: "lock" }),
  T("System", "Wyłącz ekran", "monitor-off", "slate", { type: "system", key: "displayoff" }),
  T("System", "Uśpij", "moon", "violet", { type: "system", key: "sleep" }, { confirm: true }),
  T("System", "Opróżnij kosz", "trash-2", "orange", { type: "system", key: "emptybin" }, { confirm: true }),
  T("System", "Uruchom ponownie", "rotate-cw", "rose", { type: "system", key: "restart" }, { confirm: true }),
  T("System", "Wyłącz", "power", "rose", { type: "system", key: "shutdown" }, { confirm: true }),

  T("Widżety", "Teraz odtwarzane", "disc-3", "violet", { type: "widget", widget: "nowplaying" }, { size: "2x2" }),
  T("Widżety", "Głośność", "volume-2", "blue", { type: "widget", widget: "volume" }, { size: "2x1" }),
  T("Widżety", "Zegar", "clock", "cyan", { type: "widget", widget: "clock" }, { size: "2x1" }),
  T("Widżety", "Wydajność", "activity", "green", { type: "widget", widget: "stats" }, { size: "2x1" }),
  T("Widżety", "Mikser", "audio-lines", "blue", { type: "widget", widget: "mixer" }, { size: "2x2" }),
  T("Widżety", "Minutnik", "timer", "orange", { type: "widget", widget: "timer" }, { size: "2x1" }),
  T("Widżety", "Serwery", "server", "green", { type: "widget", widget: "devservers" }, { size: "2x2" }),
  T("Widżety", "Projekty", "folder-open", "blue", { type: "widget", widget: "projects" }, { size: "2x2" }),
  T("Widżety", "Claude", "bot", "orange", { type: "widget", widget: "claude" }, { size: "2x2" }),

  T("Dźwięk i narzędzia", "Mikrofon", "mic", "rose", { type: "audio", op: "mic", mode: "toggle" }),
  T("Dźwięk i narzędzia", "Następne wyjście", "headphones", "blue", { type: "audio", op: "cycle" }),
  T("Dźwięk i narzędzia", "Minutnik 25 min", "timer", "orange", { type: "timer", minutes: 25, then: "none", label: "Skupienie" }),
  T("Dźwięk i narzędzia", "Muzyka stop za 30 min", "moon-star", "violet", { type: "timer", minutes: 30, then: "pause", label: "Wyłącznik" }),
  T("Dźwięk i narzędzia", "Touchpad", "mouse-pointer-2", "cyan", { type: "tool", tool: "touchpad" }),
  T("Dźwięk i narzędzia", "Schowek", "clipboard", "lime", { type: "tool", tool: "clipboard" }),
  T("Dźwięk i narzędzia", "Preset ze stanu", "clapperboard", "pink", { type: "tool", tool: "scene" }),

  T("Tekst i skrypty", "Podpis e-mail", "mail", "lime", { type: "text", text: "Pozdrawiam serdecznie,\n" }),
  T("Tekst i skrypty", "¯\\_(ツ)_/¯", "smile", "lime", { type: "text", text: "¯\\_(ツ)_/¯" }),
  T("Tekst i skrypty", "Wolne miejsce na C:", "hard-drive", "orange", { type: "ps", command: "\"{0:N1} GB wolnego na C:\" -f ((Get-PSDrive C).Free / 1GB)" }),
  T("Tekst i skrypty", "Adres IP komputera", "wifi", "orange", { type: "ps", command: "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notmatch 'Loopback' -and $_.PrefixOrigin -ne 'WellKnown' } | Select-Object -First 1).IPAddress" }),
];

export const TEMPLATE_CATEGORIES = [...new Set(TEMPLATES.map((t) => t.category))];

export const accentVar = (color) => `var(--${COLORS.some((c) => c.value === color) ? color : "cyan"})`;
