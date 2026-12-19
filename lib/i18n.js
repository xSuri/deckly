"use strict";

const fs = require("fs");
const path = require("path");

const LANGS = ["pl", "en", "de"];
const LANG_NAMES = { pl: "Polski", en: "English", de: "Deutsch" };
const LOCALES = { pl: "pl-PL", en: "en-GB", de: "de-DE" };
const SERVER_DIR = path.join(__dirname, "lang");
const PANEL_DIR = path.join(__dirname, "..", "public", "lang");

let current = "pl";
let dict = {};
const templates = new WeakMap();
const files = new Map();

function readDict(dir, code) {
  if (code === "pl" || !LANGS.includes(code)) return {};
  const file = path.join(dir, `${code}.json`);
  if (!files.has(file)) {
    try {
      files.set(file, JSON.parse(fs.readFileSync(file, "utf8")));
    } catch (err) {
      console.error(`   Language file ${code}.json: ${err.message}`);
      return {};
    }
  }
  return files.get(file);
}

function systemLang() {
  const sys = String(Intl.DateTimeFormat().resolvedOptions().locale || "").slice(0, 2).toLowerCase();
  return LANGS.includes(sys) ? sys : "en";
}

const resolveLang = (setting) => (LANGS.includes(setting) ? setting : systemLang());

function setLang(code) {
  const next = LANGS.includes(code) ? code : "pl";
  if (next !== current) {
    current = next;
    dict = readDict(SERVER_DIR, next);
  }
  return current;
}

const lang = () => current;
const locale = () => LOCALES[current];
const comma = () => (current === "en" ? "." : ",");

function keyOf(strings) {
  let key = templates.get(strings);
  if (key === undefined) {
    key = strings.reduce((out, s, i) => `${out}{${i - 1}}${s}`);
    templates.set(strings, key);
  }
  return key;
}

const fill = (text, vals) => text.replace(/\{(\d)\}/g, (_, i) => String(vals[i]));

function tr(text, ...vals) {
  if (Array.isArray(text)) {
    const key = keyOf(text);
    return fill(dict[key] ?? key, vals);
  }
  return dict[text] ?? text;
}

const N = (text) => text;

function plural(n, one, few, many) {
  const other = current === "pl" ? null : dict[`${one}|${few}|${many}`];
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

function panelScript() {
  files.delete(path.join(PANEL_DIR, `${current}.json`));
  const data = { lang: current, locale: locale(), dict: readDict(PANEL_DIR, current) };
  return `window.DECKLY_LANG = ${JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")};\n`;
}

function relabeler(keys) {
  let map = null;
  return (text) => {
    if (!map) {
      map = new Map();
      for (const key of keys) for (const code of LANGS) {
        const said = code === "pl" ? key : readDict(SERVER_DIR, code)[key] ?? key;
        if (!map.has(said)) map.set(said, key);
      }
    }
    const key = map.get(text);
    return key === undefined ? text : tr(key);
  };
}

module.exports = { LANGS, LANG_NAMES, tr, N, plural, lang, locale, comma, setLang, resolveLang, systemLang, panelScript, relabeler };
