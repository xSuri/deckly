"use strict";

const fs = require("fs");
const path = require("path");
const { runPS, psq } = require("./powershell");
const { hostExe } = require("./desktop");
const { tr, N } = require("./i18n");

const LNK = "Deckly.lnk";
const OLD_LNK = ["Stream Deck.lnk", "Polaris.lnk", "Vega.lnk"];
const DESCRIPTION = N("Deckly, panel sterowania komputerem z telefonu");
const programsDir = () => path.join(process.env.APPDATA || "", "Microsoft", "Windows", "Start Menu", "Programs");
const startupDir = () => path.join(programsDir(), "Startup");

let desktopDir = null;
async function getDesktop() {
  if (!desktopDir) desktopDir = (await runPS("[Environment]::GetFolderPath('Desktop')", { timeoutMs: 8000 })).trim();
  return desktopDir;
}

const exists = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

async function status() {
  let desktop = false;
  try {
    desktop = exists(path.join(await getDesktop(), LNK));
  } catch {
  }
  return { autostart: exists(path.join(startupDir(), LNK)), desktop, startmenu: exists(path.join(programsDir(), LNK)) };
}

function requireExe() {
  const exe = hostExe();
  if (!exe) throw new Error(tr("Brakuje programu Deckly.exe w folderze panelu"));
  return exe;
}

function shortcutLines(exe, background) {
  return [
    `$l.TargetPath = '${psq(exe)}'`,
    `$l.Arguments = '${background ? "--background" : ""}'`,
    `$l.WorkingDirectory = '${psq(path.dirname(exe))}'`,
    `$l.IconLocation = '${psq(exe)},0'`,
    `$l.Description = '${psq(tr(DESCRIPTION))}'`,
    "$l.Save()",
  ];
}

function shortcutScript(file, exe, background) {
  return ["$sh = New-Object -ComObject WScript.Shell", `$l = $sh.CreateShortcut('${psq(file)}')`, ...shortcutLines(exe, background), "'ok'"].join("\n");
}

async function setShortcut(file, on, background) {
  if (on) await runPS(shortcutScript(file, requireExe(), background), { timeoutMs: 10000 });
  else if (exists(file)) fs.unlinkSync(file);
  return status();
}

const setAutostart = (on) => setShortcut(path.join(startupDir(), LNK), on, true);
const setDesktopShortcut = async (on) => setShortcut(path.join(await getDesktop(), LNK), on, false);
const setStartMenu = (on) => setShortcut(path.join(programsDir(), LNK), on, false);

function renameOld(dir) {
  let changed = false;
  for (const old of OLD_LNK) {
    const from = path.join(dir, old);
    if (!exists(from)) continue;
    try {
      if (exists(path.join(dir, LNK))) fs.unlinkSync(from);
      else fs.renameSync(from, path.join(dir, LNK));
      changed = true;
    } catch {
    }
  }
  return changed;
}

async function refresh(exe = hostExe()) {
  if (!exe) return 0;
  const dirs = [
    [startupDir(), true],
    [programsDir(), false],
  ];
  try {
    dirs.push([await getDesktop(), false]);
  } catch {
  }
  let renamed = 0;
  for (const [dir] of dirs) if (renameOld(dir)) renamed++;
  const files = dirs.map(([dir, background]) => [path.join(dir, LNK), background]);
  const present = files.filter(([f]) => exists(f));
  if (!present.length) return 0;
  const script = [
    "$sh = New-Object -ComObject WScript.Shell",
    "$n = 0",
    ...present.flatMap(([f, background]) => [
      `$l = $sh.CreateShortcut('${psq(f)}')`,
      `if ($l.TargetPath -ne '${psq(exe)}' -or $l.Description -ne '${psq(tr(DESCRIPTION))}') {`,
      ...shortcutLines(exe, background).map((s) => `  ${s}`),
      "  $n++",
      "}",
    ]),
    "$n",
  ].join("\n");
  return Math.max(renamed, Number((await runPS(script, { timeoutMs: 15000 })).trim()) || 0);
}

function onUnix() {
  const login = require("./login").createLogin();
  return {
    status: () => login.status(),
    setAutostart: (on) => login.setAutostart(on),
    setDesktopShortcut: () => login.status(),
    setStartMenu: (on) => login.setStartMenu(on),
    refresh: () => login.refresh(),
  };
}

module.exports = process.platform === "win32" ? { status, setAutostart, setDesktopShortcut, setStartMenu, refresh } : onUnix();
