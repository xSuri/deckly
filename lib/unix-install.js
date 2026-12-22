"use strict";

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { dataDir } = require("./desktop");
const { stableNode } = require("./login");
const { shQuote } = require("./platform/posix");
const { VERSION_RE, verifyRelease, compareVersions } = require("./release-info");
const { tr } = require("./i18n");

const MAX_INFO = 256 * 1024;
const MAX_PACKAGE = 200 * 1024 * 1024;
const MARK = "APP_HOST_MODE=installed";
const NODE_SITE = "https://nodejs.org/dist";
const NODE_RE = /^v\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const NODE_ARCH = { x64: "x64", arm64: "arm64", arm: "armv7l" };
const FILE_RE = /^[a-z0-9][\w.-]{1,100}\.tar\.gz$/i;

const readText = (file) => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

async function download(url, max, timeout) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout), cache: "no-store" }).catch(() => null);
  if (!res?.ok) throw new Error(tr("Nie udało się pobrać aktualizacji. Sprawdź internet i spróbuj ponownie."));
  if (Number(res.headers.get("content-length") || 0) > max) throw new Error(tr("Plik aktualizacji jest za duży"));
  const parts = [];
  let size = 0;
  for await (const part of res.body) {
    size += part.length;
    if (size > max) throw new Error(tr("Plik aktualizacji jest za duży"));
    parts.push(part);
  }
  return Buffer.concat(parts);
}

const isPlainFile = (file) => fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() === true;

const versionOf = (node) =>
  new Promise((resolve) => execFile(node, ["--version"], { timeout: 15000 }, (err, out) => resolve(err ? "" : String(out).trim())));

const unpackTar = (file, dir, names = []) =>
  new Promise((resolve, reject) => execFile("tar", ["-xzf", file, "-C", dir, "--no-same-owner", ...names], { timeout: 120000 }, (err) => (err ? reject(err) : resolve())));

class UnixInstall {
  constructor({ env = process.env, platform = process.platform, node = stableNode(env), manifest = require("../app.json"), version = require("../package.json").version, unpack = unpackTar } = {}) {
    Object.assign(this, { env, node, manifest, version, unpack });
    this.installed = env.APP_HOST_MODE === "installed" && path.isAbsolute(env.APP_HOST_DATA || "");
    this.data = dataDir(env, platform);
    this.apps = path.join(this.data, "app");
    this.current = path.join(this.apps, "current");
    this.wrapper = path.join(env.HOME || os.homedir(), ".local", "bin", "deckly");
    this.runtime = path.join(this.data, "runtime");
    this.nodeKind = `${platform}-${NODE_ARCH[process.arch] || ""}`;
    this.nodeSite = String(env.DECKLY_NODE_SITE || NODE_SITE).replace(/\/$/, "");
    this.channel = String(env.DECKLY_CHANNEL || manifest.update?.channel || "").replace(/\/$/, "");
  }

  async latest() {
    const bytes = await download(`${this.channel}/release.json`, MAX_INFO, 20000);
    const signature = (await download(`${this.channel}/release.json.sig`, 8192, 20000)).toString("ascii").trim();
    if (!verifyRelease(bytes, signature, this.manifest.update.publicKey)) throw new Error(tr("Podpis aktualizacji się nie zgadza, niczego nie zmieniam"));
    const info = JSON.parse(bytes.toString("utf8"));
    if (info.id !== this.manifest.id || !VERSION_RE.test(info.version)) throw new Error(tr("Podpis aktualizacji się nie zgadza, niczego nie zmieniam"));
    return { version: info.version, newer: compareVersions(info.version, this.version) > 0, unix: info.unix };
  }

  async install({ version, unix }) {
    if (!unix || !FILE_RE.test(unix.file || "") || !/^[0-9a-f]{64}$/.test(unix.sha256 || "")) throw new Error(tr("To wydanie nie ma jeszcze wersji dla tego systemu"));
    const bytes = await download(`${this.channel}/${unix.file}`, MAX_PACKAGE, 300000);
    if (crypto.createHash("sha256").update(bytes).digest("hex") !== unix.sha256) throw new Error(tr("Pobrany plik jest uszkodzony, niczego nie zmieniam"));
    const fresh = path.join(this.apps, `.${version}.new`);
    const archive = `${fresh}.tar.gz`;
    try {
      fs.rmSync(fresh, { recursive: true, force: true });
      fs.mkdirSync(fresh, { recursive: true });
      fs.writeFileSync(archive, bytes);
      await this.unpack(archive, fresh);
      if (JSON.parse(readText(path.join(fresh, "package.json")) || "{}").version !== version) throw new Error(tr("Pobrany plik jest uszkodzony, niczego nie zmieniam"));
      const dir = path.join(this.apps, version);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.renameSync(fresh, dir);
    } finally {
      fs.rmSync(archive, { force: true });
      fs.rmSync(fresh, { recursive: true, force: true });
    }
  }

  async refreshNode(version, onDownload = () => {}) {
    const wanted = JSON.parse(readText(path.join(this.apps, version, "lib", "node-runtime.json")) || "{}");
    const sum = wanted.sums?.[this.nodeKind];
    const node = path.join(this.runtime, "bin", "node");
    if (!NODE_RE.test(wanted.version || "") || !/^[0-9a-f]{64}$/.test(sum || "") || !isPlainFile(node)) return null;
    const present = await versionOf(node);
    if (NODE_RE.test(present) && compareVersions(present.slice(1), wanted.version.slice(1)) >= 0) return null;
    onDownload(wanted.version);
    const name = `node-${wanted.version}-${this.nodeKind}`;
    const fresh = path.join(this.runtime, ".new");
    const old = `${node}.old`;
    try {
      fs.rmSync(fresh, { recursive: true, force: true });
      fs.mkdirSync(fresh, { recursive: true });
      const bytes = await download(`${this.nodeSite}/${wanted.version}/${name}.tar.gz`, MAX_PACKAGE, 300000);
      if (crypto.createHash("sha256").update(bytes).digest("hex") !== sum) throw new Error(tr("Pobrany plik jest uszkodzony, niczego nie zmieniam"));
      const archive = path.join(fresh, "node.tar.gz");
      fs.writeFileSync(archive, bytes);
      await this.unpack(archive, fresh, [`${name}/bin/node`, `${name}/LICENSE`]);
      const next = path.join(fresh, name, "bin", "node");
      if ((await versionOf(next)) !== wanted.version) throw new Error(tr("Pobrany plik jest uszkodzony, niczego nie zmieniam"));
      fs.rmSync(old, { force: true });
      fs.copyFileSync(node, old);
      fs.renameSync(next, node);
      fs.renameSync(path.join(fresh, name, "LICENSE"), path.join(this.runtime, "LICENSE"));
    } finally {
      fs.rmSync(fresh, { recursive: true, force: true });
    }
    return { version: wanted.version, undo: () => fs.renameSync(old, node), done: () => fs.rmSync(old, { force: true }) };
  }

  use(version) {
    const link = `${this.current}.new`;
    fs.rmSync(link, { force: true });
    fs.symlinkSync(version, link);
    fs.renameSync(link, this.current);
  }

  clean(keep) {
    for (const name of fs.readdirSync(this.apps)) {
      if (name !== "current" && !keep.includes(name)) fs.rmSync(path.join(this.apps, name), { recursive: true, force: true });
    }
  }

  writeWrapper() {
    if (readText(this.wrapper) && !readText(this.wrapper).includes(MARK)) return false;
    fs.mkdirSync(path.dirname(this.wrapper), { recursive: true });
    const lines = ["#!/bin/sh", `export ${MARK}`, `export APP_HOST_DATA=${shQuote(this.data)}`, `exec ${shQuote(this.node)} ${shQuote(path.join(this.current, "bin", "deckly.js"))} "$@"`, ""];
    fs.writeFileSync(this.wrapper, lines.join("\n"), { mode: 0o755 });
    fs.chmodSync(this.wrapper, 0o755);
    return true;
  }

  onPath() {
    return String(this.env.PATH || "").split(":").includes(path.dirname(this.wrapper));
  }

  remove() {
    if (readText(this.wrapper).includes(MARK)) fs.rmSync(this.wrapper, { force: true });
    for (const name of ["app", "runtime", "okno", "logs", "deckly.pid"]) fs.rmSync(path.join(this.data, name), { recursive: true, force: true });
  }
}

module.exports = { UnixInstall };
