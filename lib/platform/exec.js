"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { tr } = require("../i18n");

const MAX_OUT = 4 * 1024 * 1024;
const EXTRA_DIRS = ["/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin", "/opt/homebrew/bin", "/snap/bin", "/var/lib/flatpak/exports/bin"];

function readText(file, fallback = "") {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return fallback;
  }
}

const readLine = (file) => readText(file).trim();

function listDir(dir) {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

const isFile = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

function isExecutable(p) {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function searchDirs(env = process.env) {
  const dirs = String(env.PATH || "").split(":").filter((d) => d.startsWith("/"));
  const home = env.HOME || os.homedir();
  return [...new Set([...dirs, path.posix.join(home, ".local/bin"), ...EXTRA_DIRS])];
}

function createFinder({ env = process.env, has = isExecutable, ttl = 60000, now = Date.now } = {}) {
  const seen = new Map();
  return function which(name) {
    const hit = seen.get(name);
    if (hit && (hit.file || now() - hit.at < ttl)) return hit.file;
    let file = "";
    if (name.includes("/")) file = has(name) ? name : "";
    else if (/^[\w.+-]{1,80}$/.test(name)) file = searchDirs(env).map((d) => `${d}/${name}`).find((p) => has(p)) || "";
    seen.set(name, { file, at: now() });
    return file;
  };
}

function run(file, args = [], { timeout = 5000, input = null, env = process.env, cwd, raw = false, ok = [0], group = false } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(file, args, { env, cwd, stdio: [input === null ? "ignore" : "pipe", "pipe", "pipe"], windowsHide: true, detached: group });
    } catch (err) {
      reject(err);
      return;
    }
    const out = [];
    let size = 0;
    let errText = "";
    let done = false;
    const finish = (fn, v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn(v);
    };
    const timer = setTimeout(() => {
      try {
        if (group) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
      }
      finish(reject, Object.assign(new Error(tr`Przekroczono limit czasu polecenia (${Math.round(timeout / 1000)} s)`), { code: "TIMEOUT" }));
    }, timeout);
    child.stdout.on("data", (d) => {
      size += d.length;
      if (size <= MAX_OUT) out.push(d);
    });
    child.stderr.on("data", (d) => {
      if (errText.length < 4000) errText += d.toString("utf8");
    });
    child.on("error", (err) => finish(reject, err));
    child.on("close", (code) => {
      const buf = Buffer.concat(out);
      if (ok === "any" || ok.includes(code)) finish(resolve, raw ? buf : buf.toString("utf8"));
      else finish(reject, Object.assign(new Error(errText.trim().split("\n").pop().slice(0, 300) || tr`Polecenie zakończyło się błędem ${code}`), { exitCode: code, stdout: buf.toString("utf8") }));
    });
    if (input !== null) {
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    }
  });
}

function launch(file, args = [], { env = process.env, cwd = os.homedir(), watch = 0, input = null, spawnFn = spawn } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawnFn(file, args, { env, cwd, detached: true, stdio: [input === null ? "ignore" : "pipe", "ignore", "ignore"] });
    if (input !== null) {
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    }
    let timer = null;
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      if (!watch) resolve(true);
      else timer = setTimeout(() => resolve(true), watch);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      if (watch && code) reject(Object.assign(new Error(tr("Nie udało się uruchomić programu")), { exitCode: code }));
      else resolve(true);
    });
  });
}

function splitCommand(text) {
  const out = [];
  let cur = "";
  let open = false;
  let quote = "";
  const s = String(text || "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = "";
      else if (c === "\\" && quote === '"' && /["\\$`]/.test(s[i + 1] || "")) cur += s[++i];
      else cur += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      open = true;
    } else if (c === "\\" && i + 1 < s.length) {
      cur += s[++i];
      open = true;
    } else if (/\s/.test(c)) {
      if (open) out.push(cur);
      cur = "";
      open = false;
    } else {
      cur += c;
      open = true;
    }
  }
  if (open) out.push(cur);
  return out;
}

function startTask(shell, { command, dir = "" }, env = process.env) {
  const cwd = dir ? expandPath(dir, env) : os.homedir();
  if (!isDir(cwd)) throw Object.assign(new Error(`${tr("Nie ma folderu:")} ${cwd}`), { status: 400 });
  const child = spawn(shell, ["-lc", command], { cwd, env: { ...env, NO_COLOR: "1" }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  const signal = (name) => {
    try {
      process.kill(-child.pid, name);
    } catch {
    }
  };
  return {
    child,
    kill: () => {
      if (!child.pid) return;
      signal("SIGTERM");
      setTimeout(() => signal("SIGKILL"), 2000).unref();
    },
  };
}

function expandPath(p, env = process.env) {
  const home = env.HOME || os.homedir();
  return String(p || "")
    .replace(/^~(?=\/|$)/, home)
    .replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (all, name) => (typeof env[name] === "string" ? env[name] : all));
}

const IMAGE_TYPES = [
  ["image/png", (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47],
  ["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ["image/webp", (b) => b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP"],
  ["image/gif", (b) => b.toString("latin1", 0, 4) === "GIF8"],
  ["image/svg+xml", (b) => /^\uFEFF?\s*(<\?xml|<!--|<!DOCTYPE svg|<svg)/i.test(b.toString("utf8", 0, 200)) && /<svg[\s>]/i.test(b.toString("utf8", 0, 4000))],
];

function imageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return "";
  return IMAGE_TYPES.find(([, test]) => test(buf))?.[0] || "";
}

const ART_MAX = 1.1 * 1024 * 1024;
const PRIVATE_HOST = /^(localhost|.*\.local|.*\.lan|\[.*\]|\d+\.\d+\.\d+\.\d+)$/i;

function toDataUrl(buf) {
  const type = imageType(buf);
  return type && type !== "image/svg+xml" && buf.length <= ART_MAX ? `data:${type};base64,${buf.toString("base64")}` : "";
}

async function readArtUrl(url, { fetchImpl = fetch, read = (p) => fs.promises.readFile(p) } = {}) {
  const s = String(url || "");
  if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s)) return s.length <= ART_MAX * 1.4 ? s : "";
  let u;
  try {
    u = new URL(s);
  } catch {
    return "";
  }
  if (u.protocol === "file:") return toDataUrl(await read(decodeURIComponent(u.pathname)));
  if (u.protocol !== "https:" || u.port || PRIVATE_HOST.test(u.hostname)) return "";
  const res = await fetchImpl(u.href, { signal: AbortSignal.timeout(5000), redirect: "error" });
  if (!res.ok || Number(res.headers.get("content-length")) > ART_MAX) return "";
  return toDataUrl(Buffer.from(await res.arrayBuffer()));
}

module.exports = {
  run, launch, startTask, createFinder, splitCommand, expandPath, imageType, readArtUrl,
  readText, readLine, listDir, isFile, isDir, isExecutable,
};
