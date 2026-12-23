"use strict";

const crypto = require("crypto");

const MAX_ITEMS = 25;
const MAX_TEXT = 20000;
const POLL_MS = 1500;
const PREVIEW = 160;

class ClipLog {
  constructor({ peek, on = () => false, pollMs = POLL_MS }) {
    Object.assign(this, { peek, on, pollMs });
    this.items = [];
    this.seq = "";
    this.timer = null;
  }

  add(text) {
    const value = String(text ?? "");
    if (!value.trim() || value.length > MAX_TEXT) return;
    const known = this.items.findIndex((i) => i.text === value);
    const item = known >= 0 ? this.items.splice(known, 1)[0] : { id: crypto.randomBytes(6).toString("hex"), text: value };
    item.at = Date.now();
    this.items.unshift(item);
    this.items.length = Math.min(this.items.length, MAX_ITEMS);
  }

  list() {
    return this.items.map(({ id, text, at }) => ({ id, at, size: text.length, preview: text.trim().slice(0, PREVIEW * 2).replace(/\s+/g, " ").slice(0, PREVIEW) }));
  }

  text(id) {
    return this.items.find((i) => i.id === id)?.text ?? null;
  }

  remove(id) {
    const before = this.items.length;
    this.items = this.items.filter((i) => i.id !== id);
    return this.items.length < before;
  }

  clear() {
    this.items = [];
  }

  apply() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.on()) return this.clear();
    const tick = async () => {
      this.timer = null;
      try {
        const { seq, text } = await this.peek(this.seq);
        if (!this.on()) return;
        if (seq !== this.seq && this.seq) this.add(text);
        this.seq = seq;
      } catch {
      }
      if (this.on() && !this.timer) {
        this.timer = setTimeout(tick, this.pollMs);
        this.timer.unref?.();
      }
    };
    tick();
  }

  stop() {
    this.on = () => false;
    clearTimeout(this.timer);
    this.clear();
  }
}

module.exports = { ClipLog };
