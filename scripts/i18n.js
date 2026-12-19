"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const LANGS = ["en", "de"];
const SKIP = new Set(["icons.js", "i18n.js"]);

function listJs(dir, deep) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) return deep ? listJs(rel, true) : [];
    return e.name.endsWith(".js") && !SKIP.has(e.name) ? [rel] : [];
  });
}

function readTemplate(src, start) {
  let i = start;
  let text = "";
  let hole = 0;
  while (src[i] !== "`") {
    if (src[i] === "\\") {
      text += src.slice(i, i + 2);
      i += 2;
    } else if (src[i] === "$" && src[i + 1] === "{") {
      text += `{${hole++}}`;
      i = skipCode(src, i + 2);
    } else text += src[i++];
  }
  return { text, end: i + 1 };
}

function skipCode(src, start) {
  let depth = 1;
  let i = start;
  while (depth) {
    const c = src[i];
    if (c === "`") i = readTemplate(src, i + 1).end;
    else if (c === '"' || c === "'") {
      i++;
      while (src[i] !== c) i += src[i] === "\\" ? 2 : 1;
      i++;
    } else {
      if (c === "{") depth++;
      if (c === "}") depth--;
      i++;
    }
  }
  return i;
}

const FREE = "(?<![\\w$]|[^.]\\.)";
const STR = '"((?:[^"\\\\]|\\\\.)*)"';
const CALL = new RegExp(`${FREE}(?:tr|N|trx)\\(\\s*(?:${STR}|${STR.replace(/"/g, "'")})`, "g");
const FORMS = new RegExp(`${FREE}(?:plural\\((?:[^"\`]|"[^"]*"\\])*?,\\s*|forms\\()${STR},\\s*${STR},\\s*${STR}\\)`, "g");
const unescape = (raw) => JSON.parse(`"${raw.replace(/\\(['`$])/g, "$1").replace(/(?<!\\)"/g, '\\"').replace(/\n/g, "\\n")}"`);

function keysIn(src) {
  const keys = new Set();
  for (const m of src.matchAll(CALL)) keys.add(unescape(m[1] ?? m[2]));
  for (const m of src.matchAll(FORMS)) keys.add(m.slice(1, 4).map(unescape).join("|"));
  for (const m of src.matchAll(/(?<![\w.$])tr`/g)) keys.add(unescape(readTemplate(src, m.index + m[0].length).text));
  return keys;
}

function collect(files) {
  const out = new Set();
  for (const f of files) for (const k of keysIn(fs.readFileSync(path.join(ROOT, f), "utf8"))) out.add(k);
  return out;
}

function expected() {
  const { SEED_TEXTS } = require("../lib/seed");
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "public", "manifest.webmanifest"), "utf8"));
  const server = collect(["server.js", "actions.js", ...listJs("bin"), ...listJs("lib", true)]);
  for (const t of [...SEED_TEXTS, manifest.description, ...manifest.shortcuts.flatMap((s) => [s.name, s.short_name])]) server.add(t);
  return { "lib/lang": server, "public/lang": collect(listJs("public/js", true)) };
}

const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join(" ");

const NATIVE = [
  { dir: "launcher", file: "Lang.cs", call: "Lang" },
  { dir: "admin", file: "Say.cs", call: "Say" },
];
const ROW = new RegExp(`\\{ ${STR}, new\\[\\] \\{ ${STR}, ${STR} \\} \\}`, "g");

function checkNative({ dir, file, call }) {
  const problems = [];
  const read = (f) => fs.readFileSync(path.join(ROOT, dir, f), "utf8");
  const used = new Set();
  for (const f of fs.readdirSync(path.join(ROOT, dir))) {
    if (!f.endsWith(".cs") || f === file) continue;
    for (const m of read(f).matchAll(new RegExp(`\\b${call}\\.T\\(${STR}`, "g"))) used.add(m[1]);
  }
  const name = `${dir}/${file}`;
  const known = new Set();
  for (const [, key, ...said] of read(file).matchAll(ROW)) {
    known.add(key);
    if (!used.has(key)) problems.push(`${name}: not used "${key}"`);
    for (const v of said) {
      if (!v) problems.push(`${name}: missing "${key}"`);
      if (holes(key) !== holes(v)) problems.push(`${name}: different placeholders "${key}" -> "${v}"`);
      if (/[–—]| - /.test(v)) problems.push(`${name}: dash "${v}"`);
    }
  }
  for (const key of used) if (!known.has(key)) problems.push(`${name}: missing "${key}"`);
  return problems;
}

function check() {
  const problems = NATIVE.flatMap(checkNative);
  for (const [dir, keys] of Object.entries(expected())) {
    for (const code of LANGS) {
      const file = `${dir}/${code}.json`;
      const dict = JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
      for (const k of keys) if (!dict[k]) problems.push(`${file}: missing ${JSON.stringify(k)}`);
      for (const [k, v] of Object.entries(dict)) {
        if (!keys.has(k)) problems.push(`${file}: not used ${JSON.stringify(k)}`);
        if (holes(k) !== holes(v)) problems.push(`${file}: different placeholders ${JSON.stringify(k)} -> ${JSON.stringify(v)}`);
        if (/[–—]| - /.test(v)) problems.push(`${file}: dash ${JSON.stringify(v)}`);
      }
    }
  }
  return problems;
}

module.exports = { check, expected, keysIn };

if (require.main === module) {
  const problems = check();
  for (const p of problems) console.log(p);
  console.log(problems.length ? `Problems: ${problems.length}` : "All texts are translated.");
  process.exitCode = problems.length ? 1 : 0;
}
