"use strict";

const path = require("path");
const http = require("http");
const https = require("https");
const dns = require("dns").promises;
const { tr } = require("./i18n");
const { readPrivate, writePrivate } = require("./private-file");
const { isPrivate, outsideOnly } = require("./outside");

const MIN = 60e3;
const DAY = 24 * 3600e3;
const TICK_MS = 15e3;
const AGAIN_MS = 45e3;
const QUICK_AGAIN_MS = 1500;
const TIMEOUT_MS = 12e3;
const MAX_SITES = 30;
const MAX_HOPS = 5;
const HISTORY = 24;
const PARALLEL = 5;
const EVERY = [0, 5, 15, 60];
const CERT_DAYS = [14, 3];
const GONE = new Set([404, 410]);
const NETWORK = new Set(["dns", "offline", "timeout"]);

const refuse = (text, status = 400) => Object.assign(new Error(text), { status });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function siteUrl(value) {
  const raw = String(value ?? "").trim();
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw refuse(tr("Wpisz adres strony, np. example.com"));
  }
  if (!["http:", "https:"].includes(url.protocol) || !url.hostname || url.href.length > 500) throw refuse(tr("Wpisz adres strony, np. example.com"));
  if (url.username || url.password) throw refuse(tr("Adres nie może zawierać loginu ani hasła"));
  url.hash = "";
  return url.href;
}

function readSites(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (!/^s[a-z0-9]{4,20}$/.test(x?.id || "") || out.some((s) => s.id === x.id) || out.length >= MAX_SITES) continue;
    try {
      out.push({ id: x.id, url: siteUrl(x.url), name: String(x.name || "").trim().slice(0, 60) });
    } catch {
      continue;
    }
  }
  return out;
}

function problemOf(err) {
  const code = String(err?.code || "");
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "dns";
  if (code === "ETIMEDOUT" || code === "TIMEOUT") return "timeout";
  if (/^(CERT_|ERR_TLS|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_|HOSTNAME_MISMATCH)/.test(code)) return "cert";
  if (/^E(CONNREFUSED|CONNRESET|HOSTUNREACH|NETUNREACH|PIPE)$/.test(code)) return "offline";
  return "error";
}

function visit(url, { timeout = TIMEOUT_MS, outside = false } = {}) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https:") ? https : http;
    let cert = 0;
    const req = lib.get(url, { agent: false, ...(outside && outsideOnly(url)), headers: { "user-agent": "Mozilla/5.0 (compatible; Deckly)", accept: "text/html,*/*;q=0.8", "cache-control": "no-cache" } }, (res) => {
      clearTimeout(limit);
      const local = isPrivate(res.socket.remoteAddress);
      res.on("error", () => {});
      res.destroy();
      resolve({ status: res.statusCode, to: res.headers.location || "", cert, local });
    });
    const limit = setTimeout(() => req.destroy(Object.assign(new Error("timeout"), { code: "TIMEOUT" })), timeout);
    req.on("socket", (socket) => socket.once("secureConnect", () => (cert = Date.parse(socket.getPeerCertificate()?.valid_to || "") || 0)));
    req.on("error", (err) => {
      clearTimeout(limit);
      reject(err);
    });
  });
}

async function checkSite(url, { open = visit, now = Date.now } = {}) {
  const from = now();
  let at = url;
  let cert = 0;
  let outside = false;
  try {
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      const res = await open(at, { outside });
      cert ||= res.cert || 0;
      outside ||= !res.local;
      if (res.status >= 300 && res.status < 400 && res.to) {
        const next = new URL(res.to, at);
        if (!["http:", "https:"].includes(next.protocol)) break;
        at = next.href;
        continue;
      }
      const good = res.status < 500 && !GONE.has(res.status);
      return { good, status: res.status, ms: now() - from, cert, problem: good ? "" : "status" };
    }
    return { good: false, status: 0, ms: 0, cert, problem: "loop" };
  } catch (err) {
    return { good: false, status: 0, ms: 0, cert, problem: problemOf(err) };
  }
}

const hasInternet = () =>
  Promise.race([dns.resolve4("example.com").then(() => true, () => false), sleep(4000).then(() => false)]);

class Sites {
  constructor({ dir = "", prefs = () => ({}), broadcast = () => {}, onEvent = () => {}, check = checkSite, online = hasInternet, again = QUICK_AGAIN_MS, now = Date.now, log = () => {} } = {}) {
    Object.assign(this, { prefs, broadcast, onEvent, check, online, again, now, say: log });
    this.file = dir ? path.join(dir, "sites.json") : "";
    this.known = new Map();
    this.busy = new Set();
    this.noNet = false;
    this.timer = null;
    this.sent = "";
  }

  get on() {
    return this.prefs().on === true;
  }

  get list() {
    return readSites(this.prefs().list);
  }

  get every() {
    const n = Number(this.prefs().every);
    return EVERY.includes(n) ? n : 5;
  }

  load() {
    const data = this.file && readPrivate(this.file);
    for (const [id, s] of Object.entries(data?.sites || {})) {
      if (!["ok", "down"].includes(s?.state)) continue;
      const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
      this.known.set(id, {
        url: String(s.url || ""), state: s.state, status: num(s.status), ms: num(s.ms), at: num(s.at), since: num(s.since), cert: num(s.cert), warned: num(s.warned),
        problem: String(s.problem || "").slice(0, 12), history: (Array.isArray(s.history) ? s.history : []).filter(Number.isFinite).slice(-HISTORY), again: 0,
      });
    }
  }

  save() {
    if (!this.file) return;
    try {
      writePrivate(this.file, { v: 1, sites: Object.fromEntries(this.known) });
    } catch (err) {
      this.say(tr`Strony: nie udało się zapisać (${err.message})`);
    }
  }

  start() {
    this.load();
    this.timer = setInterval(() => this.tick().catch(() => {}), TICK_MS);
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
  }

  changed() {
    const list = this.list;
    for (const id of [...this.known.keys()]) {
      const site = list.find((s) => s.id === id);
      if (!site || site.url !== this.known.get(id).url) this.known.delete(id);
    }
    if (!this.on) this.noNet = false;
    this.send();
  }

  due(site) {
    const k = this.known.get(site.id);
    if (!k) return true;
    if (k.again) return this.now() >= k.again;
    return this.now() - k.at >= this.every * MIN;
  }

  async tick() {
    if (!this.on || !this.every) return;
    await this.run(this.list.filter((s) => this.due(s)), { auto: true });
  }

  async checkNow(id = "") {
    if (!this.on) throw refuse(tr("Monitor stron jest wyłączony"), 409);
    const list = this.list.filter((s) => !id || s.id === id);
    if (!list.length) throw refuse(id ? tr("Nie ma takiej strony") : tr("Najpierw dodaj adres strony"), id ? 404 : 409);
    await this.run(list, { auto: false });
  }

  async run(sites, { auto }) {
    const queue = sites.filter((s) => !this.busy.has(s.id));
    if (!queue.length) return;
    for (const s of queue) this.busy.add(s.id);
    this.send();
    const results = [];
    const next = { i: 0 };
    await Promise.all(
      Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
        while (next.i < queue.length) {
          const s = queue[next.i++];
          results.push([s, await this.ask(s, auto)]);
        }
      })
    );
    const net = results.some(([, r]) => r.good || !NETWORK.has(r.problem)) || (await this.online());
    this.noNet = !net;
    const still = this.list;
    for (const [site, r] of results) {
      this.busy.delete(site.id);
      if (net && this.on && still.some((s) => s.id === site.id && s.url === site.url)) this.take(site, r, auto);
    }
    this.save();
    this.send();
  }

  async ask(site, auto) {
    const first = await this.check(site.url);
    if (first.good || auto) return first;
    await sleep(this.again);
    return this.check(site.url);
  }

  take(site, r, auto) {
    const now = this.now();
    const was = this.known.get(site.id);
    const k = was || { url: site.url, state: "", since: now, history: [], warned: 0, cert: 0, again: 0 };
    const unsure = auto && !r.good && k.state !== "down" && !k.again;
    if (unsure) {
      k.again = now + AGAIN_MS;
      if (was) return;
      this.known.set(site.id, Object.assign(k, { at: now, status: r.status, ms: 0, problem: r.problem }));
      return;
    }
    const state = r.good ? "ok" : "down";
    const before = k.state;
    if (before !== state) k.since = now;
    Object.assign(k, { state, status: r.status, ms: r.ms, at: now, problem: r.problem, again: 0, cert: r.cert || k.cert, history: [...k.history, r.good ? r.ms : -1].slice(-HISTORY) });
    this.known.set(site.id, k);
    if (!auto) return;
    if (state === "down" && before !== "down") this.onEvent({ kind: "down", site, status: r.status, problem: r.problem });
    if (state === "ok" && before === "down") this.onEvent({ kind: "up", site });
    this.watchCert(site, k, now);
  }

  watchCert(site, k, now) {
    if (!k.cert) return;
    const days = Math.floor((k.cert - now) / DAY);
    const step = CERT_DAYS.filter((d) => days <= d).pop();
    if (!step) return void (k.warned = 0);
    if (k.warned && k.warned <= step) return;
    k.warned = step;
    this.onEvent({ kind: "cert", site, days: Math.max(0, days) });
  }

  snapshot() {
    const on = this.on;
    const { notify = true } = this.prefs();
    const sites = this.list.map(({ id, url, name }) => {
      const k = this.known.get(id);
      const seen = k && k.url === url && k.state;
      return {
        id, url, name, busy: this.busy.has(id), state: seen || "",
        ...(seen && { status: k.status, ms: k.ms, at: k.at, since: k.since, cert: k.cert, problem: k.problem, history: k.history }),
      };
    });
    return { on, every: this.every, notify: notify !== false, noNet: on && this.noNet, max: MAX_SITES, sites };
  }

  send() {
    const snap = this.snapshot();
    const sign = JSON.stringify(snap);
    if (sign === this.sent) return;
    this.sent = sign;
    this.broadcast({ type: "sites", ...snap });
  }
}

module.exports = { Sites, checkSite, visit, readSites, siteUrl, problemOf, EVERY, MAX_SITES };
