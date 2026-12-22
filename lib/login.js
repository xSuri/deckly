"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { tr, N } = require("./i18n");

const ROOT = path.join(__dirname, "..");
const RESTART_CODE = 75;
const LABEL = "io.github.xsuri.deckly";
const turnedOff = (text) => String(text).split("\n").some((line) => [`"${LABEL}" => true`, `"${LABEL}" => disabled`].includes(line.trim()));
const UNIT = "deckly.service";
const ENTRY = "deckly.desktop";
const DESCRIPTION = N("Deckly, panel sterowania komputerem z telefonu");
const KEEP_ENV = ["APP_HOST_MODE", "APP_HOST_DATA", "DECK_CONFIG", "PORT", "HTTPS_PORT"];

const isFile = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

function writeFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text, "utf8");
  fs.renameSync(tmp, file);
}

const exec = (file, args, timeout = 8000) => new Promise((resolve) => execFile(file, args, { timeout }, (err, out, errOut) => resolve({ ok: !err, out: String(out || ""), err: String(errOut || err?.message || "").trim() })));

const unitQuote = (s) => `"${String(s).replace(/(["\\])/g, "\\$1").replace(/%/g, "%%").replace(/\$/g, "$$$$")}"`;
const entryQuote = (s) => `"${String(s).replace(/(["\\`$])/g, "\\$1").replace(/%/g, "%%")}"`;
const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function stableRoot(root, env = process.env) {
  if (env.APP_HOST_MODE !== "installed" || !env.APP_HOST_DATA) return root;
  const link = path.join(env.APP_HOST_DATA, "app", "current");
  try {
    return path.dirname(fs.realpathSync(link)) === path.dirname(fs.realpathSync(root)) ? link : root;
  } catch {
    return root;
  }
}

function stableNode(env = process.env) {
  const own = env.APP_HOST_MODE === "installed" && env.APP_HOST_DATA ? path.join(env.APP_HOST_DATA, "runtime", "bin", "node") : "";
  return own && isFile(own) ? own : process.execPath;
}

function keptEnv(env) {
  return KEEP_ENV.filter((k) => env[k]).map((k) => [k, env[k]]);
}

function unitText({ node, root, env = {} }) {
  return [
    "[Unit]",
    `Description=${tr(DESCRIPTION)}`,
    "After=network.target",
    "",
    "[Service]",
    `ExecStart=${unitQuote(node)} ${unitQuote(path.posix.join(root, "server.js"))}`,
    `WorkingDirectory=${String(root).replace(/%/g, "%%")}`,
    "Environment=DECKLY_SERVICE=1",
    ...keptEnv(env).map(([k, v]) => `Environment=${unitQuote(`${k}=${v}`)}`),
    "Restart=on-failure",
    "RestartSec=2",
    `RestartForceExitStatus=${RESTART_CODE}`,
    "KillMode=process",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
}

function entryText({ node, root, env = {}, args = ["open"], hidden = false }) {
  const vars = keptEnv(env).map(([k, v]) => `${k}=${v}`);
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Deckly",
    `Comment=${tr(DESCRIPTION)}`,
    `Exec=${vars.length ? "env " : ""}${[...vars, node, path.posix.join(root, "bin", "deckly.js"), ...args].map(entryQuote).join(" ")}`,
    `Icon=${path.posix.join(root, "public", "icons", "icon-512.png")}`,
    "Terminal=false",
    "Categories=Utility;",
    ...(hidden ? ["NoDisplay=true", "X-GNOME-Autostart-enabled=true"] : ["StartupWMClass=deckly"]),
    "",
  ].join("\n");
}

function plistText({ node, root, env = {}, logDir }) {
  const vars = [["DECKLY_SERVICE", "1"], ["PATH", "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"], ...keptEnv(env)];
  const log = xml(path.posix.join(logDir, "deckly.log"));
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${xml(node)}</string><string>${xml(path.posix.join(root, "server.js"))}</string></array>
  <key>WorkingDirectory</key><string>${xml(root)}</string>
  <key>EnvironmentVariables</key>
  <dict>${vars.map(([k, v]) => `<key>${xml(k)}</key><string>${xml(v)}</string>`).join("")}</dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ProcessType</key><string>Interactive</string>
  <key>AbandonProcessGroup</key><true/>
  <key>StandardOutPath</key><string>${log}</string>
  <key>StandardErrorPath</key><string>${log}</string>
</dict>
</plist>
`;
}

class LinuxLogin {
  constructor({ env = process.env, node = stableNode(env), root = stableRoot(ROOT, env), run = exec } = {}) {
    Object.assign(this, { env, node, root, run });
    const home = env.HOME || os.homedir();
    const config = env.XDG_CONFIG_HOME || path.posix.join(home, ".config");
    const data = env.XDG_DATA_HOME || path.posix.join(home, ".local", "share");
    this.unit = path.posix.join(config, "systemd", "user", UNIT);
    this.entry = path.posix.join(config, "autostart", ENTRY);
    this.menu = path.posix.join(data, "applications", ENTRY);
  }

  program() {
    return { node: this.node, root: this.root, env: this.env };
  }

  async hasSystemd() {
    this.systemd ??= this.run("systemctl", ["--user", "show-environment"], 3000).then((r) => r.ok);
    return this.systemd;
  }

  async writeUnit() {
    writeFile(this.unit, unitText(this.program()));
    await this.run("systemctl", ["--user", "daemon-reload"]);
  }

  async status() {
    const on = isFile(this.unit) && (await this.hasSystemd()) ? (await this.run("systemctl", ["--user", "is-enabled", UNIT])).out.trim() === "enabled" : false;
    return { autostart: on || isFile(this.entry), desktop: false, startmenu: isFile(this.menu) };
  }

  async setAutostart(on) {
    if (await this.hasSystemd()) {
      if (on || isFile(this.unit)) await this.writeUnit();
      const r = on || isFile(this.unit) ? await this.run("systemctl", ["--user", on ? "enable" : "disable", UNIT]) : { ok: true };
      if (!r.ok) throw new Error(r.err);
      fs.rmSync(this.entry, { force: true });
    } else if (on) writeFile(this.entry, entryText({ ...this.program(), args: ["start"], hidden: true }));
    else fs.rmSync(this.entry, { force: true });
    return this.status();
  }

  async setStartMenu(on) {
    if (on) writeFile(this.menu, entryText(this.program()));
    else fs.rmSync(this.menu, { force: true });
    return this.status();
  }

  async refresh() {
    let n = 0;
    const fresh = (file, text) => {
      if (!isFile(file) || fs.readFileSync(file, "utf8") === text) return false;
      writeFile(file, text);
      n++;
      return true;
    };
    if (fresh(this.unit, unitText(this.program()))) await this.run("systemctl", ["--user", "daemon-reload"]);
    fresh(this.menu, entryText(this.program()));
    fresh(this.entry, entryText({ ...this.program(), args: ["start"], hidden: true }));
    return n;
  }

  async startService() {
    if (!(await this.hasSystemd())) return false;
    await this.writeUnit();
    return (await this.run("systemctl", ["--user", "start", UNIT])).ok;
  }

  async stopService() {
    if (!isFile(this.unit) || !(await this.hasSystemd())) return false;
    const state = (await this.run("systemctl", ["--user", "is-active", UNIT])).out.trim();
    if (!["active", "activating", "reloading"].includes(state)) return false;
    return (await this.run("systemctl", ["--user", "stop", UNIT])).ok;
  }

  async journal() {
    return isFile(this.unit) && (await this.hasSystemd()) ? ["journalctl", "--user", "-u", UNIT, "-n", "100", "--no-pager", "-o", "cat"] : null;
  }

  async remove() {
    if (await this.hasSystemd()) await this.run("systemctl", ["--user", "disable", "--now", UNIT]);
    for (const f of [this.unit, this.entry, this.menu]) fs.rmSync(f, { force: true });
    if (await this.hasSystemd()) await this.run("systemctl", ["--user", "daemon-reload"]);
  }
}

class MacLogin {
  constructor({ env = process.env, node = stableNode(env), root = stableRoot(ROOT, env), run = exec, uid = process.getuid?.() ?? 501 } = {}) {
    Object.assign(this, { env, node, root, run });
    const home = env.HOME || os.homedir();
    this.domain = `gui/${uid}`;
    this.plist = path.posix.join(home, "Library", "LaunchAgents", `${LABEL}.plist`);
    this.logDir = path.posix.join(home, "Library", "Logs", "Deckly");
    this.logFile = path.posix.join(this.logDir, "deckly.log");
  }

  text() {
    return plistText({ node: this.node, root: this.root, env: this.env, logDir: this.logDir });
  }

  write() {
    fs.mkdirSync(this.logDir, { recursive: true });
    writeFile(this.plist, this.text());
  }

  async status() {
    const off = isFile(this.plist) && turnedOff((await this.run("/bin/launchctl", ["print-disabled", this.domain])).out);
    return { autostart: isFile(this.plist) && !off, desktop: false, startmenu: false };
  }

  async setAutostart(on) {
    if (on) this.write();
    if (on || isFile(this.plist)) await this.run("/bin/launchctl", [on ? "enable" : "disable", `${this.domain}/${LABEL}`]);
    return this.status();
  }

  async setStartMenu() {
    return this.status();
  }

  async refresh() {
    if (!isFile(this.plist) || fs.readFileSync(this.plist, "utf8") === this.text()) return 0;
    this.write();
    return 1;
  }

  async startService() {
    const was = await this.status();
    this.write();
    await this.run("/bin/launchctl", ["enable", `${this.domain}/${LABEL}`]);
    await this.run("/bin/launchctl", ["bootstrap", this.domain, this.plist]);
    const r = await this.run("/bin/launchctl", ["kickstart", `${this.domain}/${LABEL}`]);
    if (!was.autostart) await this.run("/bin/launchctl", ["disable", `${this.domain}/${LABEL}`]);
    return r.ok || (await this.run("/bin/launchctl", ["print", `${this.domain}/${LABEL}`])).ok;
  }

  async stopService() {
    return (await this.run("/bin/launchctl", ["bootout", `${this.domain}/${LABEL}`])).ok;
  }

  async journal() {
    return null;
  }

  async remove() {
    await this.stopService();
    fs.rmSync(this.plist, { force: true });
  }
}

const createLogin = (opts = {}) => (process.platform === "darwin" ? new MacLogin(opts) : new LinuxLogin(opts));

module.exports = { createLogin, LinuxLogin, MacLogin, unitText, entryText, plistText, stableRoot, stableNode, RESTART_CODE, UNIT, LABEL };
