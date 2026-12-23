"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const procs = require("../procs");
const { tr } = require("../i18n");
const { run, launch, startTask, createFinder, splitCommand, expandPath, listDir, isFile, isDir, isExecutable } = require("./exec");
const { macKeys } = require("./keymap");
const { shellCommand } = require("./terminals");
const { killTree, LaterOnce, shQuote, fail } = require("./posix");
const { MacMedia } = require("./macos-media");
const S = require("./macos-scripts");
const P = require("./macos-parse");

const SCRIPT_MS = 20000;
const IDLE_MS = 120000;
const MEM_MS = 1500;
const APPS_MS = 1500;
const MEDIA_CODES = { playpause: 16, next: 17, prev: 18 };
const MODS = { CTRL: "control down", ALT: "option down", SHIFT: "shift down", WIN: "command down" };
const TERMINALS = ["iTerm", "Terminal"];
const SHELLS = ["zsh", "bash", "fish"];
const APP_PATH = /^(.*?\/([^/]+)\.app)\//;

const PRESS = `on run argv
  set k to (item 1 of argv) as integer
  tell application "System Events" to key code k%MODS%
end run`;
const TYPE = `on run argv
  set t to text 2 thru -1 of (item 1 of argv)
  tell application "System Events" to keystroke t
end run`;
const NOTIFY = `on run argv
  set a to text 2 thru -1 of (item 1 of argv)
  set b to text 2 thru -1 of (item 2 of argv)
  display notification b with title a
end run`;
const TRUSTED = 'ObjC.import("ApplicationServices"); String($.AXIsProcessTrusted())';
const ASK_TRUST = 'ObjC.import("ApplicationServices"); $.AXIsProcessTrustedWithOptions(ObjC.castObjectToRef($({ AXTrustedCheckOptionPrompt: true })))';
const marked = (text) => `=${text || " "}`;
const columns = (...names) => names.flatMap((name) => ["-o", `${name}=`]);

const bundleOf = (file) => APP_PATH.exec(`${file}/`);

class MacApps {
  constructor({ home = os.homedir(), dirs = null, list = listDir } = {}) {
    this.dirs = dirs || ["/Applications", "/Applications/Utilities", "/System/Applications", "/System/Applications/Utilities", path.posix.join(home, "Applications")];
    this.listDir = list;
    this.found = new Map();
    this.at = 0;
  }

  scan(now = Date.now()) {
    if (this.found.size && now - this.at < 60000) return this.found;
    const found = new Map();
    const take = (dir, deep) => {
      for (const f of this.listDir(dir)) {
        if (f.startsWith(".")) continue;
        if (f.endsWith(".app")) {
          const name = f.slice(0, -4);
          if (!found.has(name.toLowerCase())) found.set(name.toLowerCase(), { id: name, name, path: path.posix.join(dir, f) });
        } else if (deep && !/\.\w{1,5}$/.test(f)) take(path.posix.join(dir, f), false);
      }
    };
    for (const d of this.dirs) take(d, d === "/Applications");
    const finder = "/System/Library/CoreServices/Finder.app";
    found.set("finder", { id: "Finder", name: "Finder", path: finder });
    this.found = found;
    this.at = now;
    return found;
  }

  list() {
    return [...this.scan().values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  get(id) {
    return this.scan().get(String(id || "").toLowerCase()) || null;
  }
}

function createMac({ log = () => {}, env: baseEnv = process.env, finder = null, runner = run, launcher = launch, spawnFn = spawn, timers = { setTimeout, clearTimeout }, offDelay = 5000, apps = new MacApps(), now = Date.now } = {}) {
  const env = { ...baseEnv };
  const which = finder || createFinder({ env });
  const call = (file, args, opts = {}) => runner(file, args, { env: { ...env, LC_ALL: "C" }, ...opts });
  const script = (text, args = [], timeout = 8000) => runner("/usr/bin/osascript", ["-e", text, ...args], { env, timeout });
  const jxa = (text, args = [], timeout = 8000) => runner("/usr/bin/osascript", ["-l", "JavaScript", "-e", text, ...args], { env, timeout });
  const off = new LaterOnce({ delay: offDelay, timers, onError: (err) => log(err.message) });
  const tmp = { dir: "" };
  const state = { mem: null, memAt: 0, disk: null, gui: null, guiAt: 0, trusted: null, trustedAt: 0, micLevel: 75, mouse: null, mouseTimer: null, gpu: null, gpuAt: 0, gpuOn: false };
  const ref = (name) => `app:${name}`;

  const tmpFile = (name) => {
    if (!tmp.dir || !isDir(tmp.dir)) tmp.dir = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-"));
    return path.join(tmp.dir, name);
  };

  async function processes() {
    const list = P.parsePs(await call("/bin/ps", ["-ax", ...columns("pid", "ppid", "uid", "time", "rss", "comm")]));
    return list.map((p) => {
      const app = bundleOf(p.file);
      return app ? { ...p, name: app[2], app: app[1] } : p;
    });
  }

  async function gui() {
    if (state.gui && now() - state.guiAt < APPS_MS) return state.gui;
    const raw = JSON.parse(await jxa(S.APPS_JXA));
    const fix = (a) => a && { ...a, key: (bundleOf(a.path)?.[2] || a.name).toLowerCase() };
    state.gui = { front: fix(raw.front), apps: raw.apps.map(fix) };
    state.guiAt = now();
    return state.gui;
  }

  async function foreground() {
    const asn = (await call("/usr/bin/lsappinfo", ["front"], { timeout: 2000 })).trim();
    const info = /^ASN:/.test(asn) ? await call("/usr/bin/lsappinfo", ["info", "-only", "name,bundlepath", asn], { timeout: 2000 }) : "";
    const dir = /"LSBundlePath"="([^"]+)"/.exec(info)?.[1] || "";
    const title = /"LSDisplayName"="([^"]+)"/.exec(info)?.[1] || "";
    const key = bundleOf(dir)?.[2] || title;
    if (!key) {
      const { front } = await gui();
      return front ? [front.key, front.name, ref(bundleOf(front.path)?.[2] || front.name)].join("|") : "";
    }
    return [key.toLowerCase(), title || key, ref(key)].join("|");
  }

  const media = new MacMedia({
    jxa,
    script,
    tmpFile,
    now,
    running: async () => new Set((await processes()).map((p) => p.name.toLowerCase())),
  });

  const volumeNow = async () => P.parseVolume(await script("get volume settings"));
  const setVolume = (level) => script(`set volume output volume ${Math.max(0, Math.min(100, Math.round(level)))} output muted false`);

  async function hasAccess() {
    if (state.trusted && now() - state.trustedAt < 600000) return true;
    if (state.trusted === false && now() - state.trustedAt < 5000) return false;
    state.trusted = /^(true|1)$/.test((await jxa(TRUSTED).catch(() => "")).trim());
    state.trustedAt = now();
    return state.trusted;
  }

  async function needAccess() {
    if (await hasAccess()) return;
    if (!state.asked) {
      state.asked = true;
      jxa(ASK_TRUST).catch(() => {});
    }
    throw fail(tr("Zezwól Deckly na sterowanie w Ustawieniach systemowych, w części Prywatność i ochrona, Dostępność"));
  }

  const keys = {
    combo: async (combo) => {
      await needAccess();
      const mods = combo.filter((k) => MODS[k]).map((k) => MODS[k]);
      const codes = macKeys(combo.filter((k) => !MODS[k]));
      if (!codes.length || codes.includes(null)) throw fail(tr("Tego klawisza nie da się tu wysłać"));
      for (const c of codes) await script(PRESS.replace("%MODS%", mods.length ? ` using {${mods.join(", ")}}` : ""), [String(c)]);
    },
    send: () => Promise.reject(fail(tr("Ten skrót jest zapisany w starym formacie. Nagraj go jeszcze raz"))),
    type: async (text) => {
      await needAccess();
      if (/^[\x20-\x7e\n\t]*$/.test(text)) return script(TYPE, [marked(String(text).replace(/\n/g, "\r"))], SCRIPT_MS);
      const old = await clipboard.read().catch(() => "");
      await clipboard.write(text);
      await keys.combo(["WIN", "V"]);
      timers.setTimeout(() => clipboard.write(old).catch(() => {}), 600);
    },
  };

  const clipboard = {
    read: () => runner("/usr/bin/pbpaste", [], { env: { ...env, LC_CTYPE: "UTF-8" } }),
    write: (text) => runner("/usr/bin/pbcopy", [], { env: { ...env, LC_CTYPE: "UTF-8" }, input: String(text) }),
  };

  const mouse = {
    open: () => {
      if (state.mouse) return state.mouse;
      const child = spawnFn("/usr/bin/osascript", ["-l", "JavaScript", "-e", S.MOUSE_JXA], { env, stdio: ["pipe", "ignore", "ignore"] });
      const gone = () => {
        if (state.mouse === child) state.mouse = null;
      };
      child.stdin.on("error", () => {});
      child.on("error", gone);
      child.on("exit", gone);
      return (state.mouse = child);
    },
    close: () => {
      timers.clearTimeout(state.mouseTimer);
      state.mouse?.stdin.end();
      state.mouse = null;
    },
    warm: async () => {
      await needAccess();
      mouse.open();
    },
    run: async (ops) => {
      await needAccess();
      timers.clearTimeout(state.mouseTimer);
      state.mouseTimer = timers.setTimeout(mouse.close, IDLE_MS);
      await new Promise((resolve) => mouse.open().stdin.write(`${JSON.stringify(ops)}\n`, () => resolve()));
    },
  };

  const openFile = (args) => call("/usr/bin/open", args, { timeout: 10000 });

  async function open(target, args) {
    const t = expandPath(String(target || "").trim(), env);
    const extra = splitCommand(args);
    const tail = extra.length ? ["--args", ...extra] : [];
    const app = /^app:(.+)$/.exec(t);
    const known = apps.get(app ? app[1] : t);
    if (app && !known) throw fail(tr("Nie ma takiego programu na tym komputerze"), 404);
    if (known) return openFile(["-a", known.path, ...tail]);
    if (/^[a-z][a-z0-9+.-]{1,30}:/i.test(t)) return openFile([t]);
    if (t.startsWith("/")) {
      if (/\.app\/?$/.test(t)) return openFile(["-a", t, ...tail]);
      if (isFile(t) && isExecutable(t) && !/\.(command|tool)$/.test(t)) return launcher(t, extra, { env });
      if (isFile(t) || isDir(t)) return openFile([t]);
      throw fail(tr`Nie ma takiego pliku ani folderu: ${t}`, 404);
    }
    const file = which(t);
    if (file) return launcher(file, extra, { env });
    throw fail(tr("Nie ma takiego programu na tym komputerze"), 404);
  }

  async function close(names, force) {
    const wanted = new Set(names.map((n) => n.toLowerCase()));
    const uid = process.getuid?.();
    const all = (await processes()).filter((p) => wanted.has(p.name.toLowerCase()) && (uid === undefined || p.uid === uid) && p.pid !== process.pid);
    if (!all.length) return { found: 0, closed: 0 };
    const shown = force ? [] : (await gui().catch(() => ({ apps: [] }))).apps.filter((a) => wanted.has(a.key));
    if (shown.length) {
      state.gui = null;
      const out = await jxa('ObjC.import("AppKit"); function run(a) { let n = 0; for (const p of a) { const r = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(p)); if (!r.isNil() && r.terminate) n++; } return String(n); }', shown.map((a) => String(a.pid)));
      return { found: all.length, closed: Number(out) || 0 };
    }
    let closed = 0;
    for (const p of all) {
      try {
        process.kill(p.pid, force ? "SIGKILL" : "SIGTERM");
        closed++;
      } catch {
      }
    }
    return { found: all.length, closed };
  }

  async function sinks() {
    const out = await call(which("SwitchAudioSource"), ["-a", "-t", "output", "-f", "json"]);
    const cur = (await call(which("SwitchAudioSource"), ["-c", "-t", "output"])).trim();
    return out.split("\n").filter((l) => l.trim().startsWith("{")).map((l) => JSON.parse(l)).map((d) => ({ id: d.name, name: d.name, default: d.name === cur }));
  }

  const audio = {
    state: async () => ({ devices: which("SwitchAudioSource") ? await sinks() : [], apps: [], mic: await audio.micState() }),
    output: async (id) => {
      const hit = (which("SwitchAudioSource") ? await sinks() : []).find((s) => s.id === id);
      if (!hit) throw fail(tr("Nie ma takiego urządzenia (odłączone?)"), 404);
      await call(which("SwitchAudioSource"), ["-t", "output", "-s", hit.name]);
      return hit.name;
    },
    cycle: async () => {
      if (!which("SwitchAudioSource")) throw fail(tr("Ta akcja nie działa na tym komputerze"));
      const list = await sinks();
      if (list.length < 2) throw fail(tr("Jest tylko jedno urządzenie wyjścia"));
      return audio.output(list[(list.findIndex((s) => s.default) + 1) % list.length].id);
    },
    micState: async () => {
      const { input } = await volumeNow();
      return input === null ? -1 : Number(input === 0);
    },
    mic: async (mode) => {
      const { input } = await volumeNow();
      if (input === null) throw fail(tr("Nie znaleziono mikrofonu"));
      const mute = mode === "mute" ? true : mode === "unmute" ? false : input > 0;
      if (input > 0) state.micLevel = input;
      if (mute !== (input === 0)) await script(`set volume input volume ${mute ? 0 : state.micLevel}`);
      return mute;
    },
    appMute: () => Promise.reject(fail(tr("Ta akcja nie działa na tym komputerze"))),
    appLevel: () => Promise.reject(fail(tr("Ta akcja nie działa na tym komputerze"))),
  };

  const tell = (app, verb) => script(`tell application "${app}" to ${verb}`);
  const SYSTEM = {
    lock: async () => {
      await needAccess();
      await script('tell application "System Events" to key code 12 using {control down, command down}');
      return "OK";
    },
    displayoff: async () => (await call("/usr/bin/pmset", ["displaysleepnow"]), "OK"),
    sleep: async () => (await call("/usr/bin/pmset", ["sleepnow"]), "OK"),
    shutdown: async () => (off.plan(() => tell("System Events", "shut down")), tr("Wyłączanie za 5 s")),
    restart: async () => (off.plan(() => tell("System Events", "restart")), tr("Restart za 5 s")),
    abort: async () => (off.cancel(), tr("Anulowano")),
    emptybin: async () => (await tell("Finder", "empty trash"), "OK"),
    dnsflush: async () => (await call("/usr/bin/dscacheutil", ["-flushcache"]), tr("Wyczyszczono pamięć DNS")),
  };

  async function terminal(action) {
    const dir = action.dir ? expandPath(action.dir, env) : "";
    if (dir && !isDir(dir)) throw fail(`${tr("Nie ma folderu:")} ${dir}`);
    const shell = (SHELLS.includes(action.shell) && which(action.shell)) || (isExecutable(env.SHELL || "") ? env.SHELL : "/bin/zsh");
    const [sh, ...rest] = shellCommand({ dir, command: action.command || "", run: action.run, shell });
    const file = tmpFile(`deckly-${Math.random().toString(16).slice(2, 10)}.command`);
    fs.writeFileSync(file, `#!/bin/sh\nrm -f -- "$0"\nclear\nexec ${[sh, ...rest].map(shQuote).join(" ")}\n`, { mode: 0o700 });
    await openFile(["-a", apps.get(TERMINALS.find((n) => apps.get(n)))?.path || "Terminal", file]);
    return tr("Otwarto terminal");
  }

  async function stats() {
    const at = now();
    const [list, links, blocks] = await Promise.all([
      processes(),
      call("/usr/sbin/netstat", ["-ibn"]),
      call("/usr/sbin/ioreg", ["-r", "-w", "0", "-c", "IOBlockStorageDriver", "-k", "Statistics"]).catch(() => ""),
    ]);
    const cur = { at, ...P.parseBlockStats(blocks) };
    const prev = state.disk;
    state.disk = cur;
    const sec = prev ? (at - prev.at) / 1000 : 0;
    const rate = (a, b) => (sec > 0.1 && sec < 60 ? Math.max(0, (a - b) / sec) : 0);
    return { procs: list.map(({ pid, name, cpu, mem }) => ({ pid, name, cpu, mem })), net: P.parseNetstatLinks(links), diskR: prev ? rate(cur.read, prev.read) : 0, diskW: prev ? rate(cur.write, prev.write) : 0, diskIdle: null, cpuPerf: null };
  }

  async function volumes() {
    const out = [];
    for (const m of P.parseMountList(await call("/sbin/mount", []))) {
      try {
        const s = await fs.promises.statfs(m.dir);
        const size = Number(s.blocks) * Number(s.bsize);
        if (size > 0) out.push({ id: m.dir, label: m.dir === "/" ? "" : path.posix.basename(m.dir), fs: m.fs, size, free: Number(s.bavail) * Number(s.bsize), type: m.type });
      } catch {
      }
    }
    return out;
  }

  function memFree() {
    if (now() - state.memAt > MEM_MS) {
      state.memAt = now();
      call("/usr/bin/vm_stat", []).then((t) => (state.mem = P.parseVmStat(t, os.totalmem())), () => {});
    }
    return state.mem;
  }

  const gpu = {
    available: true,
    start: () => {
      state.gpuOn = true;
    },
    stop: () => {
      state.gpuOn = false;
    },
    setInterval: () => {},
    read: () => {
      if (state.gpuOn && now() - state.gpuAt > 900) {
        state.gpuAt = now();
        call("/usr/sbin/ioreg", ["-r", "-d", "1", "-w", "0", "-c", "IOAccelerator"]).then((t) => (state.gpu = P.parseGpuStats(t)), () => {});
      }
      if (!state.gpu) return null;
      return { name: state.gpuName || "Apple GPU", util: state.gpu.util, memUtil: null, memUsed: state.gpu.memUsed, memTotal: null, temp: null, power: null, powerLimit: null, fan: null, clock: null, memClock: null, clockMax: null };
    },
  };

  async function scanPorts() {
    return P.parseLsof(await call("/usr/sbin/lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-FpcPn"], { ok: "any", timeout: 8000 }));
  }

  const pc = {
    id: "macos",
    get can() {
      return {
        apps: true,
        windows: true,
        focus: true,
        layout: false,
        cliplog: false,
        media: true,
        mixer: false,
        outputs: Boolean(which("SwitchAudioSource")),
        mic: true,
        keys: true,
        mouse: true,
        clipboard: true,
        terminal: true,
        script: true,
        admin: false,
        fans: false,
        taskbar: false,
        tray: false,
        viz: false,
        shells: ["auto", ...SHELLS.filter((s) => which(s))],
        termWindows: ["window"],
        services: [],
        shortcuts: ["autostart"],
        system: ["lock", "displayoff", "sleep", "emptybin", "restart", "shutdown", "abort", "dnsflush"],
      };
    },
    needs: async () => ({
      session: "macOS",
      items: [
        { id: "access", ok: await hasAccess() },
        { id: "outputs", ok: Boolean(which("SwitchAudioSource")) },
      ],
      command: which("SwitchAudioSource") ? "" : "brew install switchaudio-osx",
    }),
    start: () => {
      procs.useApps((id) => (apps.get(id) ? [apps.get(id).name.toLowerCase()] : []));
      memFree();
      log(tr("Sterowanie komputerem gotowe"));
    },
    stop: () => {
      off.cancel();
      mouse.close();
      if (tmp.dir) fs.rmSync(tmp.dir, { recursive: true, force: true });
    },
    ready: true,
    hasMedia: true,

    media: {
      control: (key, position) => media.control(key, position),
      key: async (key) => {
        if (!MEDIA_CODES[key]) throw fail(tr("Nic teraz nie gra"));
        await jxa(S.MEDIA_KEY_JXA, [String(MEDIA_CODES[key])]);
      },
      art: () => media.art(),
      select: async (id) => media.select(id),
    },
    live: async () => {
      const safe = (p, fallback) => Promise.resolve(p).catch(() => fallback);
      const [vol, now_, fg] = await Promise.all([safe(volumeNow(), null), safe(media.live(), { available: false, active: false }), safe(foreground(), "")]);
      return {
        volume: vol && vol.level !== null ? { level: vol.level, muted: vol.muted } : null,
        mic: !vol || vol.input === null ? -1 : Number(vol.input === 0),
        media: now_,
        fg,
      };
    },

    volume: {
      set: setVolume,
      step: async (key, times = 1) => {
        const { level, muted } = await volumeNow();
        if (level === null) throw fail(tr("Dźwięk nie jest dostępny na tym komputerze"));
        if (key === "mute") return script(`set volume output muted ${!muted}`);
        return setVolume(level + (key === "up" ? 2 : -2) * times);
      },
      read: async () => {
        const { level, muted } = await volumeNow();
        return level === null ? null : { level, muted };
      },
    },
    audio,

    windows: {
      names: async () => new Set((await gui()).apps.map((a) => a.key)),
      focus: async (name) => {
        const a = (await gui()).apps.find((x) => x.key === String(name).toLowerCase());
        if (a) await openFile(["-a", a.path || a.name]);
        return Boolean(a);
      },
      focusTree: async (pid) => {
        const [list, { apps: shown }] = [await processes(), await gui()];
        let cur = list.find((p) => p.pid === Number(pid));
        for (let i = 0; cur && i < 12; i++) {
          const a = shown.find((x) => x.pid === cur.pid);
          if (a) {
            await openFile(["-a", a.path || a.name]);
            return true;
          }
          cur = list.find((p) => p.pid === cur.ppid);
        }
        return false;
      },
    },
    programs: {
      open,
      openAdmin: () => Promise.reject(fail(tr("Ta akcja nie działa na tym komputerze"))),
      close,
      pids: async (names) => (await processes()).filter((p) => names.includes(p.name.toLowerCase()) && p.uid === (process.getuid?.() ?? p.uid)).map((p) => p.pid),
    },

    keys,
    mouse: { warm: mouse.warm, run: mouse.run },
    clipboard,

    task: (action) => startTask(isExecutable(env.SHELL || "") && /\/(ba|z)?sh$/.test(env.SHELL) ? env.SHELL : "/bin/zsh", action, env),
    script: async (command) => (await runner(isExecutable(env.SHELL || "") ? env.SHELL : "/bin/zsh", ["-lc", command], { env, cwd: os.homedir(), timeout: SCRIPT_MS, group: true })).trim(),
    terminal,
    system: async (key) => (SYSTEM[key] ? SYSTEM[key]() : null),
    sense: async () => {
      const [idle, fg] = await Promise.all([call("/usr/sbin/ioreg", ["-r", "-d", "1", "-w", "0", "-c", "IOHIDSystem"]).then(P.idleOf, () => -1), foreground().catch(() => "")]);
      return `${idle}#${fg}`;
    },
    bootTime: async () => 0,
    extras: () => ["terminal", "plans", ...(apps.get("Spotify") ? ["spotify"] : [])],
    openUrl: (url) => openFile([url]),
    openVolume: (dir) => openFile([dir]),
    notify: (title, text) => script(NOTIFY, [marked(title), marked(text)]),

    apps: {
      list: async () => apps.list().map((a) => ({ n: a.name, id: a.id })),
      has: (id) => Boolean(apps.get(id)),
      ref,
      icon: async (r, px) => {
        const app = apps.get(String(r).replace(/^app:/, ""));
        const buf = app ? Buffer.from((await jxa(S.ICON_JXA, [app.path, String(px)])).trim(), "base64") : Buffer.alloc(0);
        if (buf.length < 100) throw new Error("icon");
        return buf;
      },
    },

    gpu: () => gpu,
    memFree,
    sys: {
      stats,
      net: async () => P.parseNetstatLinks(await call("/usr/sbin/netstat", ["-ibn"])),
      describe: async (names) => Object.fromEntries(names.map((n) => [n, apps.get(n)]).map(([n, a]) => [n, { d: a?.name || "", p: a ? ref(a.id) : "" }])),
      volumes,
      gpuMemory: () => Promise.reject(new Error("gpu")),
      hardware: async () => {
        const version = (await call("/usr/bin/sw_vers", ["-productVersion"]).catch(() => "")).trim();
        const hw = P.parseProfiler(await call("/usr/sbin/system_profiler", ["-json", "SPHardwareDataType", "SPDisplaysDataType", "SPStorageDataType", "SPAudioDataType"], { timeout: 30000 }), { version });
        state.gpuName = hw.gpus[0]?.name || "";
        hw.cpu.threads ||= os.cpus().length;
        Object.assign(hw.os, { arch: os.arch(), boot: new Date(now() - os.uptime() * 1000).toISOString() });
        const power = await call("/usr/bin/pmset", ["-g", "batt"]).catch(() => "");
        const charge = /InternalBattery[^\t]*\t(\d+)%/.exec(power);
        return { ...hw, volumes: await volumes(), nics: [], battery: charge ? { charge: Number(charge[1]), status: "" } : null };
      },
      cpuTemp: async () => "none",
    },

    ports: {
      scan: scanPorts,
      details: async (pids) => P.parsePsDetails(await call("/bin/ps", [...columns("pid", "lstart", "command"), "-p", pids.map(Number).join(",")], { ok: "any" })),
      kill: async (pid) => killTree(pid, await processes()),
    },
    services: async () => "",
    runElevated: () => Promise.reject(fail(tr("Ta akcja nie działa na tym komputerze"))),
    env,
  };
  return pc;
}

module.exports = { createMac, MacApps };
