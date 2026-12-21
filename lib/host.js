"use strict";

const net = require("net");
const { EventEmitter } = require("events");
const { tr } = require("./i18n");

const FROM_HOST = new Set(["click", "opened", "stop", "update", "peek"]);
const MAX_LINE = 256 * 1024;

class Host extends EventEmitter {
  static fromEnv(env = process.env) {
    const pipe = String(env.APP_HOST_PIPE || "");
    const token = String(env.APP_HOST_TOKEN || "");
    if (!/^\\\\\.\\pipe\\[\w.-]{1,120}$/.test(pipe) || !/^[0-9a-f]{16,128}$/.test(token)) return null;
    return new Host({
      pipe,
      token,
      mode: env.APP_HOST_MODE === "installed" ? "installed" : "dev",
      exe: String(env.APP_HOST_EXE || ""),
      data: String(env.APP_HOST_DATA || ""),
      version: String(env.APP_HOST_VERSION || ""),
    });
  }

  constructor({ pipe, token, mode = "dev", exe = "", data = "", version = "" }) {
    super();
    Object.assign(this, { pipe, token, mode, exe, data, version });
    this.sock = null;
    this.connected = false;
    this.closed = false;
    this.queue = [];
  }

  connect() {
    if (this.sock || this.closed) return this;
    const sock = net.connect(this.pipe);
    this.sock = sock;
    sock.setEncoding("utf8");
    let buf = "";
    sock.on("connect", () => {
      this.connected = true;
      this.write({ t: "hello", token: this.token, pid: process.pid });
      for (const m of this.queue.splice(0)) this.write(m);
    });
    sock.on("data", (chunk) => {
      buf += chunk;
      if (buf.length > MAX_LINE) buf = "";
      let nl;
      while ((nl = buf.indexOf("\n")) > -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) this.handle(line);
      }
    });
    sock.on("error", () => {});
    sock.on("close", () => {
      const wasConnected = this.connected;
      this.connected = false;
      this.sock = null;
      if (this.closed) return;
      if (!wasConnected && (this.attempts = (this.attempts || 0) + 1) < 6) {
        setTimeout(() => this.connect(), 300).unref?.();
        return;
      }
      this.emit("lost");
    });
    return this;
  }

  handle(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object" || !FROM_HOST.has(msg.t)) return;
    try {
      this.emit(msg.t, msg);
    } catch (err) {
      console.error(`   ${tr("Nieobsłużony błąd:")}`, err?.message || err);
    }
  }

  write(msg) {
    try {
      this.sock?.write(`${JSON.stringify(msg)}\n`);
    } catch {
    }
  }

  send(msg) {
    if (this.connected) this.write(msg);
    else if (this.queue.length < 50) this.queue.push(msg);
  }

  ready({ url, titles }) {
    this.send({ t: "ready", url, titles });
  }

  window({ url, titles }) {
    this.send({ t: "window", url, titles });
  }

  menu(items) {
    this.send({ t: "menu", items });
  }

  lang(code) {
    this.send({ t: "lang", lang: String(code) });
  }

  tip(text) {
    this.send({ t: "tip", text: String(text || "").slice(0, 63) });
  }

  notify(title, text) {
    this.send({ t: "notify", title: String(title || "").slice(0, 63), text: String(text || "").slice(0, 255) });
  }

  gauges(items, open = "", look = null, slot = "", detail = null, swap = null) {
    this.send({ t: "gauges", items: Array.isArray(items) && items.length ? items.slice(0, slot ? 2 : 4) : null, open, ...(look && { look }), ...(slot && { slot }), ...(detail && { detail }), ...(swap && { swap }) });
  }

  thumbs(items) {
    this.send({ t: "thumbs", items: Array.isArray(items) && items.length ? items.slice(0, 5) : null });
  }

  jumplist(list) {
    this.send({ t: "jumplist", tasks: list?.tasks || [], group: list?.group || null });
  }

  show(path = "") {
    this.send({ t: "show", path });
    return true;
  }

  restart() {
    this.send({ t: "restart" });
  }

  quit() {
    this.send({ t: "quit" });
  }

  fatal(text) {
    this.send({ t: "fatal", text: String(text || "").slice(0, 240) });
  }

  close() {
    this.closed = true;
    try {
      this.sock?.end();
    } catch {
    }
  }
}

function pageFromPath(p) {
  const s = String(p || "");
  if (!s.startsWith("?")) return "";
  try {
    return new URLSearchParams(s.slice(1)).get("open") || "";
  } catch {
    return "";
  }
}

module.exports = { Host, pageFromPath };
