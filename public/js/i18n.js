const data = globalThis.DECKLY_LANG || {};
const dict = data.dict || {};
const code = data.lang || "pl";
const tag = data.locale || "pl-PL";
const templates = new WeakMap();

export const LANG_NAMES = { pl: "Polski", en: "English", de: "Deutsch" };
export const lang = () => code;
export const locale = () => tag;
export const comma = () => (code === "en" ? "." : ",");

function keyOf(strings) {
  let key = templates.get(strings);
  if (key === undefined) {
    key = strings.reduce((out, s, i) => `${out}{${i - 1}}${s}`);
    templates.set(strings, key);
  }
  return key;
}

export function tr(text, ...vals) {
  if (Array.isArray(text)) {
    const key = keyOf(text);
    return (dict[key] ?? key).replace(/\{(\d)\}/g, (_, i) => String(vals[i]));
  }
  return dict[text] ?? text;
}

export function trx(text, ...parts) {
  return (dict[text] ?? text)
    .split(/(\{\d\})/)
    .filter(Boolean)
    .map((s) => (/^\{\d\}$/.test(s) ? parts[Number(s[1])] : s));
}

export const lowerFirst = (s) => (s && code !== "de" ? s[0].toLowerCase() + s.slice(1) : s || "");

export const forms = (one, few, many) => [one, few, many];

export function plural(n, one, few, many) {
  const other = code === "pl" ? null : dict[`${one}|${few}|${many}`];
  if (other) {
    const [single, several] = other.split("|");
    return n === 1 ? single : several;
  }
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (n === 1) return one;
  if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return few;
  return many;
}
