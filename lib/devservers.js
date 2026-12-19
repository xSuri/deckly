"use strict";

const path = require("path");
const { tr } = require("./i18n");

const CACHE_MS = 2500;
const SERVICE_PROCS = new Set(["postgres", "mysqld", "mariadbd", "redis-server", "memurai", "mongod"]);
const RELAY_PROCS = new Set(["wslrelay", "com.docker.backend"]);
const DEV_PROCS = new Set([
  "node", "deno", "bun", "python", "pythonw", "py", "php", "ruby", "java", "javaw", "dotnet",
  "hugo", "caddy", "nginx", "httpd", "uvicorn", "gunicorn", "flask",
  ...RELAY_PROCS, ...SERVICE_PROCS,
]);
const NO_STOP = new Set([...RELAY_PROCS, ...SERVICE_PROCS]);
const NICE_NAMES = {
  wslrelay: "WSL", "com.docker.backend": "Docker",
  postgres: "PostgreSQL", mysqld: "MySQL", mariadbd: "MariaDB", "redis-server": "Redis", memurai: "Redis", mongod: "MongoDB",
};
const SCRIPT_EXT = /\.(c?m?js|ts|mts|cts|py|rb|php|jar|dll)$/i;
const GENERIC_DIRS = new Set(["bin", "src", "scripts", "dist", "build", "server", "lib", "out", ".bin", "app", "cli"]);

function parseNetstat(text) {
  const out = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = /^\s*TCP\s+(\S+):(\d+)\s+(\S+)\s+\S+\s+(\d+)\s*$/i.exec(line);
    if (!m) continue;
    const remote = m[3];
    if (remote !== "0.0.0.0:0" && remote !== "[::]:0" && remote !== "*:*") continue;
    const port = Number(m[2]);
    const pid = Number(m[4]);
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(pid) || pid <= 4) continue;
    out.push({ addr: m[1], port, pid });
  }
  return out;
}

function splitArgs(cmd) {
  const args = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(String(cmd || "")))) args.push(m[1] ?? m[2]);
  return args;
}

function projectLabel(cmd) {
  const args = splitArgs(cmd).slice(1);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-m" && args[i + 1] && /^[\w.]+$/.test(args[i + 1])) return args[i + 1];
    if (!/[\\/]/.test(a)) continue;
    const parts = a.split(/[\\/]+/).filter(Boolean);
    const nm = parts.findIndex((p) => p.toLowerCase() === "node_modules");
    if (nm > 0) {
      const global = /[\\/]appdata[\\/]/i.test(a) || ["npm", "pnpm", "yarn", "global", "lib"].includes(parts[nm - 1].toLowerCase());
      if (global && parts[nm + 1]) return parts[nm + 1].startsWith("@") && parts[nm + 2] ? parts[nm + 2] : parts[nm + 1];
      return parts[nm - 1];
    }
    if (SCRIPT_EXT.test(a) && parts.length >= 2) {
      let j = parts.length - 2;
      while (j > 0 && GENERIC_DIRS.has(parts[j].toLowerCase())) j -= 1;
      const dir = parts[j];
      if (dir && !/:$/.test(dir)) return dir;
    }
  }
  return null;
}

function buildList(sockets, procs, { exclude = new Set(), ownPort = 0 } = {}) {
  const byKey = new Map();
  for (const s of sockets) {
    const p = procs.get(s.pid);
    if (!p || !DEV_PROCS.has(p.name) || exclude.has(s.pid) || s.port === ownPort || s.port < 1024) continue;
    const key = `${s.pid}:${s.port}`;
    const lan = s.addr === "0.0.0.0" || s.addr === "[::]";
    const cur = byKey.get(key);
    if (cur) cur.lan = cur.lan || lan;
    else {
      const svc = SERVICE_PROCS.has(p.name);
      byKey.set(key, { pid: s.pid, port: s.port, app: NICE_NAMES[p.name] || p.name, label: (svc ? null : p.label) || NICE_NAMES[p.name] || p.name, lan, started: p.started || 0, canStop: !NO_STOP.has(p.name), ...(svc ? { kind: "service" } : {}) });
    }
  }
  return [...byKey.values()].sort((a, b) => (a.kind === "service") - (b.kind === "service") || a.port - b.port);
}

const SCAN = `$n = @(netstat.exe -ano -p TCP) + @(netstat.exe -ano -p TCPv6)
$n -join "\`n"
'@@PROC@@'
Get-Process | ForEach-Object { "$($_.Id)\`t$($_.ProcessName)" }`;

class DevServers {
  constructor({ aux, ownPort = 0, ownPid = process.pid }) {
    this.aux = aux;
    this.ownPort = ownPort;
    this.ownPid = ownPid;
    this.cache = null;
    this.cacheAt = 0;
    this.pending = null;
    this.info = new Map();
  }

  async scan() {
    const raw = String(await this.aux.run(SCAN, 8000));
    const [net, list] = raw.split("@@PROC@@");
    const sockets = parseNetstat(net);
    const names = new Map();
    for (const line of String(list || "").split(/\r?\n/)) {
      const [id, name] = line.split("\t");
      if (/^\d+$/.test(id || "") && name) names.set(Number(id), name.trim().toLowerCase());
    }
    const fresh = [...new Set(sockets.map((s) => s.pid))].filter((pid) => DEV_PROCS.has(names.get(pid)) && this.info.get(pid)?.name !== names.get(pid));
    if (fresh.length) {
      const filter = fresh.slice(0, 40).map((pid) => `ProcessId=${Number(pid)}`).join(" OR ");
      const out = String(
        await this.aux.run(
          `Get-CimInstance Win32_Process -Filter '${filter}' | ForEach-Object { $t = 0; if ($_.CreationDate) { $t = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() }; "$($_.ProcessId)\`t$t\`t$($_.CommandLine -replace '[\\r\\n\\t]', ' ')" }`,
          8000
        )
      );
      for (const line of out.split(/\r?\n/)) {
        const [id, started, ...rest] = line.split("\t");
        const pid = Number(id);
        if (!Number.isInteger(pid) || !names.has(pid)) continue;
        this.info.set(pid, { name: names.get(pid), label: projectLabel(rest.join("\t")), started: Number(started) || 0 });
      }
      for (const pid of fresh) if (!this.info.has(pid)) this.info.set(pid, { name: names.get(pid), label: null, started: 0 });
    }
    for (const pid of [...this.info.keys()]) if (names.get(pid) !== this.info.get(pid).name) this.info.delete(pid);
    const procs = new Map();
    for (const [pid, name] of names) procs.set(pid, { name, ...(this.info.get(pid)?.name === name ? this.info.get(pid) : {}) });
    return buildList(sockets, procs, { exclude: new Set([this.ownPid]), ownPort: this.ownPort });
  }

  async list({ fresh = false } = {}) {
    if (!fresh && this.cache && Date.now() - this.cacheAt < CACHE_MS) return this.cache;
    if (fresh && this.pending) await this.pending.catch(() => {});
    if (!this.pending) {
      this.pending = this.scan()
        .then((list) => {
          this.cache = list;
          this.cacheAt = Date.now();
          return list;
        })
        .finally(() => (this.pending = null));
    }
    return this.pending;
  }

  async stop(pid, port) {
    pid = Number(pid);
    port = Number(port);
    if (!Number.isInteger(pid) || !Number.isInteger(port)) throw Object.assign(new Error(tr("Nieprawidłowy serwer")), { status: 400 });
    const list = await this.list({ fresh: true });
    const s = list.find((x) => x.pid === pid && x.port === port);
    if (!s) throw Object.assign(new Error(tr("Ten serwer już nie działa")), { status: 404 });
    if (!s.canStop) {
      const why = s.kind === "service" ? tr("Bazę danych włączysz i wyłączysz przyciskiem usługi") : tr("Docker i WSL zatrzymasz w ich własnych programach");
      throw Object.assign(new Error(why), { status: 403 });
    }
    await this.aux.run(`taskkill.exe /PID ${pid} /T /F 2>&1 | Out-Null; 'ok'`, 10000);
    this.cache = null;
    await new Promise((r) => setTimeout(r, 400));
    const after = await this.list({ fresh: true });
    if (after.some((x) => x.pid === pid && x.port === port)) {
      throw Object.assign(new Error(tr("Nie udało się zatrzymać. Ten program działa jako administrator")), { status: 409 });
    }
    return s;
  }
}

module.exports = { DevServers, parseNetstat, projectLabel, buildList };
