"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { tr } = require("./i18n");
const { shownName } = require("./devices");

const b64u = (b) => Buffer.from(b).toString("base64url");
const unb64u = (s) => Buffer.from(String(s || ""), "base64url");

const PUSH_HOSTS = ["push.apple.com", "fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com"];
const MAX_SUBS = 10;
const MAX_PAYLOAD = 3000;
const CONTACT = "mailto:deckly-push@example.com";

function allowedEndpoint(url) {
  try {
    const u = new URL(String(url));
    if (u.protocol !== "https:" || u.port || u.username || u.password) return false;
    return PUSH_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

function encrypt(payload, keys, { salt = crypto.randomBytes(16), asPrivate = null, rs = 4096 } = {}) {
  const uaPublic = unb64u(keys.p256dh);
  const authSecret = unb64u(keys.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4 || authSecret.length < 16) throw new Error(tr("Nieprawidłowe klucze urządzenia"));
  const ecdh = crypto.createECDH("prime256v1");
  if (asPrivate) ecdh.setPrivateKey(asPrivate);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const head = Buffer.alloc(21);
  salt.copy(head, 0);
  head.writeUInt32BE(rs, 16);
  head[20] = asPublic.length;
  return Buffer.concat([head, asPublic, body]);
}

function newVapid() {
  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = privateKey.export({ format: "jwk" });
  return { publicKey: b64u(Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)])), jwk };
}

function vapidAuth(endpoint, vapid, now = Date.now()) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = b64u(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: CONTACT }));
  const data = `${head}.${claims}`;
  const key = crypto.createPrivateKey({ key: vapid.jwk, format: "jwk" });
  const sig = crypto.sign("sha256", Buffer.from(data), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${data}.${b64u(sig)}, k=${vapid.publicKey}`;
}

const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

function deviceOf(ua) {
  const s = String(ua || "");
  if (/iPhone/.test(s)) return { kind: "iphone", name: "iPhone" };
  if (s.includes("iPad") || (s.includes("Macintosh") && s.includes("Mobile"))) return { kind: "ipad", name: "iPad" };
  if (/Android/.test(s)) return { kind: "android", name: tr("Telefon z Androidem") };
  return { kind: "other", name: tr("Przeglądarka") };
}

const DEFAULT_PREFS = { wait: true, done: true, limit: true, auto: true, away: true, summary: -1 };
const KIND_PREF = { "claude-wait": "wait", "claude-done": "done", "claude-limit": "limit", "codex-wait": "wait", "codex-done": "done", "codex-limit": "limit", automation: "auto", task: "auto", "github-ok": "auto", "github-fail": "auto", "github-review": "auto", focus: "auto", "site-down": "auto", "site-up": "auto", "site-cert": "auto", meeting: "auto" };
const OPENS = { "site-down": "sites", "site-up": "sites", "site-cert": "sites", meeting: "calendar" };

function cleanPrefs(p, base = DEFAULT_PREFS) {
  const out = { ...base };
  if (!p || typeof p !== "object") return out;
  for (const k of ["wait", "done", "limit", "auto", "away"]) if (p[k] !== undefined) out[k] = p[k] === true;
  if (p.summary !== undefined) {
    const h = Number(p.summary);
    out.summary = Number.isInteger(h) && h >= 0 && h <= 23 ? h : -1;
  }
  return out;
}

class PushService {
  constructor({ dir, fetchImpl = globalThis.fetch, log = () => {} }) {
    this.file = path.join(dir, "push.json");
    this.fetch = fetchImpl;
    this.log = log;
    this.data = this.load();
  }

  load() {
    let d = null;
    try {
      d = JSON.parse(fs.readFileSync(this.file, "utf8"));
    } catch {
      d = null;
    }
    const ok = d && typeof d === "object";
    const vapid = ok && d.vapid?.publicKey && d.vapid?.jwk?.d ? d.vapid : null;
    return {
      v: 1,
      https: Boolean(ok && d.https === true),
      vapid,
      subs: ok && Array.isArray(d.subs) ? d.subs.filter((s) => s && allowedEndpoint(s.endpoint) && s.keys?.p256dh && s.keys?.auth).slice(0, MAX_SUBS) : [],
      limits: ok && Array.isArray(d.limits) ? d.limits.slice(-80).map(String) : [],
      summaryDay: ok && d.summaryDay && typeof d.summaryDay === "object" ? d.summaryDay : {},
    };
  }

  save() {
    const ids = new Set(this.data.subs.map((s) => s.id));
    for (const id of Object.keys(this.data.summaryDay)) if (!ids.has(id)) delete this.data.summaryDay[id];
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  get https() {
    return this.data.https;
  }

  setHttps(on) {
    if (this.data.https === Boolean(on)) return;
    this.data.https = Boolean(on);
    this.save();
  }

  publicKey() {
    if (!this.data.vapid) {
      this.data.vapid = newVapid();
      this.save();
    }
    return this.data.vapid.publicKey;
  }

  view(s) {
    return { id: s.id, name: shownName(s.name), kind: s.kind, created: s.created, last: s.last || 0, prefs: { ...s.prefs } };
  }

  list() {
    return this.data.subs.map((s) => this.view(s));
  }

  subscribe(body, { ua } = {}) {
    const sub = body?.subscription;
    const endpoint = String(sub?.endpoint || "");
    if (!allowedEndpoint(endpoint) || endpoint.length > 1024) throw Object.assign(new Error(tr("Nieznana usługa powiadomień")), { status: 400 });
    const p256dh = String(sub?.keys?.p256dh || "");
    const auth = String(sub?.keys?.auth || "");
    if (unb64u(p256dh).length !== 65 || unb64u(auth).length < 16 || unb64u(auth).length > 32) throw Object.assign(new Error(tr("Nieprawidłowe klucze urządzenia")), { status: 400 });
    const id = crypto.createHash("sha256").update(endpoint).digest("hex").slice(0, 12);
    const dev = deviceOf(ua);
    const prevId = /^[0-9a-f]{12}$/.test(String(body?.replaces || "")) && body.replaces !== id ? body.replaces : "";
    const old = this.data.subs.find((s) => s.id === id) || (prevId && this.data.subs.find((s) => s.id === prevId)) || null;
    const rec = {
      id,
      endpoint,
      keys: { p256dh, auth },
      name: clean(body?.name, 40) || old?.name || dev.name,
      kind: dev.kind,
      created: old?.created || Date.now(),
      last: old?.last || 0,
      prefs: cleanPrefs(body?.prefs, old?.prefs || DEFAULT_PREFS),
    };
    this.data.subs = [rec, ...this.data.subs.filter((s) => s.id !== id && s.id !== prevId)].slice(0, MAX_SUBS);
    this.save();
    return this.view(rec);
  }

  setPrefs(id, prefs) {
    const s = this.data.subs.find((x) => x.id === id);
    if (!s) throw Object.assign(new Error(tr("Nie ma takiego urządzenia")), { status: 404 });
    s.prefs = cleanPrefs(prefs, s.prefs);
    if (prefs?.name !== undefined) s.name = clean(prefs.name, 40) || s.name;
    this.save();
    return this.view(s);
  }

  remove(id) {
    const n = this.data.subs.length;
    this.data.subs = this.data.subs.filter((s) => s.id !== id);
    if (this.data.subs.length !== n) this.save();
    return this.data.subs.length !== n;
  }

  async sendTo(s, message) {
    const json = Buffer.from(JSON.stringify(message));
    if (json.length > MAX_PAYLOAD) throw new Error(tr("Za długa wiadomość"));
    let res;
    try {
      res = await this.fetch(s.endpoint, {
        method: "POST",
        headers: {
          Authorization: vapidAuth(s.endpoint, this.data.vapid || (this.publicKey(), this.data.vapid)),
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: String(message.ttl || 86400),
          Urgency: message.urgent ? "high" : "normal",
        },
        body: encrypt(json, s.keys),
        signal: AbortSignal.timeout(10000),
      });
    } catch (err) {
      this.log(tr`Powiadomienie na ${s.name}: brak połączenia (${err.name === "TimeoutError" ? tr("czas minął") : err.message})`);
      return { ok: false, status: 0 };
    }
    const status = res.status;
    if (status >= 200 && status < 300) {
      s.last = Date.now();
      return { ok: true, status };
    }
    const why = clean(await res.text().catch(() => ""), 160);
    if (status === 404 || status === 410) {
      this.log(tr`Powiadomienia: ${s.name} nie jest już zapisany (${status}${why ? `, ${why}` : ""}), usuwam z listy`);
      this.remove(s.id);
    } else this.log(tr`Powiadomienie na ${s.name}: odmowa ${status}${why ? ` (${why})` : ""}`);
    return { ok: false, status, gone: status === 404 || status === 410 };
  }

  async broadcast(message, pick = () => true) {
    const targets = this.data.subs.filter((s) => pick(s.prefs, s));
    if (!targets.length) return 0;
    const results = await Promise.all(targets.map((s) => this.sendTo(s, message)));
    this.save();
    return results.filter((r) => r.ok).length;
  }

  async notify(n, { away = async () => true, badge = 0 } = {}) {
    const pref = KIND_PREF[n.kind];
    if (!pref || !this.data.subs.length) return 0;
    const agent = /^(claude|codex)-/.exec(n.kind)?.[1] || "";
    const session = Boolean(agent) && !n.kind.endsWith("-limit");
    const wanted = this.data.subs.filter((s) => s.prefs[pref]);
    if (!wanted.length) return 0;
    const someAway = session && wanted.some((s) => s.prefs.away);
    const isAway = someAway ? await away().catch(() => true) : true;
    const message = {
      title: clean(n.title, 80),
      body: clean(n.text, 180),
      tag: `deckly-${n.kind}${n.tag ? `-${n.tag}` : ""}`,
      url: agent || OPENS[n.kind] ? `/?open=${agent || OPENS[n.kind]}` : "/",
      badge: Math.max(0, Math.min(99, Number(badge) || 0)),
      urgent: n.kind.endsWith("-wait"),
    };
    return this.broadcast(message, (p) => p[pref] && (!session || !p.away || isAway));
  }

  limitOnce(key) {
    if (this.data.limits.includes(key)) return false;
    this.data.limits = [...this.data.limits, key].slice(-80);
    this.save();
    return true;
  }

  async summaryTick(now, make) {
    const d = new Date(now);
    const day = d.toDateString();
    const due = this.data.subs.filter((s) => s.prefs.summary === d.getHours() && this.data.summaryDay[s.id] !== day);
    if (!due.length) return 0;
    const msg = make();
    for (const s of due) this.data.summaryDay[s.id] = day;
    this.save();
    if (!msg) return 0;
    const ids = new Set(due.map((s) => s.id));
    return this.broadcast({ url: "/?open=claude", ...msg, tag: "deckly-summary" }, (p, s) => ids.has(s.id));
  }
}

module.exports = { PushService, encrypt, vapidAuth, newVapid, allowedEndpoint };
