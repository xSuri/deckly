"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { createLogin } = require("./login");

const ROOT = path.join(__dirname, "..");

const TAIL_BYTES = 256 * 1024;
const MAX_LINES = 40;
const MAX_LINE = 240;
const JOURNAL_MS = 4000;
const KEEP = /\[program\]|^\s+at |\b\w*Error\b|\b(?:cause|code|errno|syscall|status):|nie udało|błąd|nieobsłużony|zajmuje inny|przekroczono|could not|couldn't|cannot|failed|unhandled|timed out|is used by|konnte|fehler|unbehandelt|nicht möglich/i;
const INSIDE_NODE = /^\s+at (?:.*\()?node:/;
const STAMP = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d+)? /;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const anySlash = (p) => escapeRe(p).replace(/\\\\|\//g, "[\\\\/]+");
const REST = "(?:[^\\\\/:*?\"'<>|\\r\\n]+[\\\\/]+)*[^\\\\/:*?\"'<>|\\s()]*";
const WIN_PATH = new RegExp(`(?<![A-Za-z])(?:file:\\/+)?[A-Za-z]:[\\\\/]+${REST}`, "g");
const UNIX_PATH = new RegExp(`(?<![\\w.:/<])(?:file:\\/\\/)?\\/(?:home|Users|root|mnt|media|opt|srv|tmp|var|run|data|Volumes|private)\\/+${REST}`, "g");
const NET_PATH = /\\\\[^\\\s"'<>|]+\\[^\s"'<>|]*/g;
const LOCAL_NAME = /\b[\w-]+\.(?:local|lan|home|internal|localdomain|fritz\.box)\b/gi;
const COLONS = /(?<![\w:])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?:%\w+)?(?![\w:])/gi;
const isAddress = (s) => s.length > 2 && (s.includes("::") || s.split(":").length > 5);
const isIp4 = (s) => s.split(":")[0].split(".").every((n) => Number(n) < 256);
const isKey = (s) => /\d/.test(s) && /[A-Za-z]/.test(s);

function redactor({ root = ROOT, home = os.homedir(), names = [] } = {}) {
  const inRoot = new RegExp(`(?:file:\\/+)?${anySlash(root)}[\\\\/]+`, "gi");
  const inHome = home && home.length > 3 ? new RegExp(`${anySlash(home)}(?:[\\\\/]+${REST})?(?![\\w-])`, "gi") : null;
  const words = [...new Set(names.map((n) => String(n || "").trim()).filter((n) => n.length > 1))].sort((a, b) => b.length - a.length);
  const inNames = words.length ? new RegExp(`(?<![\\p{L}\\p{N}_])(?:${words.map(escapeRe).join("|")})(?![\\p{L}\\p{N}_])`, "giu") : null;
  return (text) => {
    let s = String(text).replace(inRoot, "");
    if (inHome) s = s.replace(inHome, "<path>");
    s = s
      .replace(/\b(?:https?|wss?):\/\/[^\s)"'<>]+/gi, "<address>")
      .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "<email>")
      .replace(NET_PATH, "<path>")
      .replace(WIN_PATH, "<path>")
      .replace(UNIX_PATH, "<path>")
      .replace(/\b(?:[0-9a-f]{2}[-:]){5}[0-9a-f]{2}\b/gi, "<address>")
      .replace(COLONS, (m) => (isAddress(m) ? "<address>" : m))
      .replace(/(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?![\d.]*\d)/g, (m) => (isIp4(m) ? "<address>" : m))
      .replace(LOCAL_NAME, "<name>")
      .replace(/„[^”"\n]*[”"]|“[^”\n]*”|"[^"\n]*"|«[^»\n]*»/g, '"…"')
      .replace(/\bPIN\b(\D{0,12})\d{4,12}\b/gi, "PIN$1<hidden>")
      .replace(/(?<![\w-])[A-Za-z0-9_-]{24,}(?![\w-])/g, (m) => (isKey(m) ? "<key>" : m));
    return inNames ? s.replace(inNames, "<name>") : s;
  };
}

function pickLines(text, redact) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const stamp = STAMP.exec(raw)?.[0] || "";
    const body = raw.slice(stamp.length).trimEnd();
    if (!body.trim() || !KEEP.test(body) || INSIDE_NODE.test(body)) continue;
    const clean = redact(body).trimStart().slice(0, MAX_LINE);
    const same = out.findIndex((l) => l.text === clean);
    const count = same < 0 ? 1 : out.splice(same, 1)[0].count + 1;
    out.push({ at: stamp.trim(), text: clean, count });
  }
  return out.slice(-MAX_LINES).map((l) => `${l.at ? `${l.at} ` : ""}${l.text}${l.count > 1 ? ` (x${l.count})` : ""}`);
}

function readTail(file, max = TAIL_BYTES) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const { size } = fs.fstatSync(fd);
    const buf = Buffer.alloc(Math.min(size, max));
    fs.readSync(fd, buf, 0, buf.length, size - buf.length);
    const text = buf.toString("utf8");
    return size > max ? text.slice(text.indexOf("\n") + 1) : text;
  } catch {
    return "";
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function newestLog(files) {
  const at = (f) => {
    try {
      return fs.statSync(f).mtimeMs;
    } catch {
      return 0;
    }
  };
  return files.filter((f) => f && at(f)).sort((a, b) => at(b) - at(a))[0] || "";
}

const runText = (cmd, args) =>
  new Promise((resolve) => execFile(cmd, args, { timeout: JOURNAL_MS, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, out) => resolve(err ? "" : String(out))));

async function readLog({ dir, login = null, run = runText }) {
  const journal = await login?.journal().catch(() => null);
  if (journal) return run(journal[0], journal.slice(1));
  const file = newestLog([path.join(dir, "logs", "app.log"), path.join(dir, "logs", "deckly.log"), login?.logFile]);
  return file ? readTail(file) : "";
}

const serviceLog = ({ dir, tray = false }) => readLog({ dir, login: tray || process.platform === "win32" ? null : createLogin() });

function systemName({ platform = process.platform, env = process.env, release = "/etc/os-release" } = {}) {
  if (platform === "win32") return `${os.version()} ${os.release()}`;
  if (platform === "darwin") return `macOS (Darwin ${os.release()})`;
  let name = "Linux";
  try {
    name = /^PRETTY_NAME="?([^"\n]+)/m.exec(fs.readFileSync(release, "utf8"))?.[1] || name;
  } catch {
  }
  const desk = String(env.XDG_CURRENT_DESKTOP || "").replace(/[^\w:. -]/g, "").slice(0, 40);
  return [name, `kernel ${os.release()}`, desk].filter(Boolean).join(", ");
}

function userName() {
  try {
    return os.userInfo().username;
  } catch {
    return "";
  }
}

const list = (items) => items.join(", ") || "none";

function report({ version, mode, system, lang, counts, pin, can, features, needs, log, redact }) {
  const keys = Object.keys(can).filter((k) => typeof can[k] === "boolean").sort();
  const missing = (needs.items || []).filter((i) => !i.ok).map((i) => (i.why ? `${i.id} (${i.why})` : i.id));
  const lines = pickLines(log, redact);
  return [
    `Deckly ${version}, ${mode}`,
    `System: ${redact(system)}, ${process.arch}`,
    `Node.js: ${process.version}`,
    ...(needs.session ? [`Session: ${needs.session}`] : []),
    `Panel: ${counts.pages} pages, ${counts.buttons} buttons, ${counts.schedules} automations, ${counts.clients} connected devices, language ${lang}`,
    `PIN: ${pin ? "set" : "not set, works only on this computer"}`,
    `Fast actions: ${features.worker ? "yes" : "no"}, now playing: ${features.media ? "yes" : "no"}, graphics readings: ${features.gpu ? "yes" : "no"}`,
    `Works here: ${list(keys.filter((k) => can[k]))}`,
    `Not available: ${list(keys.filter((k) => !can[k]))}`,
    ...(needs.items?.length ? [`Missing tools: ${list(missing)}`] : []),
    "",
    "Recent errors:",
    ...(lines.length ? lines : ["none"]),
  ].join("\n");
}

module.exports = { redactor, pickLines, readTail, readLog, serviceLog, systemName, userName, report };
