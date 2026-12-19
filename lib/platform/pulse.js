"use strict";

const { tr } = require("../i18n");

const SYSTEM_KEY = "_system";
const clamp = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
const NAME_RE = /^[\w.:@+-]{1,255}$/;
const quiet = () => Object.assign(new Error(tr("Ta aplikacja teraz nie odtwarza dźwięku")), { status: 409 });
const missing = () => Object.assign(new Error(tr("Dźwięk nie jest dostępny na tym komputerze")), { status: 409 });

function levelOf(volume) {
  const list = Object.values(volume || {}).map((c) => parseInt(c?.value_percent, 10)).filter(Number.isFinite);
  return list.length ? clamp(Math.max(...list)) : 0;
}

function streamKey(props = {}) {
  if (props["media.role"] === "event" || props["application.id"] === "org.gnome.VolumeControl") return SYSTEM_KEY;
  const raw = props["application.process.binary"] || props["application.name"] || props["node.name"] || "";
  return String(raw).split("/").pop().toLowerCase().replace(/[^\w .+-]/g, "").trim().slice(0, 80);
}

function groupStreams(inputs, nameFor = (key, fallback) => ({ name: fallback, path: "" })) {
  const map = new Map();
  for (const s of inputs || []) {
    const props = s.properties || {};
    const key = streamKey(props);
    if (!key) continue;
    const level = levelOf(s.volume);
    const cur = map.get(key);
    if (cur) {
      cur.level = Math.max(cur.level, level);
      cur.muted = cur.muted && Boolean(s.mute);
      cur.active = cur.active || !s.corked;
      continue;
    }
    const found = key === SYSTEM_KEY ? { name: tr("Dźwięki systemowe"), path: "" } : nameFor(key, String(props["application.name"] || key));
    map.set(key, { key, name: found.name, proc: key === SYSTEM_KEY ? "" : key, path: found.path, level, muted: Boolean(s.mute), active: !s.corked });
  }
  return [...map.values()];
}

class Pulse {
  constructor({ pactl, wpctl = null, nameFor }) {
    this.pactl = pactl;
    this.wpctl = wpctl;
    this.nameFor = nameFor;
  }

  async json(...args) {
    if (!this.pactl) throw missing();
    return JSON.parse(await this.pactl(["-f", "json", ...args]));
  }

  async defaults() {
    const [info, sinks, sources] = await Promise.all([this.json("info"), this.json("list", "sinks"), this.json("list", "sources")]);
    return { info, sinks, sink: sinks.find((s) => s.name === info.default_sink_name) || sinks[0] || null, source: sources.find((s) => s.name === info.default_source_name) || null };
  }

  static mic(source) {
    if (!source || /\.monitor$/.test(source.name)) return -1;
    return source.mute ? 1 : 0;
  }

  async live() {
    if (!this.pactl) return { volume: await this.read(), mic: await this.micState() };
    const { sink, source } = await this.defaults();
    return { volume: sink ? { level: levelOf(sink.volume), muted: Boolean(sink.mute) } : null, mic: Pulse.mic(source) };
  }

  async wp(target) {
    const out = await this.wpctl(["get-volume", target]);
    const m = /Volume:\s*([\d.]+)(\s*\[MUTED\])?/i.exec(out);
    return m ? { level: clamp(Number(m[1]) * 100), muted: Boolean(m[2]) } : null;
  }

  async read() {
    if (this.pactl) return (await this.live()).volume;
    return this.wpctl ? this.wp("@DEFAULT_AUDIO_SINK@") : null;
  }

  async set(level) {
    const pct = `${clamp(level)}%`;
    if (this.pactl) {
      await this.pactl(["set-sink-mute", "@DEFAULT_SINK@", "0"]);
      await this.pactl(["set-sink-volume", "@DEFAULT_SINK@", pct]);
    } else if (this.wpctl) {
      await this.wpctl(["set-mute", "@DEFAULT_AUDIO_SINK@", "0"]);
      await this.wpctl(["set-volume", "@DEFAULT_AUDIO_SINK@", pct]);
    } else throw missing();
  }

  async step(key, times = 1) {
    if (key === "mute") {
      if (this.pactl) await this.pactl(["set-sink-mute", "@DEFAULT_SINK@", "toggle"]);
      else if (this.wpctl) await this.wpctl(["set-mute", "@DEFAULT_AUDIO_SINK@", "toggle"]);
      else throw missing();
      return;
    }
    const cur = await this.read();
    if (!cur) throw missing();
    await this.set(cur.level + (key === "up" ? 2 : -2) * times);
  }

  async state() {
    const [{ sinks, sink, source }, inputs] = await Promise.all([this.defaults(), this.json("list", "sink-inputs")]);
    return {
      devices: sinks.filter((s) => NAME_RE.test(s.name)).map((s) => ({ id: s.name, name: s.description || s.name, default: s.name === sink?.name })),
      apps: groupStreams(inputs, this.nameFor),
      mic: Pulse.mic(source),
    };
  }

  async output(id) {
    const { sinks } = await this.defaults();
    const sink = sinks.find((s) => s.name === id);
    if (!sink) throw Object.assign(new Error(tr("Nie ma takiego urządzenia (odłączone?)")), { status: 404 });
    await this.pactl(["set-default-sink", sink.name]);
    for (const s of await this.json("list", "sink-inputs")) await this.pactl(["move-sink-input", String(s.index), sink.name]).catch(() => {});
    return sink.description || sink.name;
  }

  async cycle() {
    const { sinks, sink } = await this.defaults();
    if (!sinks.length) throw missing();
    if (sinks.length < 2) throw Object.assign(new Error(tr("Jest tylko jedno urządzenie wyjścia")), { status: 409 });
    return this.output(sinks[(sinks.findIndex((s) => s.name === sink?.name) + 1) % sinks.length].name);
  }

  async micState() {
    if (this.pactl) return Pulse.mic((await this.defaults()).source);
    const s = this.wpctl ? await this.wp("@DEFAULT_AUDIO_SOURCE@").catch(() => null) : null;
    return s ? Number(s.muted) : -1;
  }

  async mic(mode) {
    const arg = { mute: "1", unmute: "0" }[mode] || "toggle";
    if ((await this.micState()) < 0) throw Object.assign(new Error(tr("Nie znaleziono mikrofonu")), { status: 409 });
    if (this.pactl) await this.pactl(["set-source-mute", "@DEFAULT_SOURCE@", arg]);
    else await this.wpctl(["set-mute", "@DEFAULT_AUDIO_SOURCE@", arg]);
    return (await this.micState()) === 1;
  }

  async streams(key) {
    const list = (await this.json("list", "sink-inputs")).filter((s) => streamKey(s.properties) === key);
    if (!list.length) throw quiet();
    return list;
  }

  async appMute(key, mode) {
    const list = await this.streams(key);
    const on = mode === "mute" ? true : mode === "unmute" ? false : !list.every((s) => s.mute);
    for (const s of list) await this.pactl(["set-sink-input-mute", String(s.index), on ? "1" : "0"]);
    return on;
  }

  async appLevel(key, level) {
    for (const s of await this.streams(key)) await this.pactl(["set-sink-input-volume", String(s.index), `${clamp(level)}%`]);
  }
}

module.exports = { Pulse, groupStreams, streamKey, levelOf };
