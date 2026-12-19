"use strict";

const { spawn } = require("child_process");
const { xKeys, evKeys } = require("./keymap");
const { tr } = require("../i18n");

const IDLE_MS = 120000;
const WHEEL_UNIT = 120;
const X_BUTTONS = [1, 3, 2];
const YD_BUTTONS = [0, 1, 2];
const unsupported = () => Object.assign(new Error(tr("Tego klawisza nie da się tu wysłać")), { status: 409 });

class Notches {
  constructor() {
    this.x = 0;
    this.y = 0;
  }

  take(dx, dy) {
    this.x += dx;
    this.y += dy;
    const x = Math.trunc(this.x / WHEEL_UNIT);
    const y = Math.trunc(this.y / WHEEL_UNIT);
    this.x -= x * WHEEL_UNIT;
    this.y -= y * WHEEL_UNIT;
    return { x, y };
  }
}

const BIG_LETTER = /^\p{Lu}$/u;

function xdotoolTyping(text) {
  const out = [];
  for (const part of String(text).match(/\r?\n|\t|[\u0080-\u{10ffff}]|[^\r\n\t\u0080-\u{10ffff}]+/gu) || []) {
    const last = out.at(-1);
    if (/^\r?\n$/.test(part)) out.push(["key", "--clearmodifiers", "Return"]);
    else if (part === "\t") out.push(["key", "--clearmodifiers", "Tab"]);
    else if (part > "\u007f" && BIG_LETTER.test(part)) out.push(["key", "--clearmodifiers", "--delay", "20", `shift+U${part.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`]);
    else if (last?.[0] === "type") {
      last[5] += part;
      if (/[\u0080-\u{10ffff}]/u.test(part)) last[3] = "16";
    } else out.push(["type", "--clearmodifiers", "--delay", /[\u0080-\u{10ffff}]/u.test(part) ? "16" : "6", "--", part]);
  }
  return out;
}

function xdotoolLines(ops, notches) {
  return ops.flatMap((o) => {
    if (o.k === "move") return [`mousemove_relative -- ${o.dx} ${o.dy}`];
    if (o.k === "click") return [`click --repeat ${o.n} --delay 40 ${X_BUTTONS[o.b]}`];
    if (o.k === "btn") return [`${o.down ? "mousedown" : "mouseup"} ${X_BUTTONS[o.b]}`];
    const { x, y } = notches.take(o.dx, o.dy);
    const turn = (n, plus, minus) => (n ? [`click --repeat ${Math.min(20, Math.abs(n))} --delay 1 ${n > 0 ? plus : minus}`] : []);
    return [...turn(y, 4, 5), ...turn(x, 7, 6)];
  });
}

function ydotoolCalls(ops, notches) {
  const hex = (b, mask) => `0x${(mask | YD_BUTTONS[b]).toString(16).toUpperCase().padStart(2, "0")}`;
  return ops.flatMap((o) => {
    if (o.k === "move") return [["mousemove", "-x", String(o.dx), "-y", String(o.dy)]];
    if (o.k === "click") return [["click", "-r", String(o.n), "-D", "40", hex(o.b, 0xc0)]];
    if (o.k === "btn") return [["click", hex(o.b, o.down ? 0x40 : 0x80)]];
    const { x, y } = notches.take(o.dx, o.dy);
    return x || y ? [["mousemove", "-w", "-x", String(x), "-y", String(y)]] : [];
  });
}

class XdotoolStream {
  constructor({ file, env = process.env, idleMs = IDLE_MS, spawnFn = spawn }) {
    Object.assign(this, { file, env, idleMs, spawnFn });
    this.child = null;
    this.timer = null;
  }

  open() {
    if (this.child) return this.child;
    const child = this.spawnFn(this.file, ["-"], { env: this.env, stdio: ["pipe", "ignore", "ignore"] });
    child.stdin.on("error", () => {});
    const gone = () => {
      if (this.child === child) this.child = null;
    };
    child.on("error", gone);
    child.on("exit", gone);
    this.child = child;
    return child;
  }

  send(lines) {
    if (!lines.length) return Promise.resolve();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.close(), this.idleMs);
    this.timer.unref?.();
    return new Promise((resolve) => this.open().stdin.write(`${lines.join("\n")}\n`, () => resolve()));
  }

  close() {
    clearTimeout(this.timer);
    this.child?.stdin.end();
    this.child = null;
  }
}

function xdotoolInput({ file, env, run, stream = new XdotoolStream({ file, env }) }) {
  const notches = new Notches();
  return {
    id: "xdotool",
    combo: async (combo) => {
      const keys = xKeys(combo);
      if (keys.includes(null)) throw unsupported();
      await run(["key", "--clearmodifiers", keys.join("+")]);
    },
    type: async (text) => {
      for (const args of xdotoolTyping(text)) await run(args, 20000);
    },
    mediaKey: (name) => run(["key", name]),
    warm: async () => void stream.open(),
    mouse: (ops) => stream.send(xdotoolLines(ops, notches)),
    close: () => stream.close(),
  };
}

const ASCII = /^[\x20-\x7e\n\t]*$/;

function ydotoolInput({ run, wtype = null, paste = null }) {
  const notches = new Notches();
  const press = async (codes) => run(["key", "-d", "8", ...codes.map((c) => `${c}:1`), ...[...codes].reverse().map((c) => `${c}:0`)]);
  return {
    id: "ydotool",
    combo: async (combo) => {
      const codes = evKeys(combo);
      if (codes.includes(null)) throw unsupported();
      await press(codes);
    },
    type: async (text) => {
      if (wtype) return wtype(["--", String(text)]);
      if (ASCII.test(text)) return run(["type", "-d", "6", "--", String(text)], 20000);
      if (!paste) throw unsupported();
      await paste(String(text));
      return press(evKeys(["CTRL", "V"]));
    },
    mediaKey: () => Promise.reject(unsupported()),
    warm: async () => {},
    mouse: async (ops) => {
      for (const args of ydotoolCalls(ops, notches)) await run(args);
    },
    close: () => {},
  };
}

const WTYPE_MODS = { CTRL: "ctrl", ALT: "alt", SHIFT: "shift", WIN: "logo" };

function wtypeInput({ run }) {
  return {
    id: "wtype",
    combo: async (combo) => {
      const mods = combo.filter((k) => WTYPE_MODS[k]).map((k) => WTYPE_MODS[k]);
      const keys = xKeys(combo.filter((k) => !WTYPE_MODS[k]));
      if (keys.includes(null)) throw unsupported();
      await run([...mods.flatMap((m) => ["-M", m]), ...keys.flatMap((k) => ["-k", k]), ...[...mods].reverse().flatMap((m) => ["-m", m])]);
    },
    type: (text) => run(["--", String(text)], 20000),
    mediaKey: (name) => run(["-k", name]),
    warm: async () => {},
    mouse: null,
    close: () => {},
  };
}

module.exports = { xdotoolInput, xdotoolTyping, ydotoolInput, wtypeInput, xdotoolLines, ydotoolCalls, Notches, XdotoolStream };
