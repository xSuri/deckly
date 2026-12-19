"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { psq } = require("./powershell");
const { lang } = require("./i18n");

const LIST_TTL = 10 * 60000;
const SIZES = [32, 48, 64, 96, 128, 256];
const CACHE_DIR =
  process.env.APP_HOST_MODE === "installed" && path.isAbsolute(process.env.APP_HOST_DATA || "")
    ? path.join(process.env.APP_HOST_DATA, "cache", "icons")
    : path.join(__dirname, "..", ".cache", "icons");
const MEM_MAX = 300;

const JUNK_NAME = /uninstall|odinstal|deinstal|usuń |remove |readme|read me|release notes|changelog|licen[cs]|documentation|dokumentacja|help|pomoc|manual|podręcznik|website|witryna|home ?page|support|faq|what'?s new|co nowego|eula|knowledge base/i;
const JUNK_ID = /^(https?|ftp|mailto):|\.(txt|chm|pdf|url|html?|rtf|md|hlp|log|ini|xml|nfo|docx?)$/i;

function filterApps(raw) {
  const seen = new Set();
  const out = [];
  for (const a of Array.isArray(raw) ? raw : []) {
    const name = String(a?.n ?? a?.name ?? "").trim();
    const id = String(a?.id ?? "").trim();
    if (!name || !id || id.length > 400 || name.length > 120) continue;
    if (JUNK_NAME.test(name) || JUNK_ID.test(id)) continue;
    if (/[\\/]/.test(id) && !/\.[a-z0-9]{2,4}$/i.test(id) && !/^\{[0-9A-F-]+\}\\.+\.\w+$/i.test(id)) continue;
    if (/[\u0000-\u001f]/.test(id + name)) continue;
    const key = `${name.toLowerCase()}|${id.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id, name });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, lang(), { sensitivity: "base" }));
}

function prettyAppName(id) {
  const s = String(id || "");
  if (!s) return "";
  const bang = s.lastIndexOf("!");
  let name = bang > -1 ? s.slice(bang + 1) : s;
  if (name.toLowerCase() === "app" && bang > -1) name = s.slice(0, bang).split("_")[0].split(".").pop();
  name = name.replace(/\.exe$/i, "").split(/[\\/]/).pop().replace(/[._]/g, " ").trim();
  const known = { msedge: "Microsoft Edge", chrome: "Google Chrome", firefox: "Firefox", vlc: "VLC", spotify: "Spotify", brave: "Brave" };
  return known[name.toLowerCase()] || name.charAt(0).toUpperCase() + name.slice(1);
}

class AppsService {
  constructor({ aux, log = () => {} }) {
    this.aux = aux;
    this.log = log;
    this.list = null;
    this.ids = new Set();
    this.byId = new Map();
    this.at = 0;
    this.inflight = null;
    this.mem = new Map();
    this.extra = new Map();
  }

  async getList({ refresh = false } = {}) {
    if (this.list && !refresh && Date.now() - this.at < LIST_TTL) return this.list;
    if (!this.inflight) {
      this.inflight = this.aux
        .run("AuxApps", 30000)
        .then((out) => {
          const parsed = JSON.parse(out || "[]");
          this.list = filterApps(Array.isArray(parsed) ? parsed : [parsed]);
          this.ids = new Set(this.list.map((a) => a.id));
          this.byId = new Map(this.list.map((a) => [a.id.toLowerCase(), a]));
          this.at = Date.now();
          return this.list;
        })
        .finally(() => (this.inflight = null));
    }
    return this.inflight;
  }

  nameFor(id) {
    if (!id) return "";
    const hit = this.byId.get(String(id).toLowerCase());
    if (hit) return hit.name;
    if (!this.list && !this.inflight) this.getList().catch(() => {});
    return prettyAppName(id);
  }

  allow(id) {
    if (id && String(id).length <= 400) this.extra.set(String(id), true);
  }

  isKnown(id) {
    return this.ids.has(id) || this.extra.has(id);
  }

  async icon(source, size = 96) {
    const px = SIZES.includes(size) ? size : 96;
    let parsing;
    if (source.app) {
      if (!this.list) await this.getList().catch(() => {});
      if (!this.isKnown(source.app)) return null;
      parsing = `shell:AppsFolder\\${source.app}`;
    } else if (source.file) {
      parsing = source.file;
    } else return null;

    const key = crypto.createHash("sha1").update(`${parsing}|${px}`).digest("hex");
    if (this.mem.has(key)) return this.mem.get(key);
    const file = path.join(CACHE_DIR, `${key}.png`);
    try {
      const buf = fs.readFileSync(file);
      this.remember(key, buf);
      return buf;
    } catch {
    }
    let buf;
    try {
      const b64 = await this.aux.run(`AuxIcon '${psq(parsing)}' ${px}`, 15000);
      buf = Buffer.from(String(b64 || "").trim(), "base64");
    } catch {
      return null;
    }
    if (buf.length < 60 || buf.readUInt32BE(0) !== 0x89504e47) return null;
    this.remember(key, buf);
    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(file, buf);
    } catch {
    }
    return buf;
  }

  remember(key, buf) {
    this.mem.set(key, buf);
    if (this.mem.size > MEM_MAX) this.mem.delete(this.mem.keys().next().value);
  }
}

module.exports = { AppsService, filterApps, prettyAppName };
