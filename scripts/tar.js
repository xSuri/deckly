"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const BLOCK = 512;

function splitName(name) {
  if (Buffer.byteLength(name) <= 100) return [name, ""];
  for (let at = name.indexOf("/"); at > -1; at = name.indexOf("/", at + 1)) {
    if (at <= 155 && Buffer.byteLength(name.slice(at + 1)) <= 100) return [name.slice(at + 1), name.slice(0, at)];
  }
  throw new Error(`Za długa nazwa pliku w paczce: ${name}`);
}

function header(name, { size = 0, dir = false, mode }) {
  const [base, prefix] = splitName(name);
  const block = Buffer.alloc(BLOCK);
  const octal = (value, at, length) => block.write(`${value.toString(8).padStart(length - 1, "0")}\0`, at, "ascii");
  block.write(base, 0, "utf8");
  octal(mode, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(size, 124, 12);
  octal(0, 136, 12);
  block.write("        ", 148, "ascii");
  block.write(dir ? "5" : "0", 156, "ascii");
  block.write("ustar\x0000", 257, "latin1");
  block.write(prefix, 345, "utf8");
  octal(block.reduce((sum, byte) => sum + byte, 0), 148, 7);
  block.write(" ", 155, "ascii");
  return block;
}

function walk(root, rel = "") {
  return fs.readdirSync(path.join(root, rel), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry) => {
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      return entry.isDirectory() ? [{ name: `${name}/`, dir: true }, ...walk(root, name)] : [{ name, dir: false }];
    });
}

function tarGz(root, isProgram = () => false) {
  const parts = walk(root).flatMap(({ name, dir }) => {
    if (dir) return [header(name, { dir, mode: 0o755 })];
    const data = fs.readFileSync(path.join(root, name));
    return [header(name, { size: data.length, mode: isProgram(name) ? 0o755 : 0o644 }), data, Buffer.alloc((BLOCK - (data.length % BLOCK)) % BLOCK)];
  });
  return zlib.gzipSync(Buffer.concat([...parts, Buffer.alloc(BLOCK * 2)]), { level: 9 });
}

module.exports = { tarGz };
