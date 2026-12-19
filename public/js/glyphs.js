import { hasIcon } from "./utils.js";
import { actionIcon } from "./action-types.js";
import { tr } from "./i18n.js";

const MAP = {
  "💻": "laptop", "🖥": "monitor", "⌨": "keyboard", "🖱": "mouse", "🖲": "mouse", "🖨": "printer", "📱": "smartphone", "📲": "smartphone",
  "🧑‍💻": "laptop", "👨‍💻": "laptop", "👩‍💻": "laptop", "🪟": "app-window", "🐛": "code", "🐞": "code", "🐳": "boxes", "🧪": "code",
  "✨": "star", "⭐": "star", "🌟": "star", "💫": "star", "🎯": "focus",
  "🎵": "music", "🎶": "music", "🎼": "music", "🎸": "music", "🎻": "music", "🥁": "music", "🎹": "keyboard-music",
  "🎧": "headphones", "🎤": "mic", "🎙": "mic-vocal", "📻": "radio", "📢": "volume-2", "📣": "volume-2",
  "🔊": "volume-2", "🔉": "volume-1", "🔈": "volume-1", "🔇": "volume-x", "🔔": "bell", "🔕": "bell",
  "⏯": "play", "▶": "play", "⏸": "pause", "⏹": "square", "⏺": "circle-dot", "⏭": "skip-forward", "⏮": "skip-back",
  "⏩": "fast-forward", "⏪": "rewind", "🔁": "repeat", "🔂": "repeat-1", "🔀": "shuffle", "⏏": "arrow-up",
  "🎬": "clapperboard", "🎥": "video", "📹": "video", "📷": "camera", "📸": "camera", "📺": "tv", "🍿": "film", "🎞": "film",
  "🎮": "gamepad-2", "🕹": "joystick", "👾": "ghost", "🏆": "trophy", "🥇": "trophy", "⚔": "swords", "🗡": "swords",
  "💼": "briefcase", "📁": "folder", "📂": "folder-open", "🗂": "folder", "📄": "file-text", "📃": "file-text", "📑": "file-text",
  "📝": "notebook-pen", "📓": "notebook-pen", "📒": "notebook-pen", "📔": "notebook-pen", "📖": "book-open", "📚": "book-open",
  "📰": "newspaper", "✏": "pencil", "🖊": "pen-tool", "🖋": "pen-tool", "🖌": "paintbrush", "🎨": "palette", "🌈": "palette",
  "🌐": "globe", "🌍": "globe", "🌎": "globe", "🌏": "globe", "🔗": "link", "📧": "mail", "✉": "mail", "📨": "mail", "📩": "mail",
  "💬": "message-circle", "🗨": "message-circle", "📞": "phone", "☎": "phone", "📡": "signal", "📶": "signal", "🛜": "wifi",
  "📅": "calendar", "📆": "calendar-days", "🗓": "calendar-days", "⏰": "alarm-clock", "⏱": "timer", "⏲": "timer",
  "🕐": "clock", "🕒": "clock", "🕘": "clock", "⌛": "hourglass", "⏳": "hourglass",
  "⚙": "settings", "🔧": "wrench", "🧰": "wrench", "🛠": "hammer", "🔨": "hammer", "🔩": "cog",
  "🔒": "lock", "🔐": "lock", "🔓": "lock-open", "🔑": "key-round", "🗝": "key-round", "🛡": "shield",
  "⚡": "zap", "🔌": "plug", "🔋": "battery", "🪫": "battery", "💡": "lightbulb", "🔦": "lightbulb", "🔆": "sun", "🔅": "sun",
  "🔥": "flame", "🕯": "flame", "💧": "droplet", "☁": "cloud", "🌧": "cloud", "❄": "fan", "🌡": "thermometer",
  "🌙": "moon", "🌛": "moon", "🌜": "moon", "🌚": "moon", "🌃": "moon-star", "💤": "moon-star", "😴": "bed", "🛏": "bed",
  "☀": "sun", "🌞": "sun", "🌤": "sun", "🌅": "sunrise", "🌄": "sunrise", "🌇": "sunset", "🌆": "sunset",
  "🏠": "house", "🏡": "house", "🚪": "door-open", "🛋": "lamp", "🪔": "lamp",
  "☕": "coffee", "🍵": "coffee", "🍕": "pizza", "🍔": "utensils", "🍽": "utensils", "🍴": "utensils",
  "🍺": "beer", "🍻": "beer", "🍷": "wine", "🥂": "wine", "🎂": "cake", "🍰": "cake", "🧁": "cake",
  "🐶": "dog", "🐕": "dog", "🐱": "cat", "🐈": "cat", "🌿": "leaf", "🍃": "leaf", "🌱": "leaf", "🌲": "trees", "🌳": "trees",
  "⛰": "mountain", "🏔": "mountain", "⛵": "sailboat", "🚲": "bike", "🚴": "bike", "🏃": "footprints", "🚶": "footprints",
  "🚗": "car", "🚙": "car", "✈": "plane", "📍": "map-pin", "📌": "map-pin", "🗺": "map-pin", "🧭": "compass",
  "🚀": "rocket", "🎉": "party-popper", "🎊": "party-popper", "🎁": "gift", "👑": "crown", "💀": "skull", "☠": "skull", "👻": "ghost",
  "❤": "heart", "💖": "heart", "💜": "heart", "💙": "heart", "💚": "heart", "🧡": "heart", "💛": "heart", "🖤": "heart", "🤍": "heart",
  "😀": "smile", "😃": "smile", "😄": "smile", "😁": "smile", "😊": "smile", "🙂": "smile", "😎": "smile", "😉": "smile", "🤩": "smile",
  "🤖": "bot", "🧠": "brain", "🧩": "blocks", "📦": "package", "🗃": "archive", "🗄": "archive", "🗑": "trash-2",
  "💾": "save", "💿": "disc-3", "📀": "disc-3", "🖼": "image", "🔍": "search", "🔎": "search", "👀": "eye", "👁": "eye", "🙈": "eye-off",
  "📊": "chart-area", "📈": "chart-line", "📉": "chart-line", "🧮": "calculator", "🔢": "hash", "#⃣": "hash",
  "👤": "user", "👥": "users", "👪": "users", "💪": "dumbbell", "🏋": "dumbbell", "🎓": "graduation-cap", "👶": "baby",
  "✂": "scissors", "📋": "clipboard", "🔖": "bookmark", "🏷": "tag", "🛒": "shopping-cart",
  "📤": "upload", "📥": "download", "⬇": "download", "⬆": "upload", "🔄": "refresh-cw", "🔃": "refresh-cw",
  "↩": "undo-2", "🔙": "arrow-left", "⬅": "arrow-left", "➡": "arrow-right", "↗": "arrow-up-right",
  "⏻": "power", "🔴": "circle-dot", "🟢": "circle-dot", "🔵": "circle-dot", "✅": "circle-check", "✔": "check", "❌": "circle-x",
  "✖": "x", "⚠": "triangle-alert", "ℹ": "info", "❓": "circle-help", "❔": "circle-help", "🛑": "circle-stop", "🧹": "brush",
};

export function glyphFor(emoji) {
  const e = String(emoji || "").replace(/️/g, "").trim();
  if (!e) return null;
  const hit = MAP[e] || MAP[[...e][0]];
  return hit && hasIcon(hit) ? hit : null;
}

const NAME_ICONS = [
  [/\b(dev|kod|code|git|terminal|programow|programmier|coding)/, "code"],
  [/\b(muzyk|media|medien|audio|dzwiek|spotify|music|musik|sound)/, "music"],
  [/\b(aplikac|apps?\b|anwendung|program)/, "app-window"],
  [/\b(system|komputer|computer|rechner|pc\b|windows)/, "monitor-cog"],
  [/\b(gr[ay]\b|gry|granie|gaming|game|steam|spiel)/, "gamepad-2"],
  [/\b(prac|biur|office|work|arbeit|buro)/, "briefcase"],
  [/\b(dom\b|domow|home|smart|swiatl|light|licht|lamp|zuhause)/, "house"],
  [/\b(stream|nagryw|record|aufnahm|obs\b|podcast)/, "mic-vocal"],
  [/\b(kino|film|netflix|youtube|serial)/, "clapperboard"],
  [/\b(czat|chat|discord|komunik)/, "message-circle"],
  [/\b(spotkan|meet|teams|zoom|besprech)/, "users"],
  [/\b(skrot|klawisz|hotkey|shortcut|keyboard|tast)/, "keyboard"],
  [/\b(narzedz|tools?\b|werkzeug)/, "wrench"],
  [/\b(www|web|stron|przegladar|browser)/, "globe"],
  [/\b(preset|tryb|mode|modus|scen|szen|aktion|action)/, "workflow"],
  [/\b(glown|start|main|haupt)/, "layout-grid"],
  [/\b(now[ea]|new|neu)/, "star"],
];
const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l");

function iconFromName(name) {
  const n = fold(name);
  for (const [re, ic] of NAME_ICONS) if (re.test(n)) return ic;
  return null;
}

export function pageIconName(p) {
  if (p?.icon && hasIcon(p.icon)) return p.icon;
  return glyphFor(p?.emoji) || iconFromName(p?.name) || "layers";
}

export function buttonIconName(b) {
  if (b?.icon && hasIcon(b.icon)) return b.icon;
  return glyphFor(b?.emoji) || actionIcon(b?.action);
}
