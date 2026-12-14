"use strict";

const fs = require("fs");

const NL = 0x0a;
const SLACK_MS = 2000;
const MAX_LINE = 4 << 20;
const MAX_CARRY = 16 << 20;
const ID_RE = /^[\w-]{1,64}$/;
const NEEDLES = ['"backgroundTaskId":"', '"isAsync":true', '"resumedAgentId":"', '"timeoutMs":', '"task_id":"', "<task-notification>", '"type":"task_status"'].map((s) => Buffer.from(s));
const SKIP_PREFIX = Buffer.from('{"type":"api-request');

function notificationTexts(rec) {
  if (rec.type === "queue-operation") return typeof rec.content === "string" ? [rec.content] : [];
  if (rec.type === "attachment") return rec.attachment?.type === "queued_command" && typeof rec.attachment.prompt === "string" ? [rec.attachment.prompt] : [];
  if (rec.type !== "user" || rec.toolUseResult) return [];
  const c = rec.message?.content;
  if (typeof c === "string") return [c];
  return Array.isArray(c) ? c.filter((x) => x && x.type === "text" && typeof x.text === "string").map((x) => x.text) : [];
}

function taskEvents(rec, since = 0) {
  const out = [];
  if (!rec || typeof rec !== "object") return out;
  const fresh = (Date.parse(rec.timestamp) || 0) >= since - SLACK_MS;
  const start = (id) => fresh && ID_RE.test(String(id)) && out.push({ op: "start", id: String(id) });
  const end = (id) => ID_RE.test(String(id)) && out.push({ op: "end", id: String(id) });
  const r = rec.toolUseResult;
  if (rec.type === "user" && r && typeof r === "object" && !Array.isArray(r)) {
    if (typeof r.backgroundTaskId === "string") start(r.backgroundTaskId);
    else if (r.isAsync === true && typeof r.agentId === "string") start(r.agentId);
    else if (typeof r.resumedAgentId === "string") start(r.resumedAgentId);
    else if (typeof r.taskId === "string" && typeof r.timeoutMs === "number") start(r.taskId);
    else if (typeof r.task_id === "string" && /^Successfully stopped/.test(String(r.message || ""))) end(r.task_id);
  }
  if (rec.type === "attachment" && rec.attachment?.type === "task_status") {
    const a = rec.attachment;
    if (a.status === "running") start(a.taskId);
    else if (a.status) end(a.taskId);
  }
  for (const text of notificationTexts(rec)) {
    for (const part of text.split("<task-notification>").slice(1)) {
      const body = part.split("</task-notification>")[0];
      const id = /<task-id>([^<]{1,80})<\/task-id>/.exec(body)?.[1]?.trim();
      const status = /<status>([^<]{1,40})<\/status>/.exec(body)?.[1]?.trim();
      if (id && status && status !== "running") end(id);
    }
  }
  return out;
}

function markedLines(buf) {
  const starts = new Set();
  for (const n of NEEDLES) {
    for (let i = buf.indexOf(n); i >= 0; ) {
      starts.add(buf.lastIndexOf(NL, i) + 1);
      const e = buf.indexOf(NL, i);
      if (e < 0) break;
      i = buf.indexOf(n, e + 1);
    }
  }
  const out = [];
  for (const s of [...starts].sort((a, b) => a - b)) {
    let e = buf.indexOf(NL, s);
    if (e < 0) e = buf.length;
    if (e - s > MAX_LINE || buf.subarray(s, s + SKIP_PREFIX.length).equals(SKIP_PREFIX)) continue;
    out.push(buf.subarray(s, e));
  }
  return out;
}

async function probeTime(fh, buf, pos) {
  const { bytesRead } = await fh.read(buf, 0, buf.length, pos);
  const win = buf.subarray(0, bytesRead);
  let s = pos > 0 ? win.indexOf(NL) + 1 : 0;
  if (pos > 0 && s === 0) return 0;
  while (s < win.length) {
    const e = win.indexOf(NL, s);
    if (e < 0) return 0;
    if (e - s < 64 * 1024) {
      try {
        const t = Date.parse(JSON.parse(win.subarray(s, e).toString("utf8")).timestamp);
        if (t) return t;
      } catch {
      }
    }
    s = e + 1;
  }
  return 0;
}

class BackgroundTasks {
  constructor({ chunk = 4 << 20, probe = 256 << 10 } = {}) {
    this.chunk = chunk;
    this.probe = probe;
    this.files = new Map();
    this.pending = null;
  }

  track(list) {
    const keep = new Map();
    for (const s of list || []) {
      if (!s || !s.file || !Number.isInteger(s.pid)) continue;
      const old = this.files.get(s.pid);
      keep.set(s.pid, old && old.file === s.file && old.since === s.since ? old : { file: s.file, since: Number(s.since) || 0, offset: -1, carry: null, skip: false, running: new Set() });
    }
    this.files = keep;
  }

  count(pid) {
    return this.files.get(pid)?.running.size || 0;
  }

  refresh() {
    if (this.pending) return this.pending;
    this.pending = (async () => {
      let changed = false;
      for (const st of [...this.files.values()]) {
        const before = st.running.size;
        try {
          await this.read(st);
        } catch {
        }
        if (st.running.size !== before) changed = true;
      }
      return changed;
    })().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  async startOffset(fh, size, since) {
    if (!since || size <= this.chunk) return 0;
    const buf = Buffer.allocUnsafe(this.probe);
    let lo = 0;
    let hi = size;
    while (hi - lo > this.chunk) {
      const mid = Math.floor((lo + hi) / 2);
      const t = await probeTime(fh, buf, mid);
      if (t && t < since - SLACK_MS) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  async read(st) {
    const fh = await fs.promises.open(st.file, "r");
    try {
      const { size } = await fh.stat();
      if (st.offset < 0 || size < st.offset) {
        st.running.clear();
        st.carry = null;
        st.offset = await this.startOffset(fh, size, st.since);
        st.skip = st.offset > 0;
      }
      const buf = Buffer.allocUnsafe(Math.min(this.chunk, Math.max(1, size - st.offset)));
      while (st.offset < size) {
        const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, size - st.offset), st.offset);
        if (!bytesRead) break;
        st.offset += bytesRead;
        let data = buf.subarray(0, bytesRead);
        if (st.carry) {
          data = Buffer.concat([st.carry, data]);
          st.carry = null;
        }
        if (st.skip) {
          const f = data.indexOf(NL);
          if (f < 0) continue;
          data = data.subarray(f + 1);
          st.skip = false;
        }
        const last = data.lastIndexOf(NL);
        const tail = data.subarray(last + 1);
        if (tail.length > MAX_CARRY) st.skip = true;
        else if (tail.length) st.carry = Buffer.from(tail);
        if (last < 0) continue;
        for (const line of markedLines(data.subarray(0, last + 1))) {
          let rec;
          try {
            rec = JSON.parse(line.toString("utf8"));
          } catch {
            continue;
          }
          for (const ev of taskEvents(rec, st.since)) {
            if (ev.op === "start") st.running.add(ev.id);
            else st.running.delete(ev.id);
          }
        }
        if (st.running.size > 50) st.running = new Set([...st.running].slice(-50));
      }
    } finally {
      await fh.close();
    }
  }
}

module.exports = { BackgroundTasks, taskEvents };
