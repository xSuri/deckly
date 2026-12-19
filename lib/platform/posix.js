"use strict";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (text, status = 409) => Object.assign(new Error(text), { status });

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
};

async function killTree(pid, list, { kill = process.kill.bind(process), alive = isAlive, waitMs = 1500 } = {}) {
  const tree = [Number(pid)];
  for (let i = 0; i < tree.length; i++) tree.push(...list.filter((p) => p.ppid === tree[i] && !tree.includes(p.pid)).map((p) => p.pid));
  const signal = (sig) => {
    for (const id of tree) {
      try {
        kill(id, sig);
      } catch {
      }
    }
  };
  signal("SIGTERM");
  for (let waited = 0; waited < waitMs; waited += 100) {
    await sleep(100);
    if (!tree.some(alive)) return;
  }
  signal("SIGKILL");
}

class LaterOnce {
  constructor({ delay = 5000, timers = { setTimeout, clearTimeout }, onError = () => {} } = {}) {
    Object.assign(this, { delay, timers, onError });
    this.timer = null;
  }

  plan(fn) {
    this.cancel();
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      Promise.resolve().then(fn).catch(this.onError);
    }, this.delay);
  }

  cancel() {
    this.timers.clearTimeout(this.timer);
    this.timer = null;
  }
}

const anyAddress = (addr) => (addr === "*" ? "0.0.0.0" : addr);
const shQuote = (text) => `'${String(text).replace(/'/g, "'\\''")}'`;

module.exports = { isAlive, killTree, LaterOnce, anyAddress, shQuote, sleep, fail };
