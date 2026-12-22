"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const LXSS = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss";
const HIGH_PERFORMANCE = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c";

const runTool = (file, args) => execFileSync(file, args, { encoding: "latin1", timeout: 4000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });

function windowsExtras({ env = process.env, exists = fs.existsSync, list = fs.readdirSync, run = runTool } = {}) {
  const join = path.win32.join;
  const system = join(env.SystemRoot || "C:\\Windows", "System32");
  const programs = env.ProgramW6432 || env.ProgramFiles || "C:\\Program Files";
  const quietly = (work, fallback) => {
    try {
      return work();
    } catch {
      return fallback;
    }
  };
  const aliases = new Set(quietly(() => list(join(env.LOCALAPPDATA || "", "Microsoft", "WindowsApps")), []).map((name) => name.toLowerCase()));
  const found = {
    spotify: () => aliases.has("spotify.exe") || exists(join(env.APPDATA || "", "Spotify", "Spotify.exe")),
    terminal: () => aliases.has("wt.exe"),
    wsl: () => /\\Lxss\\\{[0-9a-f-]+\}/i.test(run(join(system, "reg.exe"), ["query", LXSS])),
    docker: () => exists(join(programs, "Docker", "Docker", "Docker Desktop.exe")),
    plans: () => run(join(system, "powercfg.exe"), ["/l"]).toLowerCase().includes(HIGH_PERFORMANCE),
    admin: () => exists(join(programs, "Deckly", "admin", "deck-admin.exe")),
  };
  return Object.keys(found).filter((name) => quietly(found[name], false));
}

module.exports = { windowsExtras };
