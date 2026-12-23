"use strict";

const { StringDecoder } = require("string_decoder");
const { tr } = require("./i18n");

const MAX_RUNNING = 6;
const MAX_KEPT = 40;
const MAX_LINES = 400;
const MAX_LINE = 500;
const LIMIT_MS = 60 * 60e3;
const DRAIN_MS = 1500;
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;
const MAX_XML = 256 * 1024;
const PS_NOISE = /^\s*(\+|At line:|\+ CategoryInfo|\+ FullyQualifiedErrorId|$)/;
const XML = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

const clean = (raw) => raw.replace(ANSI, "").replace(/\r+$/, "").split("\r").pop().replace(CONTROL, "").slice(0, MAX_LINE);

const refuse = (message, status) => Object.assign(new Error(message), { status });

function psErrors(xml) {
  return [...xml.matchAll(/<S S="Error">([^<]*)(?:<\/S>|$)/g)]
    .map((m) => m[1].replace(/&(lt|gt|amp|quot|apos);/g, (all, name) => XML[name]).replace(/_x([0-9A-F]{4})_/g, (all, hex) => String.fromCharCode(parseInt(hex, 16))))
    .join("")
    .split(/\r?\n/)
    .map((line) => line.replace(/^\$global:DeckOk = \$\? : /, ""))
    .filter((line) => !PS_NOISE.test(line));
}

class Output {
  constructor() {
    this.lines = [];
    this.cut = false;
    this.rest = { out: "", err: "" };
    this.decoders = { out: new StringDecoder("utf8"), err: new StringDecoder("utf8") };
  }

  add(from, chunk) {
    const parts = (this.rest[from] + this.decoders[from].write(chunk)).split("\n");
    const rest = parts.pop();
    this.rest[from] = rest.startsWith("<Objs ") ? rest.slice(0, MAX_XML) : rest.slice(-MAX_LINE * 4);
    for (const line of parts) this.take(line);
  }

  take(line) {
    if (line.startsWith("#< CLIXML")) return;
    if (line.startsWith("<Objs ")) for (const text of psErrors(line)) this.push(text);
    else this.push(line);
  }

  now() {
    const tail = [this.rest.out, this.rest.err].filter((r) => r && !r.startsWith("<") && !r.startsWith("#")).map(clean);
    return [...this.lines, ...tail];
  }

  push(raw) {
    this.lines.push(clean(raw));
    if (this.lines.length > MAX_LINES) {
      this.lines.shift();
      this.cut = true;
    }
  }

  end() {
    for (const from of ["out", "err"]) {
      if (this.rest[from]) this.take(this.rest[from]);
      this.rest[from] = "";
    }
    while (this.lines.length && !this.lines.at(-1).trim()) this.lines.pop();
  }
}

class Tasks {
  constructor({ launch, onChange = () => {}, onDone = () => {}, limitMs = LIMIT_MS }) {
    Object.assign(this, { launch, onChange, onDone, limitMs });
    this.all = new Map();
  }

  public(t) {
    return { id: t.id, state: t.state, startedAt: t.startedAt, ms: t.ms, code: t.code };
  }

  list() {
    return [...this.all.values()].map((t) => this.public(t));
  }

  running() {
    return [...this.all.values()].filter((t) => t.state === "run");
  }

  output(id) {
    const t = this.all.get(id);
    if (!t) return null;
    return { ...this.public(t), label: t.label, lines: t.out.now(), cut: t.out.cut };
  }

  async start({ id, action, label = "", meta = {} }) {
    if (this.all.get(id)?.state === "run") throw refuse(tr("To polecenie jeszcze pracuje"), 409);
    if (this.running().length >= MAX_RUNNING) throw refuse(tr("Za dużo poleceń naraz. Poczekaj, aż któreś się skończy"), 429);
    const before = this.all.get(id);
    const t = { id, label, meta, state: "run", startedAt: Date.now(), ms: 0, code: null, out: new Output(), job: null, stopping: false };
    this.all.delete(id);
    this.all.set(id, t);
    try {
      t.job = await this.launch(action);
    } catch (err) {
      this.all.delete(id);
      if (before) this.all.set(id, before);
      throw err;
    }
    const { child } = t.job;
    child.stdout.on("data", (d) => t.out.add("out", d));
    child.stderr.on("data", (d) => t.out.add("err", d));
    child.once("error", (err) => {
      t.out.push(err.message);
      this.finish(t, null);
    });
    child.once("exit", (code) => (t.drain = setTimeout(() => this.finish(t, code), DRAIN_MS)));
    child.once("close", (code) => this.finish(t, code));
    t.limit = setTimeout(() => this.stop(id), this.limitMs);
    t.limit.unref?.();
    if (t.stopping) t.job.kill();
    this.trim();
    this.onChange(this.public(t));
    return this.public(t);
  }

  finish(t, code) {
    if (t.state !== "run") return;
    clearTimeout(t.limit);
    clearTimeout(t.drain);
    t.out.end();
    t.code = Number.isInteger(code) ? code : null;
    t.ms = Date.now() - t.startedAt;
    t.state = t.stopping ? "stop" : code === 0 ? "ok" : "fail";
    t.job = null;
    if (this.closed) return;
    try {
      this.onChange(this.public(t));
      this.onDone({ ...this.public(t), label: t.label, meta: t.meta, last: t.out.lines.findLast((l) => l.trim()) || "" });
    } catch (err) {
      console.error(err);
    }
  }

  stop(id) {
    const t = this.all.get(id);
    if (t?.state !== "run") return false;
    t.stopping = true;
    t.job?.kill();
    return true;
  }

  trim() {
    for (const t of this.all.values()) {
      if (this.all.size <= MAX_KEPT) return;
      if (t.state !== "run") this.all.delete(t.id);
    }
  }

  stopAll() {
    this.closed = true;
    for (const t of this.running()) this.stop(t.id);
  }
}

module.exports = { Tasks };
