"use strict";

const crypto = require("crypto");

const VERSION_RE = /^\d{1,6}(\.\d{1,6}){1,3}$/;

function verifyRelease(bytes, signatureB64, jwk) {
  try {
    const key = crypto.createPublicKey({ key: { kty: "RSA", n: jwk.n, e: jwk.e }, format: "jwk" });
    return crypto.verify("sha384", bytes, { key, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(signatureB64, "base64"));
  } catch {
    return false;
  }
}

function compareVersions(a, b) {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

module.exports = { VERSION_RE, verifyRelease, compareVersions };
