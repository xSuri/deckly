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

const unpackTar = (file, dir) =>
  new Promise((resolve, reject) => execFile("tar", ["-xzf", file, "-C", dir, "--no-same-owner"], { timeout: 120000 }, (err) => (err ? reject(err) : resolve())));

class UnixInstall {
  constructor({ env = process.env, platform = process.platform, node = stableNode(env), manifest = require("../app.json"), version = require("../package.json").version, unpack = unpackTar } = {}) {
    Object.assign(this, { env, node, manifest, version, unpack });
    this.installed = env.APP_HOST_MODE === "installed" && path.isAbsolute(env.APP_HOST_DATA || "");
    this.data = dataDir(env, platform);
    this.apps = path.join(this.data, "app");
    this.current = path.join(this.apps, "current");
    this.wrapper = path.join(env.HOME || os.homedir(), ".local", "bin", "deckly");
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
