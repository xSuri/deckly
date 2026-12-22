"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { promisify } = require("util");

const gzip = promisify(zlib.gzip);
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml" };
const MIN_BYTES = 1024;

function staticText(root) {
  const base = path.resolve(root);
  const packed = new Map();

  function locate(urlPath) {
    let name;
    try {
      name = decodeURIComponent(urlPath);
    } catch {
      return null;
    }
    if (name === "/") name = "/index.html";
    const type = TYPES[path.extname(name).toLowerCase()];
    if (!type || /[\0\\]|\/\.|\/\//.test(name)) return null;
    const file = path.join(base, name);
    return file.startsWith(base + path.sep) ? { file, type } : null;
  }

  async function pack(file, tag) {
    const known = packed.get(file);
    if (known?.tag === tag) return known.body;
    const body = await gzip(await fs.promises.readFile(file), { level: 9 });
    packed.set(file, { tag, body });
    return body;
  }

  return async (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const hit = locate(req.path);
    if (!hit) return next();
    res.vary("Accept-Encoding");
    if (req.headers.range || !req.acceptsEncodings("gzip")) return next();
    let body;
    let tag;
    try {
      const stat = await fs.promises.stat(hit.file);
      if (!stat.isFile() || stat.size < MIN_BYTES) return next();
      tag = `W/"${stat.size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}-gz"`;
      body = await pack(hit.file, tag);
    } catch {
      return next();
    }
    res.set({ "Content-Type": `${hit.type}; charset=utf-8`, "Content-Encoding": "gzip", "Cache-Control": "no-cache", ETag: tag });
    res.send(body);
  };
}

module.exports = { staticText };
