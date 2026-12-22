"use strict";

const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const START_MS = 20000;
const LOCAL_ONLY = `
const net = require("net");
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (port, ...rest) {
  return typeof port === "number" ? listen.call(this, port, "127.0.0.1", ...rest.filter((arg) => typeof arg === "function")) : listen.call(this, port, ...rest);
};
require(process.env.SMOKE_SERVER);
`;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function isolatedEnv(dir, home, port) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(APP_HOST_|APPHOST_|DECK_|NODE_TEST|NODE_OPTIONS$|HTTPS_PORT$)/i.test(key)) delete env[key];
  }
  return {
    ...env,
    APP_HOST_MODE: "installed",
    APP_HOST_DATA: path.join(home, "data"),
    APPDATA: path.join(home, "roaming"),
    LOCALAPPDATA: path.join(home, "local"),
    USERPROFILE: home,
    HOME: home,
    XDG_DATA_HOME: path.join(home, "share"),
    XDG_CONFIG_HOME: path.join(home, "settings"),
    DECK_CONFIG: path.join(home, "config.json"),
    DECK_WATCH: "0",
    PORT: String(port),
    SMOKE_SERVER: path.join(dir, "server.js"),
  };
}

async function waitForInfo(base, state) {
  const until = Date.now() + START_MS;
  while (Date.now() < until) {
    if (state.exited) throw new Error(`serwer zakończył się przy starcie (kod ${state.code})`);
    const response = await fetch(`${base}/api/info`).catch(() => null);
    if (response?.ok) return response.json();
    await wait(100);
  }
  throw new Error("serwer nie odpowiedział w 20 s");
}

async function expectOk(url, type) {
  const response = await fetch(url);
  const found = response.headers.get("content-type") || "";
  if (!response.ok || !found.includes(type)) throw new Error(`${new URL(url).pathname}: kod ${response.status}, ${found || "bez typu"}`);
  return response;
}

function liveHello(WebSocket, port) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, ["deck.v2"]);
    const timer = setTimeout(() => finish(new Error("brak powitania na żywo")), 5000);
    function finish(error) {
      clearTimeout(timer);
      socket.terminate();
      if (error) reject(error);
      else resolve();
    }
    socket.on("error", finish);
    socket.on("message", (data) => {
      if (JSON.parse(data.toString()).type === "hello") finish();
    });
  });
}

function sendBrokenFrame(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, "127.0.0.1");
    const key = Buffer.alloc(16, 7).toString("base64");
    socket.setTimeout(3000, () => socket.destroy());
    socket.on("error", () => {});
    socket.on("close", resolve);
    socket.once("data", () => socket.write(Buffer.from([0x81, 0x01, 0x41])));
    socket.write(`GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
  });
}

function loadPlatforms(node, dir) {
  const code = `const fs = require("fs"), path = require("path"); const dir = path.resolve("lib", "platform"); for (const f of fs.readdirSync(dir)) require(path.join(dir, f)); require(path.resolve("lib", "cli.js"));`;
  const result = spawnSync(node, ["-e", code], { cwd: dir, encoding: "utf8", windowsHide: true });
  if (result.status !== 0) throw new Error(`Test rozruchu: nie wczytują się moduły systemów\n${result.stderr}`);
}

async function withServer({ dir, node = process.execPath, env = {} }, work) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-smoke-"));
  for (const name of ["data", "roaming", "local"]) fs.mkdirSync(path.join(home, name));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const state = { exited: false, code: null, log: "" };
  const child = spawn(node, ["-e", LOCAL_ONLY], { cwd: dir, env: { ...isolatedEnv(dir, home, port), ...env }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const closed = new Promise((resolve) => {
    child.on("error", (err) => Object.assign(state, { exited: true, code: err.message }));
    child.on("close", (code) => resolve(Object.assign(state, { exited: true, code })));
  });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (state.log = (state.log + chunk).slice(-4000)));

  try {
    const info = await waitForInfo(base, state);
    return await work({ base, port, info, state, closed });
  } catch (err) {
    throw new Error(`Test rozruchu: ${err.message}\n${state.log}`);
  } finally {
    if (!state.exited) child.kill();
    await Promise.race([closed, wait(2000)]);
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

async function smoke({ dir, node }) {
  loadPlatforms(node || process.execPath, dir);
  const { version } = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  return withServer({ dir, node }, async ({ base, port, info, state, closed }) => {
    if (info.version !== version) throw new Error(`działa wersja ${info.version}, a powinna ${version}`);
    const config = await (await expectOk(`${base}/api/config`, "json")).json();
    if (!config.config?.pages?.length) throw new Error("brak stron w domyślnym configu");
    await expectOk(`${base}/`, "html");
    await expectOk(`${base}/js/main.js`, "javascript");
    await liveHello(require(require.resolve("ws", { paths: [dir, __dirname] })), port);
    await sendBrokenFrame(port);
    await wait(200);
    if (state.exited || !(await fetch(`${base}/api/info`).catch(() => null))?.ok) throw new Error("błędna wiadomość na żywo wyłączyła serwer");
    await fetch(`${base}/api/app/quit`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    await Promise.race([closed, wait(5000)]);
    if (!state.exited || state.code !== 0) throw new Error("serwer nie zamknął się czysto");
    return version;
  });
}

if (require.main === module) {
  const [dir = path.join(__dirname, ".."), node] = process.argv.slice(2);
  smoke({ dir: path.resolve(dir), node })
    .then((version) => console.log(`Deckly ${version} startuje, odpowiada i zamyka się czysto.`))
    .catch((err) => {
      console.error(err.message);
      process.exitCode = 1;
    });
}

module.exports = { smoke, withServer };
