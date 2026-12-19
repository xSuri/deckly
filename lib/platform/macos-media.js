"use strict";

const { readArtUrl } = require("./exec");
const { PLAYERS_JXA, CONTROL_JXA, ART_APPLESCRIPT } = require("./macos-scripts");

const PLAYERS = { Spotify: "com.spotify.client", Music: "com.apple.Music" };
const DRIFT_MS = 1500;

class MacMedia {
  constructor({ jxa, script, running, readFile, tmpFile, art = readArtUrl, now = Date.now }) {
    Object.assign(this, { jxa, script, running, readFile, tmpFile, readArt: art, now });
    this.players = [];
    this.pref = "";
    this.last = "";
    this.anchor = null;
  }

  async refresh() {
    const names = await this.running();
    const open = Object.entries(PLAYERS).filter(([n]) => names.has(n.toLowerCase()));
    const found = open.length ? JSON.parse(await this.jxa(PLAYERS_JXA, open.map(([, id]) => id))) : [];
    this.players = found.map((p) => ({ ...p, id: open.find(([, id]) => id === p.id)?.[0] })).filter((p) => p.id);
    return this.players;
  }

  current() {
    const list = this.players;
    const hit =
      list.find((p) => p.id === this.pref) ||
      list.find((p) => p.id === this.last && p.status === "playing") ||
      list.find((p) => p.status === "playing") ||
      list.find((p) => p.id === this.last && p.status !== "stopped") ||
      list.find((p) => p.status !== "stopped") ||
      null;
    if (hit) this.last = hit.id;
    return hit;
  }

  position(p) {
    const at = this.now();
    const key = `${p.id}|${p.title}|${p.album}|${p.status}`;
    const old = this.anchor;
    if (old && old.key === key) {
      const expected = old.pos + (p.status === "playing" ? (at - old.at) / 1000 : 0);
      if (Math.abs(expected - p.position) * 1000 < DRIFT_MS) return old;
    }
    this.anchor = { key, pos: Math.round(p.position * 10) / 10, at };
    return this.anchor;
  }

  async live() {
    await this.refresh();
    const sessions = this.players.map((p) => ({ id: p.id, status: p.status }));
    const p = this.current();
    if (!p || p.status === "stopped") return { available: true, active: false, sessions };
    const at = this.position(p);
    return {
      available: true,
      active: true,
      sessions,
      app: p.id,
      title: p.title,
      artist: p.artist,
      album: p.album,
      status: p.status,
      position: at.pos,
      duration: Math.round(p.duration * 10) / 10,
      updatedAt: at.at,
      hasArt: Boolean(p.art),
      shuffle: p.shuffle,
      repeat: p.repeat,
      canSeek: p.duration > 0,
      canShuffle: true,
      canRepeat: true,
      canNext: true,
      canPrev: true,
    };
  }

  async control(key, position = 0) {
    await this.refresh();
    const p = this.current();
    if (!p) return "nosession";
    if (key === "seek") this.anchor = null;
    return (await this.jxa(CONTROL_JXA, [PLAYERS[p.id], key, String(Math.max(0, Number(position) || 0))])).trim();
  }

  async art() {
    const p = this.current();
    if (!p?.art) return "";
    if (p.art !== "music") return this.readArt(p.art);
    const file = this.tmpFile("cover");
    await this.script(ART_APPLESCRIPT, [file]);
    return this.readArt(`file://${encodeURI(file)}`);
  }

  select(id) {
    this.pref = String(id || "");
    return "ok";
  }
}

module.exports = { MacMedia };
