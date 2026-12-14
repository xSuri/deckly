#!/usr/bin/env node
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { findCsc, fileVersion } = require("../launcher/build.js");

const HERE = __dirname;
const SOURCE = path.join(HERE, "DeckAudio.cs");
const OUT = path.join(HERE, "deck-audio.exe");

function build() {
  if (process.platform !== "win32") throw new Error("Pomocnik dźwięku działa tylko w Windows");
  const csc = findCsc();
  if (!csc) throw new Error("Nie znaleziono kompilatora C# (.NET Framework 4.8)");
  const pkg = JSON.parse(fs.readFileSync(path.join(HERE, "..", "package.json"), "utf8"));
  const v4 = fileVersion(pkg.version || "1.0.0");
  const obj = fs.mkdtempSync(path.join(os.tmpdir(), "deck-audio-"));
  try {
    const info = path.join(obj, "AssemblyInfo.cs");
    fs.writeFileSync(
      info,
      [
        '[assembly: System.Reflection.AssemblyTitle("Pomocnik dźwięku panelu")]',
        '[assembly: System.Reflection.AssemblyDescription("Widmo dźwięku dla pasków w odtwarzaczu")]',
        `[assembly: System.Reflection.AssemblyVersion("${v4}")]`,
        `[assembly: System.Reflection.AssemblyFileVersion("${v4}")]`,
        "",
      ].join("\n"),
      "utf8"
    );
    const built = path.join(obj, "deck-audio.exe");
    const args = ["/nologo", "/target:exe", "/optimize+", "/platform:anycpu", "/codepage:65001", "/utf8output", `/out:${built}`, "/r:System.dll", SOURCE, info];
    const r = spawnSync(csc, args, { encoding: "utf8", windowsHide: true });
    if (r.status !== 0) throw new Error(`Kompilacja nie powiodła się:\n${`${r.stdout || ""}${r.stderr || ""}`.trim()}`);
    try {
      fs.copyFileSync(built, OUT);
    } catch (err) {
      if (err.code !== "EBUSY" && err.code !== "EPERM") throw err;
      const old = OUT.replace(/\.exe$/i, ".old.exe");
      fs.rmSync(old, { force: true });
      fs.renameSync(OUT, old);
      fs.copyFileSync(built, OUT);
    }
    return OUT;
  } finally {
    fs.rmSync(obj, { recursive: true, force: true });
  }
}

function stale() {
  try {
    return fs.statSync(SOURCE).mtimeMs > fs.statSync(OUT).mtimeMs;
  } catch {
    return true;
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const quiet = argv.includes("--quiet");
  try {
    if (argv.includes("--if-missing") && !stale()) process.exit(0);
    const file = build();
    if (!quiet) console.log(`Zbudowano: ${file}`);
  } catch (err) {
    if (quiet) {
      console.warn(`Pomocnik dźwięku nie został zbudowany: ${err.message.split("\n")[0]}`);
      process.exit(0);
    }
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = { build, stale, OUT };
