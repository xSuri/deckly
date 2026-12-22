"use strict";

const fs = require("fs");
const net = require("net");
const path = require("path");
const readline = require("readline/promises");
const { spawn, execFileSync } = require("child_process");
const desktop = require("./desktop");
const i18n = require("./i18n");
const { createLogin, stableRoot, stableNode, RESTART_CODE } = require("./login");
const { UnixInstall } = require("./unix-install");
const { isAlive, sleep } = require("./platform/posix");
const { tr } = i18n;

const ROOT = path.join(__dirname, "..");
const START_MS = 25000;
const CRASHES = 3;
const CRASH_WINDOW_MS = 5 * 60000;
const MAX_LOG = 2 * 1024 * 1024;

const say = (text = "") => console.log(text);
const dataFile = (name) => path.join(desktop.dataDir(), name);
const pidFile = () => dataFile("deckly.pid");
const logFile = () => dataFile(path.join("logs", "deckly.log"));
const root = () => stableRoot(ROOT);

function settings() {
  try {
    return JSON.parse(fs.readFileSync(require("./config").CONFIG_PATH, "utf8")).settings || {};
  } catch {
    return {};
  }
}

const port = () => Number(process.env.PORT || settings().port || 7788);

async function waitFor(test, ms = START_MS) {
  for (const until = Date.now() + ms; Date.now() < until; await sleep(250)) {
    const found = await test();
    if (found) return found;
  }
  return null;
}

const portTaken = (n) =>
  new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", (err) => resolve(err.code === "EADDRINUSE"));
    probe.listen(n, "0.0.0.0", () => probe.close(() => resolve(false)));
  });

function commandOf(pid) {
  try {
    return fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ");
  } catch {
  }
  try {
    return execFileSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
}

function backgroundPid() {
  let pid = 0;
  try {
    pid = Number(fs.readFileSync(pidFile(), "utf8"));
  } catch {
  }
  return pid > 1 && isAlive(pid) && /deckly\.js['"]? run\b/.test(commandOf(pid)) ? pid : 0;
}

function startInBackground() {
  const log = logFile();
  fs.mkdirSync(path.dirname(log), { recursive: true });
  if (fs.existsSync(log) && fs.statSync(log).size > MAX_LOG) fs.renameSync(log, `${log}.1`);
  const out = fs.openSync(log, "a");
  const child = spawn(stableNode(), [path.join(root(), "bin", "deckly.js"), "run"], { cwd: root(), detached: true, stdio: ["ignore", out, out] });
  child.unref();
  fs.closeSync(out);
}

function addresses(info) {
  say(`   ${tr("Na tym komputerze:")}  http://localhost:${info.port}`);
  for (const a of info.addresses || []) say(`   ${tr("Z tabletu albo telefonu:")} http://${a}:${info.port}`);
  if (!info.pinRequired) say(`   ${tr("Telefon połączy się dopiero po ustawieniu PIN-u. Zrobisz to w panelu albo poleceniem: deckly pin")}`);
}

async function ensureRunning() {
  const now = await waitFor(async () => (await desktop.infoAt(port())) || ((await portTaken(port())) ? null : "free"), 3000);
  if (!now) throw new Error(tr`Port ${port()} zajmuje inny program. Zamknij go albo zmień port w config.json.`);
  if (now !== "free") return now;
  if (!(await createLogin().startService())) startInBackground();
  const info = await waitFor(() => desktop.infoAt(port()));
  if (!info) throw new Error(tr("Deckly nie wystartował. Powód pokaże polecenie: deckly logs"));
  return info;
}

async function start() {
  const info = await ensureRunning();
  say(tr`Deckly ${info.version} działa.`);
  addresses(info);
}

async function open() {
  await start();
  if (!(await desktop.showAt(port()))) throw new Error(tr("Nie udało się otworzyć okna. Otwórz adres w przeglądarce."));
}

async function halt() {
  const pid = backgroundPid();
  let stopped = await createLogin().stopService();
  if (pid) {
    process.kill(pid, "SIGTERM");
    stopped = true;
  }
  if (stopped) await waitFor(async () => !(await desktop.infoAt(port())), 10000);
  return stopped;
}

async function stop() {
  if (await halt()) return say(tr("Deckly jest zamknięty."));
  if (await desktop.infoAt(port())) throw new Error(tr("Deckly działa w oknie terminala. Zamknij go tam skrótem Ctrl+C."));
  say(tr("Deckly nie był włączony."));
}

async function restart() {
  await halt();
  await start();
}

async function status() {
  const info = await desktop.infoAt(port());
  if (info) {
    say(tr`Deckly ${info.version} działa.`);
    addresses(info);
  } else say(tr("Deckly nie jest włączony."));
  say(`   ${(await createLogin().status()).autostart ? tr("Włącza się razem z komputerem.") : tr("Nie włącza się razem z komputerem. Zmieni to polecenie: deckly autostart on")}`);
}

async function ask(question) {
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await prompt.question(question)).trim();
  } finally {
    prompt.close();
  }
}

async function pin(wanted) {
  const info = await ensureRunning();
  if (info.pinRequired) throw new Error(tr("PIN jest już ustawiony. Zmienisz go w panelu: Ustawienia, Bezpieczeństwo."));
  const next = wanted || (await ask(tr("Nowy PIN, od 4 do 12 cyfr: ")));
  if (!/^\d{4,12}$/.test(next)) throw new Error(tr("PIN musi mieć od 4 do 12 cyfr"));
  const res = await fetch(`http://127.0.0.1:${port()}/api/pin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin: next }) });
  const out = await res.json().catch(() => ({}));
  if (!out.ok) throw new Error(out.error || tr("Nie udało się ustawić PIN-u"));
  say(tr("PIN ustawiony. Telefon poprosi o niego przy połączeniu."));
}

async function autostart(want) {
  if (want !== "on" && want !== "off") throw new Error(tr("Napisz: deckly autostart on albo deckly autostart off"));
  const st = await createLogin().setAutostart(want === "on");
  say(st.autostart ? tr("Deckly będzie się włączać razem z komputerem.") : tr("Deckly nie będzie się już włączać razem z komputerem."));
}

async function logs() {
  const journal = await createLogin().journal();
  if (journal) return new Promise((resolve) => spawn(journal[0], journal.slice(1), { stdio: "inherit" }).on("close", resolve).on("error", resolve));
  const file = [logFile(), createLogin().logFile].filter((f) => f && fs.existsSync(f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (!file) return say(tr("Nie ma jeszcze żadnego dziennika."));
  say(fs.readFileSync(file, "utf8").split("\n").slice(-100).join("\n"));
}

async function update() {
  const app = new UnixInstall();
  if (!app.installed) throw new Error(tr("To jest folder projektu. Zaktualizujesz go poleceniami: git pull i npm install"));
  const rel = await app.latest();
  const target = rel.newer ? rel.version : app.version;
  if (rel.newer) {
    say(tr`Pobieram Deckly ${target}…`);
    await app.install(rel);
  }
  const node = await app.refreshNode(target, (v) => say(tr`Pobieram Node.js ${v}…`)).catch((err) => say(tr`Node.js zostaje w obecnej wersji. ${err.message}`));
  if (!rel.newer && !node) return say(tr`Masz najnowszą wersję, ${app.version}.`);
  const wasRunning = Boolean(await desktop.infoAt(port()));
  if (rel.newer) app.use(target);
  await halt();
  const info = await ensureRunning().catch(() => null);
  const works = info?.version === target;
  if (!works || !wasRunning) await halt();
  if (!works) {
    node?.undo();
    if (rel.newer) {
      app.use(app.version);
      app.clean([app.version]);
    }
    if (wasRunning) await ensureRunning();
    throw new Error(tr`Nowa wersja nie wystartowała, wróciłem do ${app.version}.`);
  }
  node?.done();
  if (rel.newer) app.clean([target, app.version]);
  say(tr`Gotowe, masz Deckly ${target}.`);
}

async function setup() {
  const app = new UnixInstall();
  if (!app.installed) throw new Error(tr("To polecenie uruchamia instalator Deckly"));
  const named = app.writeWrapper();
  await createLogin().setStartMenu(true);
  await halt();
  await open();
  say();
  if (!named) say(tr`Plik ${app.wrapper} należy do innego programu, więc nie dodałem polecenia deckly.`);
  else if (!app.onPath()) say(tr`Polecenie deckly jest w ${path.dirname(app.wrapper)}. Dodaj ten folder do PATH, żeby pisać samo: deckly`);
  const needs = await require("./platform").computer.needs();
  if (needs.command) say(`${tr("Żeby działały wszystkie przyciski, zainstaluj jeszcze:")}\n   ${needs.command}`);
  say(tr("Włączanie razem z komputerem: deckly autostart on"));
  say(tr("Wszystkie polecenia: deckly help"));
}

async function uninstall() {
  const app = new UnixInstall();
  await halt();
  await createLogin().remove();
  if (app.installed) app.remove();
  say(tr("Deckly jest odinstalowany."));
  say(tr`Twoje strony i ustawienia zostały w ${app.data}. Jeśli ich nie potrzebujesz, usuń ten folder.`);
}

function run() {
  fs.mkdirSync(path.dirname(pidFile()), { recursive: true });
  fs.writeFileSync(pidFile(), String(process.pid));
  const crashes = [];
  let child = null;
  let closing = false;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => {
      closing = true;
      child?.kill("SIGTERM");
    });
  }
  return new Promise((resolve) => {
    const done = (code) => {
      fs.rmSync(pidFile(), { force: true });
      process.exitCode = code;
      resolve();
    };
    const launch = () => {
      child = spawn(stableNode(), [path.join(root(), "server.js")], { cwd: root(), stdio: "inherit", env: { ...process.env, DECKLY_SERVICE: "1" } });
      child.on("close", (code) => {
        if (closing || code === 0) return done(0);
        if (code === RESTART_CODE) return launch();
        crashes.push(Date.now());
        if (crashes.length >= CRASHES && Date.now() - crashes.at(-CRASHES) < CRASH_WINDOW_MS) return done(1);
        setTimeout(launch, 2000);
      });
    };
    launch();
  });
}

function help() {
  const rows = [
    ["deckly", tr("otwiera panel, a w razie potrzeby najpierw włącza Deckly")],
    ["deckly start", tr("włącza Deckly w tle")],
    ["deckly stop", tr("zamyka Deckly")],
    ["deckly restart", tr("włącza Deckly od nowa")],
    ["deckly status", tr("pokazuje, czy działa, i adres dla telefonu")],
    ["deckly pin", tr("ustawia pierwszy PIN, bez niego telefon się nie połączy")],
    ["deckly autostart on|off", tr("włączanie razem z komputerem")],
    ["deckly logs", tr("pokazuje ostatnie wpisy dziennika")],
    ["deckly update", tr("pobiera i włącza nową wersję")],
    ["deckly uninstall", tr("usuwa Deckly, strony i ustawienia zostają")],
  ];
  for (const [name, text] of rows) say(`  ${name.padEnd(26)}${text}`);
}

const version = () => say(require("../package.json").version);
const COMMANDS = { open, start, stop, restart, status, pin, autostart, logs, update, setup, uninstall, run, help, version, "--help": help, "-h": help, "--version": version, "-v": version };

async function main([name = "open", ...args]) {
  process.stdout.on("error", () => {});
  i18n.setLang(i18n.resolveLang(settings().lang));
  if (process.platform === "win32") throw new Error(tr("W Windows Deckly uruchamia program Deckly.exe"));
  if (process.getuid() === 0) throw new Error(tr("Uruchom Deckly bez sudo, na swoim zwykłym koncie"));
  if (!Object.hasOwn(COMMANDS, name)) {
    help();
    throw new Error(tr`Nie znam polecenia ${name}`);
  }
  await COMMANDS[name](...args);
}

module.exports = { main };
