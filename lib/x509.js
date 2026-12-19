"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { tr } = require("./i18n");

function derLen(n) {
  if (n < 0x80) return Buffer.from([n]);
  if (n < 0x100) return Buffer.from([0x81, n]);
  if (n < 0x10000) return Buffer.from([0x82, n >> 8, n & 0xff]);
  throw new Error(tr("DER: za długie pole"));
}
const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
const seq = (...items) => tlv(0x30, Buffer.concat(items));
const set = (...items) => tlv(0x31, Buffer.concat(items));
const octet = (b) => tlv(0x04, b);
const bool = (v) => tlv(0x01, Buffer.from([v ? 0xff : 0x00]));
const bits = (b, unused = 0) => tlv(0x03, Buffer.concat([Buffer.from([unused]), b]));
const utf8 = (s) => tlv(0x0c, Buffer.from(String(s), "utf8"));
const explicit = (n, body) => tlv(0xa0 | n, body);

function oid(s) {
  const p = s.split(".").map(Number);
  const out = [40 * p[0] + p[1]];
  for (const n of p.slice(2)) {
    const b = [n & 0x7f];
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) b.unshift(0x80 | (v & 0x7f));
    out.push(...b);
  }
  return tlv(0x06, Buffer.from(out));
}

function int(buf) {
  let b = Buffer.from(buf);
  while (b.length > 1 && b[0] === 0 && !(b[1] & 0x80)) b = b.subarray(1);
  if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]);
  return tlv(0x02, b);
}

function time(d) {
  const p = (x) => String(x).padStart(2, "0");
  const y = d.getUTCFullYear();
  const rest = `${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  return y < 2050 ? tlv(0x17, Buffer.from(String(y).slice(2) + rest)) : tlv(0x18, Buffer.from(String(y) + rest));
}

const OID = {
  cn: "2.5.4.3",
  org: "2.5.4.10",
  ecdsaSha384: "1.2.840.10045.4.3.3",
  basic: "2.5.29.19",
  keyUsage: "2.5.29.15",
  extKeyUsage: "2.5.29.37",
  san: "2.5.29.17",
  nameConstraints: "2.5.29.30",
  ski: "2.5.29.14",
  aki: "2.5.29.35",
  serverAuth: "1.3.6.1.5.5.7.3.1",
};

const ext = (id, value, critical = false) => seq(oid(id), ...(critical ? [bool(true)] : []), octet(value));
const name = (cn) => seq(set(seq(oid(OID.org), utf8("Deckly"))), set(seq(oid(OID.cn), utf8(cn))));

function ipBytes(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip));
  if (!m) return null;
  const b = m.slice(1).map(Number);
  return b.every((x) => x <= 255) ? Buffer.from(b) : null;
}

const PERMITTED_IP = [
  ["10.0.0.0", "255.0.0.0"],
  ["172.16.0.0", "255.240.0.0"],
  ["192.168.0.0", "255.255.0.0"],
  ["127.0.0.0", "255.0.0.0"],
  ["169.254.0.0", "255.255.0.0"],
];
const PERMITTED_DNS = ["local", "lan", "home", "localhost"];

function privateIp(ip) {
  const b = ipBytes(ip);
  if (!b) return false;
  return PERMITTED_IP.some(([net, mask]) => {
    const n = ipBytes(net);
    const m = ipBytes(mask);
    return b.every((x, i) => (x & m[i]) === n[i]);
  });
}

function nameConstraints() {
  const subtree = (gn) => seq(gn);
  const ips = PERMITTED_IP.map(([n, m]) => subtree(tlv(0x87, Buffer.concat([ipBytes(n), ipBytes(m)]))));
  const dns = PERMITTED_DNS.map((d) => subtree(tlv(0x82, Buffer.from(d))));
  return seq(tlv(0xa0, Buffer.concat([...ips, ...dns])));
}

function keyId(publicKey) {
  const jwk = publicKey.export({ format: "jwk" });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  return crypto.createHash("sha1").update(point).digest();
}

function serial() {
  const b = crypto.randomBytes(16);
  b[0] &= 0x7f;
  b[0] |= 0x10;
  return b;
}

function makeCert(o) {
  const now = Date.now();
  const nb = new Date(now - 864e5);
  const na = new Date(now + o.days * 864e5);
  const exts = [];
  if (o.ca) {
    exts.push(ext(OID.basic, seq(bool(true), int([0])), true));
    exts.push(ext(OID.keyUsage, bits(Buffer.from([0x06]), 1), true));
    exts.push(ext(OID.nameConstraints, nameConstraints(), true));
  } else {
    exts.push(ext(OID.basic, seq(), true));
    exts.push(ext(OID.keyUsage, bits(Buffer.from([0x80]), 7), true));
    exts.push(ext(OID.extKeyUsage, seq(oid(OID.serverAuth))));
    const gns = [...(o.san?.dns || []).map((d) => tlv(0x82, Buffer.from(d))), ...(o.san?.ip || []).map((ip) => tlv(0x87, ipBytes(ip)))];
    exts.push(ext(OID.san, seq(...gns)));
  }
  exts.push(ext(OID.ski, octet(keyId(o.publicKey))));
  exts.push(ext(OID.aki, seq(tlv(0x80, keyId(o.issuerPublicKey)))));
  const spki = o.publicKey.export({ type: "spki", format: "der" });
  const alg = seq(oid(OID.ecdsaSha384));
  const tbs = seq(explicit(0, int([2])), int(serial()), alg, name(o.issuer), seq(time(nb), time(na)), name(o.subject), spki, explicit(3, seq(...exts)));
  const sig = crypto.sign("sha384", tbs, o.issuerKey);
  return seq(tbs, alg, bits(sig));
}

const pem = (der, label = "CERTIFICATE") => `-----BEGIN ${label}-----\n${der.toString("base64").replace(/(.{64})/g, "$1\n").replace(/\n?$/, "\n")}-----END ${label}-----\n`;

function createCa(label) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "secp384r1" });
  const subject = tr`Deckly na ${label}`.slice(0, 60);
  const der = makeCert({ subject, issuer: subject, publicKey, issuerKey: privateKey, issuerPublicKey: publicKey, days: 3650, ca: true });
  return { key: privateKey.export({ type: "pkcs8", format: "pem" }), cert: pem(der) };
}

function createServerCert(ca, { dns, ip }) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "secp384r1" });
  const caCert = new crypto.X509Certificate(ca.cert);
  const caKey = crypto.createPrivateKey(ca.key);
  const subject = dns.find((d) => d.endsWith(".local")) || "localhost";
  const der = makeCert({ subject, issuer: caCert.subject.split("\n").find((l) => l.startsWith("CN="))?.slice(3) || "Deckly", publicKey, issuerKey: caKey, issuerPublicKey: caCert.publicKey, days: 397, ca: false, san: { dns, ip } });
  return { key: privateKey.export({ type: "pkcs8", format: "pem" }), cert: pem(der) };
}

function wantedNames(hostname, addresses) {
  const host = String(hostname || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  const dns = ["localhost", ...(host ? [`${host}.local`, `${host}.lan`, `${host}.home`] : [])];
  const ip = [...new Set(["127.0.0.1", ...(addresses || []).filter(privateIp)])];
  return { dns, ip };
}

function namesOf(certPem) {
  const alt = new crypto.X509Certificate(certPem).subjectAltName || "";
  const dns = [];
  const ip = [];
  for (const part of alt.split(", ")) {
    if (part.startsWith("DNS:")) dns.push(part.slice(4));
    else if (part.startsWith("IP Address:")) ip.push(part.slice(11));
  }
  return { dns, ip };
}

function ensureCerts(dir, { hostname, addresses, label }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = (n) => path.join(dir, n);
  const read = (n) => {
    try {
      return fs.readFileSync(file(n), "utf8");
    } catch {
      return null;
    }
  };
  const write = (n, s) => {
    const tmp = `${file(n)}.tmp`;
    fs.writeFileSync(tmp, s, { mode: 0o600 });
    fs.renameSync(tmp, file(n));
  };
  let ca = { key: read("ca-key.pem"), cert: read("ca.pem") };
  let caOk = false;
  try {
    caOk = Boolean(ca.key && ca.cert && new crypto.X509Certificate(ca.cert).ca);
  } catch {
    caOk = false;
  }
  if (!caOk) {
    ca = createCa(label || hostname || tr("komputerze"));
    write("ca-key.pem", ca.key);
    write("ca.pem", ca.cert);
    try {
      fs.unlinkSync(file("cert.pem"));
    } catch {
    }
  }
  const want = wantedNames(hostname, addresses);
  let srv = { key: read("key.pem"), cert: read("cert.pem") };
  let fresh = false;
  let ok = false;
  try {
    const x = new crypto.X509Certificate(srv.cert);
    const have = namesOf(srv.cert);
    ok =
      Boolean(srv.key) &&
      x.verify(new crypto.X509Certificate(ca.cert).publicKey) &&
      Date.parse(x.validTo) - Date.now() > 30 * 864e5 &&
      want.ip.every((a) => have.ip.includes(a)) &&
      want.dns.every((d) => have.dns.includes(d));
  } catch {
    ok = false;
  }
  if (!ok) {
    srv = createServerCert(ca, want);
    write("key.pem", srv.key);
    write("cert.pem", srv.cert);
    fresh = true;
  }
  const caX = new crypto.X509Certificate(ca.cert);
  return { key: srv.key, cert: srv.cert, ca: ca.cert, caDer: caX.raw, fingerprint: caX.fingerprint256, fresh };
}

const xmlEsc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);

function mobileconfig(caDer, { label }) {
  const fp = crypto.createHash("sha256").update(caDer).digest("hex");
  const uuid = (n) => {
    const h = crypto.createHash("sha256").update(`${fp}:${n}`).digest("hex");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`.toUpperCase();
  };
  const name = xmlEsc(tr`Deckly na ${label}`);
  const data = caDer.toString("base64").replace(/(.{64})/g, "$1\n\t\t\t");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>PayloadContent</key>
	<array>
		<dict>
			<key>PayloadCertificateFileName</key>
			<string>Deckly.cer</string>
			<key>PayloadContent</key>
			<data>
			${data}
			</data>
			<key>PayloadDescription</key>
			<string>${xmlEsc(tr("Bezpieczne połączenie z Deckly w domowej sieci"))}</string>
			<key>PayloadDisplayName</key>
			<string>${name}</string>
			<key>PayloadIdentifier</key>
			<string>app.deckly.ca.${fp.slice(0, 12)}.cert</string>
			<key>PayloadType</key>
			<string>com.apple.security.root</string>
			<key>PayloadUUID</key>
			<string>${uuid("cert")}</string>
			<key>PayloadVersion</key>
			<integer>1</integer>
		</dict>
	</array>
	<key>PayloadDescription</key>
	<string>${xmlEsc(tr("Certyfikat Deckly z Twojego komputera. Działa tylko dla adresów w domowej sieci, więc nie daje dostępu do niczego w internecie."))}</string>
	<key>PayloadDisplayName</key>
	<string>${name}</string>
	<key>PayloadIdentifier</key>
	<string>app.deckly.ca.${fp.slice(0, 12)}</string>
	<key>PayloadOrganization</key>
	<string>Deckly</string>
	<key>PayloadRemovalDisallowed</key>
	<false/>
	<key>PayloadType</key>
	<string>Configuration</string>
	<key>PayloadUUID</key>
	<string>${uuid("profile")}</string>
	<key>PayloadVersion</key>
	<integer>1</integer>
</dict>
</plist>
`;
}

module.exports = { ensureCerts, createServerCert, wantedNames, privateIp, mobileconfig };
