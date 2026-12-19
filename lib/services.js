"use strict";

const { tr } = require("./i18n");

const POLL_MS = 5000;

const SERVICE_DEFS = {
  postgres: {
    label: "PostgreSQL",
    admin: { start: "pg-start", stop: "pg-stop", restart: "pg-restart" },
    read: `$s = @(Get-Service -Name 'postgresql*' -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^postgresql(-x64)?-\\d{1,3}$' } | Sort-Object { [int]($_.Name -replace '^.*-', '') } -Descending)
if ($s.Count) { 'postgres=' + $s[0].Status } else { 'postgres=missing' }`,
  },
};
const SERVICE_NAMES = Object.keys(SERVICE_DEFS);

function parseStates(raw) {
  const out = {};
  for (const line of String(raw || "").split(/\r?\n/)) {
    const m = /^([a-z]+)=(\w+)$/.exec(line.trim());
    if (!m || !SERVICE_DEFS[m[1]]) continue;
    const s = m[2].toLowerCase();
    out[m[1]] = s === "running" ? "running" : s === "stopped" ? "stopped" : /pending$/.test(s) ? "pending" : "missing";
  }
  return out;
}

class ServiceStates {
  constructor({ aux, broadcast, hasClients, wanted }) {
    this.aux = aux;
    this.broadcast = broadcast;
    this.hasClients = hasClients;
    this.wanted = wanted;
    this.states = {};
    this.busy = false;
    this.timer = null;
  }

  start() {
    this.timer = setInterval(() => this.poll(), POLL_MS);
    this.timer.unref?.();
  }

  snapshot() {
    return { ...this.states };
  }

  async poll({ force = false } = {}) {
    const names = (this.wanted() || []).filter((n) => SERVICE_DEFS[n]);
    if (!names.length || (!force && !this.hasClients()) || this.busy) return this.states;
    this.busy = true;
    try {
      const raw = await this.aux.run(names.map((n) => SERVICE_DEFS[n].read).join("\n"), 8000);
      const next = { ...this.states, ...parseStates(raw) };
      if (JSON.stringify(next) !== JSON.stringify(this.states)) {
        this.states = next;
        this.broadcast({ type: "services", states: next });
      }
    } catch {
    } finally {
      this.busy = false;
    }
    return this.states;
  }

  mark(name, s) {
    if (!SERVICE_DEFS[name]) return;
    this.states = { ...this.states, [name]: s };
    this.broadcast({ type: "services", states: this.states });
  }
}

async function runService(action, { services, admin }) {
  const def = SERVICE_DEFS[action.name];
  if (!def) throw new Error(tr("Nieznana usługa"));
  if (!admin) throw new Error(tr("Ta akcja działa w trybie administratora"));
  let op = action.op || "toggle";
  if (op === "toggle") {
    const st = (await services?.poll({ force: true }))?.[action.name];
    if (st === "missing") throw new Error(tr`${def.label} nie jest zainstalowany`);
    op = st === "running" ? "stop" : "start";
  }
  services?.mark(action.name, "pending");
  try {
    return await admin.service(def.admin[op]);
  } finally {
    setTimeout(() => services?.poll({ force: true }), 300);
  }
}

module.exports = { ServiceStates, SERVICE_DEFS, SERVICE_NAMES, parseStates, runService };
