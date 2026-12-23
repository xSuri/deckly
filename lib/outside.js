"use strict";

const net = require("net");
const dns = require("dns");
const https = require("https");

const MAX_HOPS = 5;
const PRIVATE = new net.BlockList();
for (const [from, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16]]) PRIVATE.addSubnet(from, bits, "ipv4");
for (const [from, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10]]) PRIVATE.addSubnet(from, bits, "ipv6");

function isPrivate(address) {
  const ip = String(address || "").replace(/^\[|\]$/g, "").split("%")[0];
  const kind = net.isIP(ip);
  return Boolean(kind) && PRIVATE.check(ip, kind === 6 ? "ipv6" : "ipv4");
}

const refused = () => Object.assign(new Error("private address"), { code: "EPRIVATE" });

function outsideLookup(host, options, done) {
  dns.lookup(host, { ...options, all: true }, (err, list) => {
    if (err) return done(err);
    if (!list.length || list.some((x) => isPrivate(x.address))) return done(refused());
    if (options.all) return done(null, list);
    done(null, list[0].address, list[0].family);
  });
}

function outsideOnly(url) {
  if (isPrivate(new URL(url).hostname)) throw refused();
  return { lookup: outsideLookup };
}

function openSecure(url, { headers, signal, outside }) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { agent: false, headers, signal, ...(outside && outsideOnly(url)) }, (res) => resolve({ res, local: isPrivate(res.socket.remoteAddress) }));
    req.on("error", reject);
  });
}

async function fetchSecure(url, { headers = {}, signal } = {}, open = openSecure) {
  let at = url;
  let outside = false;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const { res, local } = await open(at, { headers, signal, outside });
    const { statusCode: status } = res;
    const to = res.headers.location;
    if (status >= 300 && status < 400 && status !== 304 && to) {
      res.on("error", () => {});
      res.destroy();
      const next = new URL(to, at);
      if (next.protocol !== "https:") throw refused();
      outside ||= !local;
      at = next.href;
      continue;
    }
    const ok = status >= 200 && status < 300;
    if (!ok) {
      res.on("error", () => {});
      res.destroy();
    }
    return { status, ok, headers: { get: (name) => res.headers[name] ?? null }, body: res };
  }
  throw Object.assign(new Error("too many redirects"), { code: "ELOOP" });
}

async function readText(res, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body || []) {
    size += chunk.length;
    if (size > max) throw Object.assign(new Error("too big"), { code: "ETOOBIG" });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

module.exports = { readText, isPrivate, outsideOnly, fetchSecure, openSecure };
