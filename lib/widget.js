"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { tr } = require("./i18n");

const KEY_RE = /^[A-Za-z0-9_-]{43}$/;
const URL_RE = /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i;
const RECENT_MS = 20 * 60e3;
const USED_SAVE_MS = 10 * 60e3;

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest();
const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : 0);

class WidgetKeys {
  constructor({ dir = "", now = () => Date.now() } = {}) {
    this.file = dir ? path.join(dir, "widget.json") : "";
    this.now = now;
    this.seenAt = 0;
    this.data = this.load();
  }

  load() {
    if (!this.file) return null;
    try {
      const d = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (d && /^[0-9a-f]{64}$/.test(d.hash)) return { hash: d.hash, at: num(d.at), usedAt: num(d.usedAt) };
    } catch {
    }
    return null;
  }

  save() {
    if (!this.file) return;
    if (!this.data) {
      try {
        fs.unlinkSync(this.file);
      } catch {
      }
      return;
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  status() {
    return this.data ? { on: true, at: this.data.at, usedAt: Math.max(this.data.usedAt || 0, this.seenAt) } : { on: false, at: 0, usedAt: 0 };
  }

  create() {
    const key = crypto.randomBytes(32).toString("base64url");
    this.data = { hash: sha(key).toString("hex"), at: this.now(), usedAt: 0 };
    this.seenAt = 0;
    this.save();
    return key;
  }

  revoke() {
    this.data = null;
    this.seenAt = 0;
    this.save();
  }

  check(key) {
    if (!this.data || typeof key !== "string" || !KEY_RE.test(key)) return false;
    if (!crypto.timingSafeEqual(sha(key), Buffer.from(this.data.hash, "hex"))) return false;
    const now = this.now();
    this.seenAt = now;
    if (now - (this.data.usedAt || 0) > USED_SAVE_MS) {
      this.data.usedAt = now;
      try {
        this.save();
      } catch {
      }
    }
    return true;
  }

  recent() {
    return Boolean(this.data) && this.seenAt > 0 && this.now() - this.seenAt < RECENT_MS;
  }
}

function widgetData(snap, now = Date.now()) {
  const u = snap?.usage || null;
  const win = (w) => (w && Number.isFinite(Number(w.pct)) ? { pct: Math.max(0, Math.min(100, Math.round(Number(w.pct)))), resets: num(w.resets) > now ? num(w.resets) : 0 } : null);
  const c = snap?.counts || {};
  const n = (v) => Math.max(0, Math.min(99, Math.round(Number(v) || 0)));
  return {
    at: now,
    installed: Boolean(snap?.installed),
    week: win(u?.week),
    five: win(u?.five),
    counts: { waiting: n(c.waiting), busy: n(c.busy), idle: n(c.idle) },
  };
}

async function deckWidget(URLS, KEY, T) {
  const put = (s, n) => s.replace("{0}", n);
  const fm = FileManager.local();
  const cacheFile = fm.joinPath(fm.cacheDirectory(), "deckly-widget.json");
  const family = config.widgetFamily || "accessoryRectangular";
  const param = String(args.widgetParameter || "").trim().toLowerCase();
  const white = (a) => new Color("#ffffff", a);

  let cache = null;
  try {
    if (fm.fileExists(cacheFile)) cache = JSON.parse(fm.readString(cacheFile));
  } catch (e) {
    cache = null;
  }

  let data = null;
  let base = cache && cache.url && URLS.indexOf(cache.url) >= 0 ? cache.url : "";
  let live = false;
  let error = "";
  const order = base ? [base].concat(URLS.filter((u) => u !== base)) : URLS;
  for (const url of order) {
    try {
      const req = new Request(url + "/api/widget");
      req.headers = { "X-Widget-Key": KEY };
      req.timeoutInterval = 4;
      const j = await req.loadJSON();
      const code = req.response ? req.response.statusCode : 0;
      if (j && j.ok) {
        data = j;
        live = true;
        base = url;
        fm.writeString(cacheFile, JSON.stringify({ url, data: j }));
        break;
      }
      if (code === 401) {
        error = T.oldKey;
        break;
      }
    } catch (e) {
    }
  }
  if (!data && !error && cache && cache.data) data = cache.data;
  if (!base) base = URLS[0] || "";

  const rel = (ts) => {
    if (!ts) return "";
    const m = Math.round((ts - Date.now()) / 60000);
    if (m <= 0) return T.soon;
    if (m < 60) return put(T.inMin, m);
    const h = Math.round(m / 60);
    if (h < 24) return put(T.inHours, h);
    const d = Math.round(h / 24);
    return d === 1 ? T.inDay : put(T.inDays, d);
  };
  const clock = (ts) => {
    const d = new Date(ts);
    return d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
  };
  const tone = (p) => new Color(p >= 90 ? "#ef4444" : p >= 75 ? "#f59e0b" : "#d97757");

  const W = data && data.week ? { long: T.week[0], mid: T.week[1], short: T.week[2], w: data.week } : null;
  const F = data && data.five ? { long: T.five[0], mid: T.five[1], short: T.five[2], w: data.five } : null;
  let main = null;
  if (/^5|godz/.test(param)) main = F || W;
  else if (/^ty|^we|^wo/.test(param)) main = W || F;
  else main = W && F ? (F.w.pct > W.w.pct ? F : W) : W || F;
  const other = main === W ? F : W;

  const c = (data && data.counts) || { waiting: 0, busy: 0, idle: 0 };
  const sess = [c.waiting ? put(T.waiting, c.waiting) : "", c.busy ? put(T.busy, c.busy) : "", !c.waiting && !c.busy && c.idle ? put(T.idle, c.idle) : ""].filter(Boolean).join(" · ") || T.none;
  const stale = data && !live ? put(T.stale, clock(data.at)) : "";

  function bar(pct, width, height, color, track) {
    const ctx = new DrawContext();
    ctx.size = new Size(width, height);
    ctx.opaque = false;
    ctx.respectScreenScale = true;
    const r = height / 2;
    const t = new Path();
    t.addRoundedRect(new Rect(0, 0, width, height), r, r);
    ctx.addPath(t);
    ctx.setFillColor(track);
    ctx.fillPath();
    if (pct > 0) {
      const f = new Path();
      f.addRoundedRect(new Rect(0, 0, Math.max(height, (width * Math.min(100, pct)) / 100), height), r, r);
      ctx.addPath(f);
      ctx.setFillColor(color);
      ctx.fillPath();
    }
    return ctx.getImage();
  }

  function ring(pct, label, size) {
    const ctx = new DrawContext();
    ctx.size = new Size(size, size);
    ctx.opaque = false;
    ctx.respectScreenScale = true;
    const mid = size / 2;
    const lw = size * 0.085;
    const r = mid - lw;
    const at = (f) => {
      const a = -Math.PI / 2 + 2 * Math.PI * f;
      return new Point(mid + r * Math.cos(a), mid + r * Math.sin(a));
    };
    const arc = (to) => {
      const p = new Path();
      const steps = Math.max(2, Math.ceil(to * 90));
      const pts = [];
      for (let i = 0; i <= steps; i++) pts.push(at((to * i) / steps));
      p.addLines(pts);
      return p;
    };
    ctx.setLineWidth(lw);
    ctx.setStrokeColor(white(0.25));
    ctx.addPath(arc(1));
    ctx.strokePath();
    const f = Math.min(1, pct / 100);
    if (f > 0) {
      ctx.setStrokeColor(white(1));
      ctx.addPath(arc(f));
      ctx.strokePath();
      ctx.setFillColor(white(1));
      for (const p of [at(0), at(f)]) ctx.fillEllipse(new Rect(p.x - lw / 2, p.y - lw / 2, lw, lw));
    }
    ctx.setTextColor(white(1));
    ctx.setTextAlignedCenter();
    ctx.setFont(Font.boldRoundedSystemFont(size * 0.3));
    ctx.drawTextInRect(String(pct), new Rect(0, size * 0.24, size, size * 0.36));
    ctx.setFont(Font.semiboldSystemFont(size * 0.13));
    ctx.drawTextInRect(label, new Rect(0, size * 0.58, size, size * 0.18));
    return ctx.getImage();
  }

  const text = (parent, s, font, opacity) => {
    const t = parent.addText(s);
    t.font = font;
    if (opacity !== undefined) t.textOpacity = opacity;
    t.lineLimit = 1;
    t.minimumScaleFactor = 0.75;
    return t;
  };

  const w = new ListWidget();
  w.url = base + "/?open=claude";
  w.refreshAfterDate = new Date(Date.now() + 10 * 60 * 1000);

  if (!main) {
    const msg = error || (data ? T.noLimits : T.noLink);
    if (family === "accessoryInline") text(w, "Deckly: " + (error ? T.newKey : data ? T.shortLimits : T.shortLink), Font.body());
    else if (family === "accessoryCircular") {
      w.addAccessoryWidgetBackground = true;
      text(w, "Deckly", Font.semiboldSystemFont(11));
      text(w, error ? T.key : T.empty, Font.systemFont(10), 0.7);
    } else {
      if (!family.startsWith("accessory")) {
        w.backgroundColor = new Color("#17181d");
        w.setPadding(14, 14, 14, 14);
      }
      text(w, "Deckly", Font.boldSystemFont(14));
      w.addSpacer(2);
      const t = w.addText(msg);
      t.font = Font.systemFont(12);
      t.textOpacity = 0.75;
      t.lineLimit = 3;
    }
  } else if (family === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true;
    w.setPadding(0, 0, 0, 0);
    const im = w.addImage(ring(main.w.pct, main.short, 120));
    im.centerAlignImage();
  } else if (family === "accessoryInline") {
    text(w, "Claude " + main.w.pct + "%" + (c.waiting ? " · " + put(T.waiting, c.waiting) : c.busy ? " · " + put(T.busy, c.busy) : ""), Font.body());
  } else if (family === "accessoryRectangular") {
    const top = w.addStack();
    top.centerAlignContent();
    text(top, main.long + " " + main.w.pct + "%", Font.boldSystemFont(15));
    top.addSpacer();
    text(top, rel(main.w.resets), Font.mediumSystemFont(12), 0.7);
    w.addSpacer(5);
    const b = w.addImage(bar(main.w.pct, 150, 6, white(1), white(0.25)));
    b.imageSize = new Size(150, 6);
    w.addSpacer(5);
    const parts = [stale, other ? other.mid + " " + other.w.pct + "%" : "", sess].filter(Boolean);
    text(w, parts.join(" · "), Font.mediumSystemFont(12), 0.85);
  } else {
    w.backgroundColor = new Color("#17181d");
    w.setPadding(14, 14, 14, 14);
    const head = w.addStack();
    head.centerAlignContent();
    const h1 = text(head, "Claude", Font.boldSystemFont(14));
    h1.textColor = new Color("#d97757");
    head.addSpacer();
    if (c.waiting) {
      const h2 = text(head, put(T.waiting, c.waiting), Font.semiboldSystemFont(12));
      h2.textColor = new Color("#ef4444");
    }
    w.addSpacer();
    const width = family === "small" ? 130 : 290;
    for (const x of [W, F].filter(Boolean)) {
      const row = w.addStack();
      row.centerAlignContent();
      const l = text(row, x.long, Font.mediumSystemFont(12), 0.75);
      l.textColor = Color.white();
      row.addSpacer();
      const v = text(row, x.w.pct + "%", Font.boldSystemFont(15));
      v.textColor = Color.white();
      w.addSpacer(4);
      const b = w.addImage(bar(x.w.pct, width, 6, tone(x.w.pct), white(0.14)));
      b.imageSize = new Size(width, 6);
      w.addSpacer(3);
      const r = text(w, x.w.resets ? put(T.renew, rel(x.w.resets)) : "", Font.systemFont(10), 0.55);
      r.textColor = Color.white();
      w.addSpacer(8);
    }
    const foot = text(w, [stale, sess].filter(Boolean).join(" · "), Font.mediumSystemFont(11), 0.7);
    foot.textColor = Color.white();
  }

  if (config.runsInWidget) Script.setWidget(w);
  else if (family === "accessoryRectangular" && w.presentAccessoryRectangular) await w.presentAccessoryRectangular();
  else await w.presentSmall();
  Script.complete();
}

const widgetTexts = () => ({
  oldKey: tr("Klucz jest nieaktualny. Utwórz nowy skrypt w Deckly."),
  soon: tr("zaraz"),
  inMin: tr("za {0} min"),
  inHours: tr("za {0} godz."),
  inDay: tr("za 1 dzień"),
  inDays: tr("za {0} dni"),
  week: [tr("Tydzień"), tr("Tydz."), tr("TYDZ")],
  five: [tr("5 godzin"), tr("5 godz."), tr("5H")],
  waiting: tr("{0} czeka"),
  busy: tr("{0} w toku"),
  idle: tr("{0} gotowe"),
  none: tr("bez sesji"),
  stale: tr("stan z {0}"),
  noLimits: tr("Deckly nie zna jeszcze limitów Claude."),
  noLink: tr("Brak połączenia z Deckly. Widżet działa w domowej sieci."),
  newKey: tr("nowy klucz"),
  shortLimits: tr("brak limitów"),
  shortLink: tr("brak połączenia"),
  key: tr("klucz"),
  empty: tr("brak"),
  renew: tr("odnowienie {0}"),
});

function widgetScript({ urls = [], key }) {
  if (!KEY_RE.test(String(key))) throw new Error(tr("Nieprawidłowy klucz widżetu"));
  const list = [...new Set(urls.filter((u) => URL_RE.test(String(u))))].slice(0, 4);
  if (!list.length) throw new Error(tr("Deckly nie zna swojego adresu w sieci domowej"));
  return [
    `// ${tr("Deckly: limity Claude i sesje na ekranie blokady iPhone'a.")}`,
    `// ${tr("Działa w domowej sieci, poza domem widżet pokazuje ostatni stan.")}`,
    `// ${tr("Parametr widżetu: puste = limit bliższy końca, 5h = okno 5 godzin, tydzień = limit tygodnia.")}`,
    `// ${tr("Klucz pozwala tylko odczytać te liczby. Nowy skrypt w Deckly unieważnia ten klucz.")}`,
    `const URLS = ${JSON.stringify(list)};`,
    `const KEY = ${JSON.stringify(key)};`,
    `const TEXTS = ${JSON.stringify(widgetTexts())};`,
    "",
    deckWidget.toString(),
    "",
    "await deckWidget(URLS, KEY, TEXTS);",
    "",
  ].join("\n");
}

module.exports = { WidgetKeys, widgetData, widgetScript, KEY_RE };
