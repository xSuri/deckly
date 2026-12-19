"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { plural } = require("./fmt");
const { tr } = require("./i18n");

const ROOT = path.join(__dirname, "..");

const PAGES = new Set(["", "connect", "monitor", "fans", "claude", "codex"]);
const safePage = (p) => (PAGES.has(String(p ?? "")) ? String(p ?? "") : null);

const exists = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

const LINUX_BROWSERS = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable", "brave-browser", "brave", "vivaldi"];
const MAC_BROWSERS = ["Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium"];
const BROWSERS = [
  ["Microsoft", "Edge", "Application", "msedge.exe"],
  ["Google", "Chrome", "Application", "chrome.exe"],
  ["BraveSoftware", "Brave-Browser", "Application", "brave.exe"],
];

function findBrowser(env = process.env, has = exists, platform = process.platform) {
  if (platform === "darwin") return MAC_BROWSERS.map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`).find((p) => has(p)) || "";
  if (platform !== "win32") {
    const which = require("./platform/exec").createFinder({ env, has });
    return LINUX_BROWSERS.map((n) => which(n)).find(Boolean) || "";
  }
  const bases = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean);
  for (const parts of BROWSERS) {
    for (const base of bases) {
      const p = path.join(base, ...parts);
      if (has(p)) return p;
    }
  }
  return "";
}

function dataDir(env = process.env, platform = process.platform) {
  if (env.APP_HOST_DATA && path.isAbsolute(env.APP_HOST_DATA)) return env.APP_HOST_DATA;
  if (platform === "win32") return path.join(env.LOCALAPPDATA || os.tmpdir(), "Deckly");
  const home = env.HOME || os.homedir();
  if (platform === "darwin") return path.posix.join(home, "Library", "Application Support", "Deckly");
  return path.posix.join(env.XDG_DATA_HOME || path.posix.join(home, ".local", "share"), "deckly");
}

function windowArgs(env = process.env, platform = process.platform) {
  return [`--user-data-dir=${path.join(dataDir(env, platform), "okno")}`, "--no-first-run", "--no-default-browser-check", "--window-size=1280,860"];
}

const appUrl = (port, page = "") => `http://localhost:${port}/${page ? `?open=${page}` : ""}`;

async function showUnixWindow(url, pc) {
  if (pc.id === "linux" && (await pc.windows.focus("deckly").catch(() => false))) return "focused";
  const env = { ...process.env, ...(pc.env || {}) };
  const browser = findBrowser(env);
  if (!browser) return pc.openUrl(url);
  const child = spawn(browser, [`--app=${url}`, ...windowArgs(env), "--class=deckly"], { detached: true, stdio: "ignore", env });
  child.on("error", () => pc.openUrl(url).catch(() => {}));
  child.unref();
  return "opened";
}

function launchWindow(port, page = "", pc = null) {
  const url = appUrl(port, safePage(page) ?? "");
  if (pc && pc.id !== "windows") return showUnixWindow(url, pc);
  const browser = findBrowser();
  const child = browser
    ? spawn(browser, [`--app=${url}`, ...windowArgs()], { detached: true, stdio: "ignore" })
    : spawn("cmd.exe", ["/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", () => {});
  child.unref();
  return Promise.resolve("opened");
}

function appExe(root = ROOT) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8"));
    return String(m.exe || m.name || "Deckly").replace(/[\\/:*?"<>|]/g, "");
  } catch {
    return "Deckly";
  }
}

const asService = (env = process.env) => env.DECKLY_SERVICE === "1";

function hostExe(env = process.env, has = exists, platform = process.platform) {
  if (platform !== "win32") return "";
  if (env.APP_HOST_EXE && /\.exe$/i.test(env.APP_HOST_EXE) && has(env.APP_HOST_EXE)) return env.APP_HOST_EXE;
  const local = path.join(ROOT, `${appExe()}.exe`);
  return has(local) ? local : "";
}

function relaunch() {
  const exe = hostExe();
  if (!exe) return false;
  const child = spawn(exe, [`--after=${process.pid}`, "--background"], { cwd: path.dirname(exe), detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", () => {});
  child.unref();
  return true;
}

function projectLinks(pkg = require("../package.json")) {
  const fund = String(pkg?.funding?.url || pkg?.funding || "");
  const home = String(pkg?.homepage || "");
  return {
    sponsor: /^https:\/\/github\.com\/sponsors\/[A-Za-z0-9-]{1,39}$/.test(fund) ? fund : "",
    repo: /^https:\/\/github\.com\/[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(home) ? home : "",
  };
}

function hostMenu({ addr = "", label = "", autostart = false, taskbar = false, tbClaude = null, tbCodex = null, tbPeek = true, admin = "off", adminMode = "", quick = [], sponsor = projectLinks().sponsor } = {}) {
  const items = [
    { id: "open", text: tr("Otwórz panel"), icon: "window", window: "", default: true },
    { id: "connect", text: tr("Połącz telefon"), icon: "qr", window: "?open=connect" },
    { id: "copy", text: tr("Kopiuj adres"), icon: "copy", ...(label && { hint: label }), copy: addr, enabled: Boolean(addr) },
    "-",
    { section: tr("Pasek zadań") },
    { id: "taskbar", text: tr("Parametry komputera"), icon: "chart", checked: Boolean(taskbar) },
    ...(tbClaude === null ? [] : [{ id: "tbclaude", text: "Claude", icon: "bot", checked: Boolean(tbClaude), enabled: Boolean(taskbar) }]),
    ...(tbCodex === null ? [] : [{ id: "tbcodex", text: "Codex", icon: "bot", checked: Boolean(tbCodex), enabled: Boolean(taskbar) }]),
    { id: "tbpeek", text: tr("Szczegóły po najechaniu"), icon: "eye", checked: Boolean(tbPeek), enabled: Boolean(taskbar) },
    "-",
    { id: "autostart", text: tr("Uruchamiaj z Windows"), icon: "power", checked: Boolean(autostart) },
    admin === "starting"
      ? { id: "admin", text: tr("Tryb administratora"), icon: "shield", hint: adminMode === "uac" ? tr("czeka na zgodę") : tr("włączam…"), enabled: false }
      : { id: "admin", text: tr("Tryb administratora"), icon: "shield", checked: admin === "on" },
    { id: "fans", text: tr("Wentylatory"), icon: "temp", window: "?open=fans" },
  ];
  const list = (Array.isArray(quick) ? quick : []).filter((q) => q && /^quick:\d{1,2}$/.test(q.id) && q.text).slice(0, 20);
  if (list.length) items.push("-", { id: "quick", text: tr("Szybkie akcje"), icon: "bolt", items: list.map((q) => ({ id: q.id, text: String(q.text).slice(0, 60), icon: "play" })) });
  if (sponsor) items.push("-", { id: "donate", text: tr("Wesprzyj Deckly"), icon: "heart" });
  return items;
}

function thumbItems(media) {
  const on = Boolean(media?.available !== false && media?.active);
  const playing = String(media?.status || "").toLowerCase() === "playing";
  return [
    { id: "media:prev", icon: "prev", tip: tr("Poprzedni utwór"), enabled: on },
    { id: "media:playpause", icon: on && playing ? "pause" : "play", tip: on && playing ? tr("Pauza") : tr("Odtwórz"), enabled: on },
    { id: "media:next", icon: "next", tip: tr("Następny utwór"), enabled: on },
  ];
}

function jumpList({ admin = "off", quick = [] } = {}) {
  const tasks = [
    { id: "open", title: tr("Otwórz panel"), desc: tr("Okno panelu na tym komputerze"), icon: "window", window: "" },
    { id: "connect", title: tr("Połącz telefon"), desc: tr("Kod QR i adres dla telefonu albo tabletu"), icon: "qr", window: "?open=connect" },
    { id: "monitor", title: tr("Monitor komputera"), desc: tr("Obciążenie, temperatury, procesy i sieć"), icon: "pulse", window: "?open=monitor" },
  ];
  if (admin === "on") tasks.push({ id: "fans", title: tr("Wentylatory"), desc: tr("Profile i krzywa obrotów"), icon: "temp", window: "?open=fans" });
  const items = (Array.isArray(quick) ? quick : [])
    .filter((q) => q && /^quick:\d{1,2}$/.test(q.id) && q.text)
    .slice(0, 8)
    .map((q) => ({ id: q.id, title: String(q.text).slice(0, 60), desc: tr("Szybka akcja z panelu"), icon: "bolt" }));
  return { tasks, group: items.length ? { title: tr("Szybkie akcje"), items } : null };
}

const taskbarMarker = (env) => path.join(dataDir(env), "pasek-bez-parametrow");

function taskbarStats(env = process.env) {
  return !exists(taskbarMarker(env));
}

function setTaskbarStats(on, env = process.env) {
  const marker = taskbarMarker(env);
  try {
    if (on) fs.rmSync(marker, { force: true });
    else {
      fs.mkdirSync(path.dirname(marker), { recursive: true });
      fs.writeFileSync(marker, new Date().toISOString());
    }
  } catch {
  }
  return Boolean(on);
}

function deviceKind(ua = "") {
  const s = String(ua);
  if (/iPhone|iPod/i.test(s)) return { kind: "phone", name: "iPhone" };
  if (/iPad/i.test(s)) return { kind: "tablet", name: "iPad" };
  if (/Android/i.test(s)) return /Mobile/i.test(s) ? { kind: "phone", name: tr("Telefon z Androidem") } : { kind: "tablet", name: tr("Tablet z Androidem") };
  if (/Macintosh|Mac OS X/i.test(s)) return { kind: "computer", name: "Mac" };
  if (/Windows/i.test(s)) return { kind: "computer", name: tr("Komputer z Windows") };
  if (/Linux|CrOS/i.test(s)) return { kind: "computer", name: tr("Komputer") };
  return { kind: "other", name: tr("Urządzenie") };
}

function tipText({ name = "Deckly", addr = "", count = 0 } = {}) {
  const head = String(name || "Deckly").slice(0, 22);
  const devices = count ? tr`Połączone: ${count} ${plural(count, "urządzenie", "urządzenia", "urządzeń")}` : tr("Brak połączonych urządzeń");
  return `${head}${addr ? ` · ${addr}` : ""}\n${devices}`.slice(0, 63);
}

async function infoAt(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/info`, { signal: AbortSignal.timeout(2500) });
    const info = await res.json();
    return info?.ok && typeof info.version === "string" ? info : null;
  } catch {
    return null;
  }
}

const isDeckAt = async (port) => Boolean(await infoAt(port));

async function showAt(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/app/show`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

function firstTrayRun(env = process.env) {
  const marker = path.join(dataDir(env), "ikona-podpowiedz");
  if (exists(marker)) return false;
  try {
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, new Date().toISOString());
  } catch {
  }
  return true;
}

module.exports = {
  PAGES,
  safePage,
  thumbItems,
  jumpList,
  findBrowser,
  windowArgs,
  appUrl,
  launchWindow,
  hostExe,
  asService,
  relaunch,
  hostMenu,
  projectLinks,
  taskbarStats,
  setTaskbarStats,
  deviceKind,
  tipText,
  firstTrayRun,
  dataDir,
  infoAt,
  isDeckAt,
  showAt,
};
