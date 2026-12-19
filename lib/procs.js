"use strict";

const path = require("path");

const URI_PROCS = {
  spotify: ["spotify"],
  steam: ["steam"],
  discord: ["discord"],
  "ms-settings": ["systemsettings"],
  msteams: ["ms-teams"],
  "ms-teams": ["ms-teams"],
  slack: ["slack"],
  zoommtg: ["zoom"],
  tg: ["telegram"],
  obsidian: ["obsidian"],
  "ms-windows-store": ["winstore.app"],
  "ms-photos": ["photos"],
  "ms-clock": ["time"],
  calculator: ["calculatorapp"],
  "ms-calculator": ["calculatorapp"],
  mailto: [],
};

const ALIASES = {
  wt: ["windowsterminal"],
  calc: ["calculatorapp", "calc"],
  windowscalculator: ["calculatorapp"],
  windowsterminal: ["windowsterminal"],
  windowsnotepad: ["notepad"],
  paint: ["mspaint"],
  windowsstore: ["winstore.app"],
  zunemusic: ["microsoft.media.player"],
  zunevideo: ["video.ui"],
  photos: ["photos"],
  "windows.photos": ["photos"],
  outlookforwindows: ["olk"],
  msteams: ["ms-teams"],
  visualstudiocode: ["code"],
  msedge: ["msedge"],
  edge: ["msedge"],
  chrome: ["chrome"],
  firefox: ["firefox"],
  spotifymusic: ["spotify"],
  todos: ["todo"],
  windowsalarms: ["time"],
  screensketch: ["snippingtool"],
  winword: ["winword"],
  excel: ["excel"],
  powerpnt: ["powerpnt"],
  outlook: ["outlook"],
  onenote: ["onenote"],
};

const IGNORED = new Set(["explorer", "app", "cmd", "conhost", "rundll32", "svchost", "applicationframehost", "shell", "start", "launcher", "update", "client"]);

const NAME_RE = /^[a-z0-9][\w .+-]{0,63}$/;

const PROTECTED = new Set([
  "system", "idle", "registry", "smss", "csrss", "wininit", "winlogon", "services", "lsass", "lsaiso", "dwm",
  "fontdrvhost", "memory compression", "sihost", "ctfmon", "taskhostw", "searchhost", "startmenuexperiencehost",
  "shellexperiencehost", "textinputhost", "runtimebroker", "audiodg", "spoolsv", "securityhealthservice", "msmpeng",
  "node", "powershell", "pwsh",
  "deckly",
  "systemd", "dbus-daemon", "dbus-broker", "xorg", "xwayland", "gnome-shell", "plasmashell", "kwin_x11", "kwin_wayland",
  "mutter", "sway", "hyprland", "pipewire", "wireplumber", "pulseaudio", "login", "sshd",
  "finder", "dock", "loginwindow", "windowserver", "systemuiserver", "launchd", "controlcenter",
  "bash", "zsh", "fish", "sh", "sudo",
]);

let appNames = () => [];
const useApps = (fn) => (appNames = fn);

function add(set, name) {
  const n = String(name || "").trim().toLowerCase();
  if (!n || IGNORED.has(n) || !NAME_RE.test(n)) return;
  for (const a of ALIASES[n] || [n]) if (!IGNORED.has(a)) set.add(a);
}

function processCandidates(target) {
  const t = String(target || "").trim();
  const out = new Set();
  if (!t) return [];

  const apps = /^shell:(::\{4234d49b-0245-4df3-b780-3893943456e1\}|appsfolder)\\(.+)$/i.exec(t);
  if (apps) {
    aumidCandidates(apps[2], out);
    return [...out];
  }

  const own = /^app:(.+)$/i.exec(t);
  if (own) {
    for (const n of appNames(own[1])) add(out, n);
    return [...out];
  }

  const uri = /^([a-z][a-z0-9+.-]{1,30}):/i.exec(t);
  if (uri && !/^[a-z]:[\\/]/i.test(t)) {
    const scheme = uri[1].toLowerCase();
    if (scheme === "http" || scheme === "https" || scheme === "file" || scheme === "shell") return [];
    for (const n of URI_PROCS[scheme] || [scheme]) add(out, n);
    return [...out];
  }

  const base = path.win32.basename(t.replace(/["']/g, ""));
  const ext = path.win32.extname(base).toLowerCase();
  if (ext === ".exe" || ext === ".lnk" || ext === ".appref-ms") add(out, base.slice(0, -ext.length));
  else if (!ext && (!/[\\/]/.test(t) || /\/(bin|sbin|games|opt)\//.test(t))) add(out, base);
  else if (ext === ".app" || ext === ".appimage") add(out, base.slice(0, -ext.length));
  return [...out];
}

function aumidCandidates(aumid, out) {
  const a = String(aumid);
  if (/_crx_/i.test(a)) return;
  if (/[\\/]/.test(a)) {
    const base = path.win32.basename(a);
    if (/\.exe$/i.test(base)) add(out, base.slice(0, -4));
    return;
  }
  const office = /(?:^|\.)([a-z0-9]+)\.exe(?:\.\d+)?$/i.exec(a);
  if (office) {
    add(out, office[1]);
    return;
  }
  const [pkg, app = ""] = a.split("!");
  const name = pkg.split("_")[0];
  const parts = name.split(".").filter(Boolean);
  const last = parts[parts.length - 1] || "";
  if (app) add(out, app);
  add(out, last);
  if (parts.length > 2) add(out, parts.slice(-2).join("."));
  if (parts.length === 1) add(out, name);
}

function runningButtonIds(buttons, windowed, cache = new Map()) {
  const ids = [];
  for (const b of buttons) {
    const a = b?.action;
    if (!a || a.type !== "open" || !b.id) continue;
    let c = cache.get(a.target);
    if (!c) {
      c = processCandidates(a.target);
      cache.set(a.target, c);
    }
    if (c.some((n) => windowed.has(n))) ids.push(b.id);
  }
  return ids;
}

function closableProcesses(target) {
  return processCandidates(target).filter((n) => !PROTECTED.has(n));
}

module.exports = { processCandidates, closableProcesses, runningButtonIds, useApps };
