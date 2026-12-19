"use strict";

const { readArtUrl } = require("./exec");

const PREFIX = "org.mpris.MediaPlayer2.";
const PATH = "/org/mpris/MediaPlayer2";
const PLAYER = "org.mpris.MediaPlayer2.Player";
const PROPS = "org.freedesktop.DBus.Properties";
const PROXIES = new Set(["playerctld"]);
const BROWSER_BRIDGE = "plasma-browser-integration";
const LOOP_OUT = { None: "none", Track: "track", Playlist: "list" };
const LOOP_NEXT = { None: "Playlist", Playlist: "Track", Track: "None" };
const DRIFT_MS = 1500;

function unwrap(v) {
  if (Array.isArray(v)) return v.map(unwrap);
  if (v && typeof v === "object") {
    if (typeof v.type === "string" && "data" in v && Object.keys(v).length === 2) return unwrap(v.data);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unwrap(x)]));
  }
  return v;
}

const parseReply = (text) => unwrap(JSON.parse(text).data);
const textOf = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").join(", ") : typeof v === "string" ? v : "");
const shortName = (bus) => bus.slice(PREFIX.length).replace(/\.instance[\w_]*$/i, "");

function playerId(bus, root) {
  const entry = String(root?.DesktopEntry || "").replace(/^.*\//, "").replace(/\.desktop$/, "");
  return /^[\w.+-]{1,120}$/.test(entry) ? entry : shortName(bus);
}

class Mpris {
  constructor({ busctl, art = readArtUrl, now = Date.now }) {
    this.busctl = busctl;
    this.readArt = art;
    this.now = now;
    this.roots = new Map();
    this.anchors = new Map();
    this.pref = "";
    this.last = "";
    this.players = [];
  }

  async call(dest, path, iface, method, ...args) {
    return parseReply(await this.busctl(["call", dest, path, iface, method, ...args]));
  }

  async names() {
    const [list] = await this.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "ListNames");
    return list.filter((n) => n.startsWith(PREFIX) && !PROXIES.has(shortName(n))).sort();
  }

  async read(bus) {
    if (!this.roots.has(bus)) {
      const [root] = await this.call(bus, PATH, PROPS, "GetAll", "s", "org.mpris.MediaPlayer2").catch(() => [{}]);
      this.roots.set(bus, root || {});
    }
    const [p] = await this.call(bus, PATH, PROPS, "GetAll", "s", PLAYER);
    return { bus, id: playerId(bus, this.roots.get(bus)), props: p || {}, meta: p?.Metadata || {} };
  }

  async refresh() {
    const names = await this.names();
    for (const k of this.roots.keys()) if (!names.includes(k)) this.roots.delete(k);
    for (const k of this.anchors.keys()) if (!names.includes(k)) this.anchors.delete(k);
    let list = (await Promise.all(names.map((n) => this.read(n).catch(() => null)))).filter(Boolean);
    const bridged = list.filter((p) => shortName(p.bus) === BROWSER_BRIDGE).map((p) => textOf(p.meta["xesam:title"])).filter(Boolean);
    list = list.filter((p) => shortName(p.bus) === BROWSER_BRIDGE || !/instance/i.test(p.bus) || !bridged.includes(textOf(p.meta["xesam:title"])));
    const byId = new Map();
    for (const p of list) {
      const cur = byId.get(p.id);
      if (!cur || (p.props.PlaybackStatus === "Playing" && cur.props.PlaybackStatus !== "Playing")) byId.set(p.id, p);
    }
    this.players = [...byId.values()];
    return this.players;
  }

  current() {
    const list = this.players;
    const usable = (p) => p.props.PlaybackStatus !== "Stopped" || textOf(p.meta["xesam:title"]);
    const hit =
      list.find((p) => p.id === this.pref) ||
      list.find((p) => p.id === this.last && p.props.PlaybackStatus === "Playing") ||
      list.find((p) => p.props.PlaybackStatus === "Playing") ||
      list.find((p) => p.id === this.last && usable(p)) ||
      list.find(usable) ||
      null;
    if (hit) this.last = hit.id;
    return hit;
  }

  position(p, status, duration) {
    const pos = Math.max(0, Number(p.props.Position || 0) / 1e6);
    const at = this.now();
    const key = `${p.meta["mpris:trackid"] || ""}|${textOf(p.meta["xesam:title"])}|${status}`;
    const old = this.anchors.get(p.bus);
    if (old && old.key === key) {
      const expected = old.pos + (status === "playing" ? (at - old.at) / 1000 : 0);
      if (Math.abs(expected - pos) * 1000 < DRIFT_MS) return old;
    }
    const fresh = { key, pos: Math.round(Math.min(pos, duration || pos) * 10) / 10, at };
    this.anchors.set(p.bus, fresh);
    return fresh;
  }

  async live() {
    await this.refresh();
    const sessions = this.players.map((p) => ({ id: p.id, status: String(p.props.PlaybackStatus || "").toLowerCase() }));
    const cur = this.current();
    if (!cur) return { available: true, active: false, sessions };
    const { props, meta } = cur;
    const status = String(props.PlaybackStatus || "stopped").toLowerCase();
    const duration = Math.round(Number(meta["mpris:length"] || 0) / 1e5) / 10;
    const at = this.position(cur, status, duration);
    const may = props.CanControl !== false;
    return {
      available: true,
      active: true,
      sessions,
      app: cur.id,
      title: textOf(meta["xesam:title"]),
      artist: textOf(meta["xesam:artist"]) || textOf(meta["xesam:albumArtist"]),
      album: textOf(meta["xesam:album"]),
      status,
      position: at.pos,
      duration,
      updatedAt: at.at,
      hasArt: Boolean(meta["mpris:artUrl"]),
      shuffle: typeof props.Shuffle === "boolean" ? props.Shuffle : null,
      repeat: LOOP_OUT[props.LoopStatus] ?? null,
      canSeek: may && Boolean(props.CanSeek),
      canShuffle: may && typeof props.Shuffle === "boolean",
      canRepeat: may && props.LoopStatus in LOOP_OUT,
      canNext: may && Boolean(props.CanGoNext),
      canPrev: may && Boolean(props.CanGoPrevious),
    };
  }

  async control(key, position = 0) {
    await this.refresh();
    const cur = this.current();
    if (!cur) return "nosession";
    const { bus, props, meta } = cur;
    if (props.CanControl === false) return "refused";
    const method = (name, ...args) => this.busctl(["call", bus, PATH, PLAYER, name, ...args]);
    const set = (name, type, value) => this.busctl(["set-property", bus, PATH, PLAYER, name, type, value]);
    switch (key) {
      case "playpause":
        await method("PlayPause");
        return "ok";
      case "pause":
        if (props.PlaybackStatus === "Playing") await method("Pause");
        return "ok";
      case "next":
        if (!props.CanGoNext) return "refused";
        await method("Next");
        return "ok";
      case "prev":
        if (!props.CanGoPrevious) return "refused";
        await method("Previous");
        return "ok";
      case "stop":
        await method("Stop");
        return "ok";
      case "shuffle":
        if (typeof props.Shuffle !== "boolean") return "refused";
        await set("Shuffle", "b", String(!props.Shuffle));
        return "ok";
      case "repeat":
        if (!(props.LoopStatus in LOOP_NEXT)) return "refused";
        await set("LoopStatus", "s", LOOP_NEXT[props.LoopStatus]);
        return "ok";
      case "seek": {
        if (!props.CanSeek) return "refused";
        const us = Math.round(Math.max(0, Number(position) || 0) * 1e6);
        const track = String(meta["mpris:trackid"] || "");
        this.anchors.delete(bus);
        if (/^\/[\w/]+$/.test(track) && !track.endsWith("/NoTrack")) await method("SetPosition", "ox", track, String(us));
        else await method("Seek", "x", "--", String(us - Math.round(Number(props.Position) || 0)));
        return "ok";
      }
      default:
        return "refused";
    }
  }

  async art() {
    const cur = this.current();
    const url = cur && textOf(cur.meta["mpris:artUrl"]);
    return url ? this.readArt(url) : "";
  }

  select(id) {
    this.pref = String(id || "");
    return "ok";
  }
}

module.exports = { Mpris, unwrap, playerId };
