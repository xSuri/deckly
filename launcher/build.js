#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const HERE = __dirname;
const sources = () => fs.readdirSync(HERE).filter((f) => f.endsWith(".cs")).sort().map((f) => path.join(HERE, f));
const WEBVIEW2 = path.join(HERE, "webview2");
const WEBVIEW2_REFS = ["Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll"].map((f) => path.join(WEBVIEW2, f));
const hasWebView2 = () => WEBVIEW2_REFS.every((f) => fs.existsSync(f));
const REFS = ["System.dll", "System.Core.dll", "System.Drawing.dll", "System.Windows.Forms.dll", "System.Web.Extensions.dll", "System.IO.Compression.dll", "System.IO.Compression.FileSystem.dll"];

function findCsc(env = process.env) {
  const win = env.WINDIR || env.SystemRoot || "C:\\Windows";
  for (const fw of ["Framework64", "Framework"]) {
    const p = path.join(win, "Microsoft.NET", fw, "v4.0.30319", "csc.exe");
    if (fs.existsSync(p)) return p;
  }
  return null;
}

const csString = (s) => String(s ?? "").replace(/[\r\n]+/g, " ").replace(/[\\"]/g, (c) => `\\${c}`);

function fileVersion(v) {
  const parts = (String(v || "").match(/^\d+(\.\d+){0,3}/)?.[0] || "1.0.0").split(".");
  while (parts.length < 4) parts.push("0");
  return parts.join(".");
}

function readManifest(root) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8"));
  let version = manifest.version || "";
  try {
    version ||= JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version || "";
  } catch {
  }
  return { manifest, version: version || "1.0.0", name: manifest.name || manifest.id, file: exeFile(manifest) };
}

const exeFile = (m) => `${String(m.exe || m.name || m.id).replace(/[\\/:*?"<>|]/g, "")}.exe`;

function exePath(root) {
  return path.join(root, readManifest(root).file);
}

function replaceExe(out, built) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try {
    fs.copyFileSync(built, out);
  } catch (err) {
    if (err.code !== "EBUSY" && err.code !== "EPERM") throw err;
    const old = out.replace(/\.exe$/i, ".old.exe");
    fs.rmSync(old, { force: true });
    fs.renameSync(out, old);
    fs.copyFileSync(built, out);
  }
}

function build({ root = path.join(HERE, ".."), out = null } = {}) {
  if (process.platform !== "win32") throw new Error("Program startowy działa tylko w Windows");
  const csc = findCsc();
  if (!csc) throw new Error("Nie znaleziono kompilatora C# (.NET Framework 4.8)");
  const { manifest, version, name, file } = readManifest(root);
  out ||= path.join(root, file);
  const obj = path.join(HERE, "obj");
  fs.mkdirSync(obj, { recursive: true });
  const info = path.join(obj, "AssemblyInfo.cs");
  const v4 = fileVersion(version);
  fs.writeFileSync(
    info,
    [
      `[assembly: System.Reflection.AssemblyTitle("${csString(name)}")]`,
      `[assembly: System.Reflection.AssemblyProduct("${csString(name)}")]`,
      `[assembly: System.Reflection.AssemblyDescription("${csString(manifest.description || name)}")]`,
      `[assembly: System.Reflection.AssemblyVersion("${v4}")]`,
      `[assembly: System.Reflection.AssemblyFileVersion("${v4}")]`,
      `[assembly: System.Reflection.AssemblyInformationalVersion("${csString(version)}")]`,
      "",
    ].join("\n"),
    "utf8"
  );
  const built = path.join(obj, "AppHost.exe");
  const icon = manifest.icon ? path.join(root, manifest.icon) : "";
  const args = [
    "/nologo",
    "/target:winexe",
    "/optimize+",
    "/platform:anycpu",
    "/codepage:65001",
    "/utf8output",
    `/out:${built}`,
    `/win32manifest:${path.join(HERE, "app.manifest")}`,
    ...(icon && fs.existsSync(icon) ? [`/win32icon:${icon}`] : []),
    ...REFS.map((r) => `/r:${r}`),
    ...(hasWebView2() ? ["/define:WEBVIEW2", ...WEBVIEW2_REFS.map((r) => `/r:${r}`)] : []),
    ...sources(),
    info,
  ];
  const r = spawnSync(csc, args, { encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Error(`Kompilacja nie powiodła się:\n${`${r.stdout || ""}${r.stderr || ""}`.trim()}`);
  replaceExe(out, built);
  return out;
}

function stale(root, out = exePath(root)) {
  try {
    const t = fs.statSync(out).mtimeMs;
    const deps = [...sources(), path.join(HERE, "app.manifest"), path.join(root, "app.json")];
    if (hasWebView2()) deps.push(path.join(WEBVIEW2, "VERSION"));
    return deps.some((f) => fs.existsSync(f) && fs.statSync(f).mtimeMs > t);
  } catch {
    return true;
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const opt = (name) => {
    const i = argv.indexOf(name);
    return i > -1 ? argv[i + 1] : null;
  };
  const quiet = argv.includes("--quiet");
  const root = path.resolve(opt("--root") || path.join(HERE, ".."));
  const out = opt("--out") ? path.resolve(opt("--out")) : null;
  try {
    if (argv.includes("--if-missing") && !stale(root, out || exePath(root))) process.exit(0);
    const file = build({ root, out });
    if (!quiet) console.log(`Zbudowano: ${file}`);
    if (argv.includes("--relaunch")) {
      const child = spawn(file, ["--relaunch"], { detached: true, stdio: "ignore", windowsHide: true });
      child.on("error", () => {});
      child.unref();
    }
  } catch (err) {
    if (quiet) {
      console.warn(`Program startowy nie został zbudowany: ${err.message.split("\n")[0]}`);
      process.exit(0);
    }
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = { build, stale, findCsc, fileVersion, exePath, readManifest, hasWebView2 };
