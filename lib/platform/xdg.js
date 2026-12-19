"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { splitCommand, readText, listDir, isFile, isDir, imageType } = require("./exec");
const { lang } = require("../i18n");

const ID_RE = /^[\w.+ -]{1,200}$/;
const WRAPPERS = new Set(["env", "sh", "bash", "python", "python3", "java", "flatpak", "snap", "gapplication", "gtk-launch", "electron", "node", "perl", "wine", "steam-runtime"]);
const ICON_EXT = [".png", ".svg"];
const join = path.posix.join;

function parseIni(text) {
  const groups = {};
  let cur = null;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const head = /^\[(.+)\]$/.exec(line);
    if (head) {
      cur = groups[head[1]] ||= {};
      continue;
    }
    const eq = line.indexOf("=");
    if (cur && eq > 0) {
      const key = line.slice(0, eq).trim();
      if (!(key in cur)) cur[key] = line.slice(eq + 1).trim();
    }
  }
  return groups;
}

const unescapeValue = (v) => String(v ?? "").replace(/\\([snrt\\;])/g, (_, c) => ({ s: " ", n: "\n", r: "\r", t: "\t" })[c] ?? c);
const listOf = (v) => String(v || "").split(";").map((x) => x.trim()).filter(Boolean);

function localized(group, key, code) {
  return unescapeValue(group[`${key}[${code}]`] ?? group[key] ?? "");
}

function parseEntry(text, code = lang()) {
  const g = parseIni(text)["Desktop Entry"];
  if (!g || (g.Type && g.Type !== "Application")) return null;
  return {
    name: localized(g, "Name", code).trim(),
    exec: unescapeValue(g.Exec),
    icon: unescapeValue(g.Icon).trim(),
    dir: unescapeValue(g.Path),
    wmClass: unescapeValue(g.StartupWMClass).trim(),
    tryExec: unescapeValue(g.TryExec).trim(),
    terminal: g.Terminal === "true",
    hidden: g.Hidden === "true" || g.NoDisplay === "true",
    only: listOf(g.OnlyShowIn),
    not: listOf(g.NotShowIn),
  };
}

function execArgs(entry, file = "") {
  const out = [];
  for (const arg of splitCommand(entry.exec)) {
    if (arg === "%i") {
      if (entry.icon) out.push("--icon", entry.icon);
    } else if (arg === "%c") out.push(entry.name);
    else if (arg === "%k") out.push(file);
    else if (/^%[a-zA-Z]$/.test(arg)) continue;
    else if (arg === "@@" || arg === "@@u") continue;
    else out.push(arg.replace(/%([a-zA-Z%])/g, (_, c) => (c === "%" ? "%" : "")));
  }
  return out;
}

function execNames(entry, id = "") {
  const names = new Set();
  const args = splitCommand(entry.exec);
  let i = 0;
  while (i < args.length && (WRAPPERS.has(path.posix.basename(args[i])) || /^[A-Za-z_]\w*=/.test(args[i]) || (i && args[i].startsWith("-")))) i++;
  const wrapped = /^(flatpak|snap|gapplication)$/.test(path.posix.basename(args[0] || ""));
  const main = wrapped ? "" : path.posix.basename(args[i] || "");
  if (main) names.add(main.replace(/\.(sh|py|AppImage|bin)$/i, ""));
  const command = args.find((a) => a.startsWith("--command="));
  if (command) names.add(path.posix.basename(command.slice(10)));
  if (entry.wmClass) names.add(entry.wmClass);
  const tail = id.split(".").pop();
  if (id && (wrapped || !main)) names.add(id.includes("_") ? id.split("_").pop() : tail);
  return [...names].map((n) => n.toLowerCase()).filter((n) => n && !WRAPPERS.has(n));
}

function dataDirs(env = process.env) {
  const home = env.HOME || os.homedir();
  const own = env.XDG_DATA_HOME || join(home, ".local/share");
  const shared = String(env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(":").filter((d) => d.startsWith("/"));
  return [...new Set([own, join(own, "flatpak/exports/share"), ...shared, "/usr/local/share", "/usr/share", "/var/lib/flatpak/exports/share", "/var/lib/snapd/desktop"].map((d) => d.replace(/\/+$/, "")))];
}

function entryFiles(dir) {
  const out = [];
  const walk = (d, prefix, depth) => {
    for (const name of listDir(d)) {
      const full = join(d, name);
      if (name.endsWith(".desktop")) out.push({ id: `${prefix}${name.slice(0, -8)}`, file: full });
      else if (depth < 3 && isDir(full)) walk(full, `${prefix}${name}-`, depth + 1);
    }
  };
  walk(dir, "", 0);
  return out;
}

function shownHere(entry, desktops) {
  if (entry.only.length && !entry.only.some((d) => desktops.includes(d))) return false;
  return !entry.not.some((d) => desktops.includes(d));
}

class DesktopApps {
  constructor({ env = process.env, which = () => "", dirs = dataDirs(env), theme = "" } = {}) {
    this.env = env;
    this.which = which;
    this.dirs = dirs;
    this.themeName = theme;
    this.entries = new Map();
    this.code = "";
    this.at = 0;
    this.themes = new Map();
    this.icons = new Map();
  }

  scan() {
    const found = new Map();
    const code = lang();
    for (const dir of this.dirs) {
      for (const { id, file } of entryFiles(join(dir, "applications"))) {
        if (found.has(id) || !ID_RE.test(id)) continue;
        const entry = parseEntry(readText(file), code);
        if (entry?.name) found.set(id, { ...entry, id, file });
      }
    }
    this.entries = found;
    this.code = code;
    this.at = Date.now();
    this.icons.clear();
    return found;
  }

  all() {
    return this.at && this.code === lang() && Date.now() - this.at < 10 * 60000 ? this.entries : this.scan();
  }

  list() {
    const desktops = String(this.env.XDG_CURRENT_DESKTOP || "").split(":").filter(Boolean);
    return [...this.scan().values()]
      .filter((e) => !e.hidden && e.exec && shownHere(e, desktops) && (!e.tryExec || this.which(e.tryExec)))
      .map((e) => ({ id: e.id, name: e.name }));
  }

  get(id) {
    const all = this.all();
    const key = String(id || "");
    if (all.has(key)) return all.get(key);
    const low = key.toLowerCase();
    for (const [k, e] of all) if (k.toLowerCase() === low) return e;
    return null;
  }

  byProcess(name) {
    const low = String(name || "").toLowerCase();
    if (!low) return null;
    let soft = null;
    for (const [id, e] of this.all()) {
      const names = execNames(e, id);
      if (!names.includes(low) && e.wmClass.toLowerCase() !== low && id.toLowerCase() !== low) continue;
      if (!e.hidden) return e;
      soft ||= e;
    }
    return soft;
  }

  names(id) {
    const e = this.get(id);
    if (e) return execNames(e, e.id);
    const tail = String(id || "").split(".").pop().toLowerCase();
    return tail ? [tail] : [];
  }

  currentTheme() {
    if (this.themeName) return this.themeName;
    const conf = this.env.XDG_CONFIG_HOME || join(this.env.HOME || os.homedir(), ".config");
    const kde = parseIni(readText(join(conf, "kdeglobals"))).Icons?.Theme;
    const gtk = parseIni(readText(join(conf, "gtk-3.0/settings.ini"))).Settings?.["gtk-icon-theme-name"];
    const isKde = /KDE/i.test(this.env.XDG_CURRENT_DESKTOP || "");
    return (isKde ? kde || gtk : gtk || kde) || "";
  }

  iconBases() {
    return [join(this.env.HOME || os.homedir(), ".icons"), ...this.dirs.map((d) => join(d, "icons"))];
  }

  theme(name) {
    if (this.themes.has(name)) return this.themes.get(name);
    const roots = this.iconBases().map((b) => join(b, name)).filter(isDir);
    const index = roots.map((r) => readText(join(r, "index.theme"))).find(Boolean) || "";
    const ini = parseIni(index);
    const head = ini["Icon Theme"] || {};
    const dirs = [...new Set([...String(head.Directories || "").split(","), ...String(head.ScaledDirectories || "").split(",")].map((d) => d.trim()).filter(Boolean))].map((d) => {
      const g = ini[d] || {};
      const size = Number(g.Size) || Number(/(\d+)/.exec(d)?.[1]) || 48;
      const scale = Number(g.Scale) || 1;
      const scalable = g.Type === "Scalable" || /scalable/.test(d);
      return { dir: d, size: size * scale, min: (scalable ? Number(g.MinSize) || 8 : size) * scale, max: (scalable ? Number(g.MaxSize) || 512 : size) * scale, context: g.Context || "" };
    });
    const out = { roots, dirs: dirs.filter((d) => !d.context || /Applications|Categories|Places|Devices|MimeTypes/i.test(d.context)), inherits: String(head.Inherits || "").split(",").map((x) => x.trim()).filter(Boolean) };
    this.themes.set(name, out);
    return out;
  }

  themeChain() {
    const order = [];
    const visit = (name) => {
      if (!name || order.includes(name) || order.length > 12) return;
      order.push(name);
      for (const parent of this.theme(name).inherits) visit(parent);
    };
    visit(this.currentTheme());
    for (const name of ["hicolor", "Adwaita", "breeze"]) visit(name);
    return order;
  }

  findIcon(icon, px = 96) {
    const name = String(icon || "");
    if (!name) return "";
    if (name.startsWith("/")) return ICON_EXT.includes(path.posix.extname(name).toLowerCase()) && isFile(name) ? name : "";
    if (!ID_RE.test(name)) return "";
    const base = name.replace(/\.(png|svg|xpm)$/i, "");
    const key = `${base}|${px}`;
    if (this.icons.has(key)) return this.icons.get(key);
    const distance = (d) => (px < d.min ? d.min - px + 1000 : px > d.max ? px - d.max : 0);
    let hit = "";
    for (const name of this.themeChain()) {
      const { roots, dirs } = this.theme(name);
      const sorted = [...dirs].sort((a, b) => distance(a) - distance(b));
      hit = sorted.flatMap((d) => roots.flatMap((r) => ICON_EXT.map((ext) => join(r, d.dir, base + ext)))).find(isFile) || "";
      if (hit) break;
    }
    if (!hit) hit = this.dirs.flatMap((d) => ICON_EXT.map((ext) => join(d, "pixmaps", base + ext))).find(isFile) || "";
    this.icons.set(key, hit);
    return hit;
  }

  icon(ref, px) {
    const id = String(ref || "").replace(/^app:/, "");
    const entry = this.get(id) || this.byProcess(id);
    const file = this.findIcon(entry?.icon || id, px);
    if (!file) return null;
    const buf = fs.readFileSync(file);
    return buf.length < 2e6 && imageType(buf) ? buf : null;
  }
}

module.exports = { DesktopApps, parseEntry, parseIni, execArgs, execNames, dataDirs };
