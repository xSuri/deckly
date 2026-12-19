#!/usr/bin/env node
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { findCsc, fileVersion } = require("../launcher/build.js");

const HERE = __dirname;
const SOURCES = ["DeckAdmin.cs", "Say.cs"].map((f) => path.join(HERE, f));
const MANIFEST = path.join(HERE, "admin.manifest");
const OUT = path.join(HERE, "deck-admin.exe");
const LIB = path.join(HERE, "lib", "LibreHardwareMonitorLib.dll");
const REFS = ["System.dll", "System.Core.dll", "System.ServiceProcess.dll", "System.Web.Extensions.dll", "System.Windows.Forms.dll", "System.Drawing.dll", LIB];

function build() {
  if (process.platform !== "win32") throw new Error("The administrator helper works only on Windows");
  const csc = findCsc();
  if (!csc) throw new Error("The C# compiler was not found (.NET Framework 4.8)");
  if (!fs.existsSync(LIB)) throw new Error("admin/lib/LibreHardwareMonitorLib.dll is missing");
  const version = JSON.parse(fs.readFileSync(path.join(HERE, "..", "package.json"), "utf8")).version || "1.0.0";
  const obj = fs.mkdtempSync(path.join(os.tmpdir(), "deck-admin-"));
  try {
    const info = path.join(obj, "AssemblyInfo.cs");
    const v4 = fileVersion(version);
    fs.writeFileSync(
      info,
      [
        '[assembly: System.Reflection.AssemblyTitle("Deckly administrator helper")]',
        '[assembly: System.Reflection.AssemblyProduct("Deckly")]',
        '[assembly: System.Reflection.AssemblyDescription("Fan control with administrator rights")]',
        `[assembly: System.Reflection.AssemblyVersion("${v4}")]`,
        `[assembly: System.Reflection.AssemblyFileVersion("${v4}")]`,
        "",
      ].join("\n"),
      "utf8"
    );
    const built = path.join(obj, "deck-admin.exe");
    const icon = path.join(HERE, "..", "public", "icons", "app.ico");
    const args = [
      "/nologo",
      "/target:winexe",
      "/optimize+",
      "/platform:anycpu",
      "/codepage:65001",
      "/utf8output",
      `/out:${built}`,
      `/win32manifest:${MANIFEST}`,
      ...(fs.existsSync(icon) ? [`/win32icon:${icon}`] : []),
      ...REFS.map((r) => `/r:${r}`),
      ...SOURCES,
      info,
    ];
    const r = spawnSync(csc, args, { encoding: "utf8", windowsHide: true });
    if (r.status !== 0) throw new Error(`Compilation failed:\n${`${r.stdout || ""}${r.stderr || ""}`.trim()}`);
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
    const t = fs.statSync(OUT).mtimeMs;
    return [...SOURCES, MANIFEST, LIB].some((f) => fs.statSync(f).mtimeMs > t);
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
    if (!quiet) console.log(`Built: ${file}`);
  } catch (err) {
    if (quiet) {
      console.warn(`The administrator helper was not built: ${err.message.split("\n")[0]}`);
      process.exit(0);
    }
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = { build, stale, OUT };
