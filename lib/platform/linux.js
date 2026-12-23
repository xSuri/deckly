"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const procs = require("../procs");
const { tr, N } = require("../i18n");
const { run, launch, startTask, createFinder, splitCommand, expandPath, imageType, listDir, isFile, isDir, isExecutable } = require("./exec");
const { DesktopApps, execArgs } = require("./xdg");
const { ProcFs } = require("./procfs");
const { Pulse } = require("./pulse");
const { Mpris } = require("./mpris");
const { AmdGpu } = require("./amdgpu");
const { chooseWm, clean } = require("./wm");
const { xdotoolInput, ydotoolInput, wtypeInput } = require("./input");
const { SHELLS, pickTerminal, terminalCommand } = require("./terminals");
const { hardware } = require("./linux-hardware");
const { killTree, LaterOnce, anyAddress, sleep, fail } = require("./posix");

const SCRIPT_MS = 20000;
const ENV_RETRY_MS = 5000;
const SESSION_VARS = ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_CURRENT_DESKTOP", "XDG_SESSION_TYPE", "XDG_SESSION_ID", "SWAYSOCK", "HYPRLAND_INSTANCE_SIGNATURE"];
const MEDIA_SYMS = { playpause: "XF86AudioPlay", next: "XF86AudioNext", prev: "XF86AudioPrev", stop: "XF86AudioStop" };
const PROFILES = {
  "power-high": ["performance", N("Plan: wysoka wydajność")],
  "power-balanced": ["balanced", N("Plan: zrównoważony")],
  "power-saver": ["power-saver", N("Plan: oszczędzanie energii")],
};
const LOCKERS = [
  ["org.gnome.ScreenSaver", "/org/gnome/ScreenSaver", "org.gnome.ScreenSaver"],
  ["org.freedesktop.ScreenSaver", "/ScreenSaver", "org.freedesktop.ScreenSaver"],
  ["org.freedesktop.ScreenSaver", "/org/freedesktop/ScreenSaver", "org.freedesktop.ScreenSaver"],
  ["org.cinnamon.ScreenSaver", "/org/cinnamon/ScreenSaver", "org.cinnamon.ScreenSaver"],
  ["org.mate.ScreenSaver", "/org/mate/ScreenSaver", "org.mate.ScreenSaver"],
];
const PACKAGES = {
  apt: { cmd: "sudo apt install", xdotool: "xdotool", wmctrl: "wmctrl", xprop: "x11-utils", pactl: "pulseaudio-utils", xclip: "xclip", wl: "wl-clipboard", ydotool: "ydotool", idle: "xprintidle", power: "power-profiles-daemon" },
  dnf: { cmd: "sudo dnf install", xdotool: "xdotool", wmctrl: "wmctrl", xprop: "xprop", pactl: "pulseaudio-utils", xclip: "xclip", wl: "wl-clipboard", ydotool: "ydotool", idle: "xprintidle", power: "power-profiles-daemon" },
  pacman: { cmd: "sudo pacman -S", xdotool: "xdotool", wmctrl: "wmctrl", xprop: "xorg-xprop", pactl: "libpulse", xclip: "xclip", wl: "wl-clipboard", ydotool: "ydotool", idle: "xprintidle", power: "power-profiles-daemon" },
  zypper: { cmd: "sudo zypper install", xdotool: "xdotool", wmctrl: "wmctrl", xprop: "xprop", pactl: "pulseaudio-utils", xclip: "xclip", wl: "wl-clipboard", ydotool: "ydotool", idle: "xprintidle", power: "power-profiles-daemon" },
};

function createLinux({ log = () => {}, env: baseEnv = process.env, proc = new ProcFs(), finder = null, runner = run, launcher = launch, timers = { setTimeout, clearTimeout }, offDelay = 5000 } = {}) {
  const env = { ...baseEnv };
  const which = finder || createFinder({ env });
  const apps = new DesktopApps({ env, which });
  let envAt = 0;
  let ready = false;
  let input = null;

  const off = new LaterOnce({ delay: offDelay, timers, onError: (err) => log(err.message) });

  const call = (file, args, opts = {}) => runner(file, args, { env: { ...env, LC_ALL: "C.UTF-8" }, ...opts });
  const tool = (name) => {
    const file = which(name);
    return file ? (args, timeout) => call(file, args, timeout ? { timeout } : {}) : null;
  };
  const wayland = () => Boolean(env.WAYLAND_DISPLAY) || env.XDG_SESSION_TYPE === "wayland";

  async function sessionEnv() {
    if ((env.DISPLAY || env.WAYLAND_DISPLAY) && env.DBUS_SESSION_BUS_ADDRESS) return;
    if (Date.now() - envAt < ENV_RETRY_MS) return;
    envAt = Date.now();
    const uid = process.getuid?.();
    if (!env.XDG_RUNTIME_DIR && isDir(`/run/user/${uid}`)) env.XDG_RUNTIME_DIR = `/run/user/${uid}`;
    if (!env.DBUS_SESSION_BUS_ADDRESS && env.XDG_RUNTIME_DIR) env.DBUS_SESSION_BUS_ADDRESS = `unix:path=${env.XDG_RUNTIME_DIR}/bus`;
    try {
      const out = await tool("systemctl")(["--user", "show-environment"], 3000);
      for (const line of out.split("\n")) {
        const m = /^([A-Z_]+)=(.*)$/.exec(line);
        if (m && SESSION_VARS.includes(m[1]) && !env[m[1]]) env[m[1]] = m[2];
      }
    } catch {
    }
  }

  const busctl = (args) => call(which("busctl"), ["--user", "--json=short", ...args], { timeout: 3000 });
  const mpris = new Mpris({ busctl });
  const ref = (entry) => (entry ? `app:${entry.id}` : "");
  const pulse = () =>
    new Pulse({
      pactl: tool("pactl"),
      wpctl: tool("wpctl"),
      nameFor: (key, fallback) => {
        const e = apps.byProcess(key);
        return { name: e?.name || fallback, path: ref(e) };
      },
    });
  const wm = () => chooseWm({ env, tool });
  const seesAllWindows = () => !wayland() || wm()?.id !== "x11";

  let ydotoolAsked = null;
  let ydotoolOld = false;
  async function ydotoolReady() {
    if (!which("ydotool")) return false;
    ydotoolAsked ??= call(which("ydotool"), ["--help"], { ok: "any", timeout: 2000 }).then(
      (t) => {
        const good = /\bbakers\b|\bstdin\b/.test(t);
        ydotoolOld = !good && /\brecorder\b/.test(t);
        return good;
      },
      () => false
    );
    return ydotoolAsked;
  }

  const waylandKeys = () => Boolean(which("wtype") || (which("ydotool") && !ydotoolOld));

  async function ydotoolTrouble() {
    if (!wayland() || which("wtype") || !which("ydotool")) return "";
    ydotoolAsked = null;
    if (!(await ydotoolReady())) return ydotoolOld ? "old" : "";
    const socket = env.YDOTOOL_SOCKET || path.posix.join(env.XDG_RUNTIME_DIR || "/tmp", ".ydotool_socket");
    return fs.existsSync(socket) ? "" : "off";
  }

  async function keyboard() {
    if (input) return input;
    const ydo = tool("ydotool");
    const wtype = tool("wtype");
    if (wayland() && ydo && (await ydotoolReady())) input = ydotoolInput({ run: ydo, wtype, paste: which("wl-copy") ? clipboard.write : null });
    else if (wayland() && wtype) input = wtypeInput({ run: wtype });
    else if (env.DISPLAY && which("xdotool")) input = xdotoolInput({ file: which("xdotool"), env, run: tool("xdotool") });
    if (!input) throw fail(wayland() ? tr("Sterowanie klawiaturą i myszą wymaga programu ydotool") : tr("Sterowanie klawiaturą i myszą wymaga programu xdotool"));
    return input;
  }

  async function pointer() {
    const dev = await keyboard();
    if (dev.mouse) return dev;
    if (env.DISPLAY && which("xdotool")) return (input = { ...dev, ...xdotoolInput({ file: which("xdotool"), env, run: tool("xdotool") }), combo: dev.combo, type: dev.type });
    throw fail(tr("Sterowanie klawiaturą i myszą wymaga programu ydotool"));
  }

  const clipboard = {
    read: async () => {
      if (wayland() && which("wl-paste")) return call(which("wl-paste"), ["-n", "-t", "text"], { ok: "any" });
      if (which("xclip")) return call(which("xclip"), ["-selection", "clipboard", "-o"], { ok: "any" });
      if (which("xsel")) return call(which("xsel"), ["-b", "-o"], { ok: "any" });
      throw fail(wayland() ? tr("Schowek wymaga programu wl-clipboard") : tr("Schowek wymaga programu xclip"));
    },
    write: async (text) => {
      const [file, args] = wayland() && which("wl-copy") ? [which("wl-copy"), []] : which("xclip") ? [which("xclip"), ["-selection", "clipboard", "-i"]] : [which("xsel"), ["-b", "-i"]];
      if (!file) throw fail(wayland() ? tr("Schowek wymaga programu wl-clipboard") : tr("Schowek wymaga programu xclip"));
      await launch(file, args, { env, input: text });
    },
  };

  const processNames = (list) => new Set(list.filter((p) => proc.mine(p.pid)).map((p) => p.name.toLowerCase()));
  const commOf = (pid, list) => list.find((p) => p.pid === pid)?.name.toLowerCase() || "";

  async function openWindows() {
    const m = wm();
    if (!m) return null;
    const [list, ps] = [await m.list(), proc.processes()];
    return list.map((w) => ({ ...w, names: [...new Set([...w.names, commOf(w.pid, ps)].filter(Boolean))] }));
  }

  async function foreground() {
    const m = wm();
    const w = m && (await m.active());
    if (!w) return "";
    const name = w.names.at(-1) || commOf(w.pid, proc.processes());
    const entry = w.names.map((n) => apps.byProcess(n)).find(Boolean);
    return [name, clean(entry?.name || w.title), ref(entry)].join("|");
  }

  const spawnApp = (args, opts = {}) => launcher(args[0], args.slice(1), { env, ...opts });

  async function openWith(target) {
    const opener = which("xdg-open") || which("gio");
    if (!opener) throw fail(tr("Otwieranie plików i stron wymaga programu xdg-utils"));
    await spawnApp([opener, ...(opener.endsWith("/gio") ? ["open"] : []), target], { watch: 1500 });
  }

  async function startEntry(entry, extra = []) {
    const args = [...execArgs(entry, entry.file), ...extra];
    const file = args[0] && which(args[0]);
    if (!file) throw fail(tr("Nie ma takiego programu na tym komputerze"), 404);
    const full = [file, ...args.slice(1)];
    if (!entry.terminal) return spawnApp(full, { cwd: entry.dir && isDir(entry.dir) ? entry.dir : os.homedir() });
    const term = pickTerminal({ env, which });
    if (!term) throw fail(tr("Nie ma programu terminala na tym komputerze"));
    return spawnApp([term.file, ...term.run, ...full]);
  }

  async function open(target, args) {
    await sessionEnv();
    const t = expandPath(String(target || "").trim(), env);
    const extra = splitCommand(args);
    const app = /^app:(.+)$/.exec(t);
    if (app) {
      const entry = apps.get(app[1]);
      if (!entry) throw fail(tr("Nie ma takiego programu na tym komputerze"), 404);
      return startEntry(entry, extra);
    }
    if (/^[a-z][a-z0-9+.-]{1,30}:/i.test(t) && !/^(shell|ms-[\w-]+):/i.test(t)) return openWith(t);
    if (t.startsWith("/")) {
      if (isDir(t)) return openWith(t);
      if (isExecutable(t)) return spawnApp([t, ...extra]);
      if (isFile(t)) return openWith(t);
      throw fail(tr`Nie ma takiego pliku ani folderu: ${t}`, 404);
    }
    const file = which(t);
    if (file) return spawnApp([file, ...extra]);
    const entry = apps.get(t) || apps.byProcess(t);
    if (entry) return startEntry(entry, extra);
    throw fail(tr("Nie ma takiego programu na tym komputerze"), 404);
  }

  async function close(names, force) {
    const wanted = new Set(names.map((n) => n.toLowerCase()));
    const all = proc.processes().filter((p) => wanted.has(p.name.toLowerCase()) && proc.mine(p.pid) && p.pid !== process.pid);
    const wins = force ? null : await openWindows().catch(() => null);
    const hit = (wins || []).filter((w) => w.names.some((n) => wanted.has(n)));
    if (hit.length) {
      const m = wm();
      for (const w of hit) await m.close(w);
      return { found: Math.max(all.length, hit.length), closed: hit.length };
    }
    if (wins && seesAllWindows() && all.length) return { found: all.length, closed: 0 };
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

  async function lock() {
    for (const [dest, at, iface] of which("busctl") ? LOCKERS : []) {
      try {
        await call(which("busctl"), ["--user", "call", dest, at, iface, "Lock"], { timeout: 3000 });
        return "OK";
      } catch {
      }
    }
    const login = tool("loginctl");
    if (login) {
      const id = (env.XDG_SESSION_ID || (await login(["show-user", String(process.getuid()), "-p", "Display", "--value"]).catch(() => ""))).trim();
      try {
        await login(["lock-session", ...(id ? [id] : [])]);
        return "OK";
      } catch {
      }
    }
    const xdg = tool("xdg-screensaver");
    if (!xdg) throw fail(tr("Ten system nie pozwala zablokować ekranu z panelu"));
    await xdg(["lock"]);
    return "OK";
  }

  async function displayOff() {
    await sleep(500);
    if (env.SWAYSOCK && which("swaymsg")) await tool("swaymsg")(["output", "*", "power", "off"]);
    else if (env.HYPRLAND_INSTANCE_SIGNATURE && which("hyprctl")) await tool("hyprctl")(["dispatch", "dpms", "off"]);
    else if (wayland() && /KDE/i.test(env.XDG_CURRENT_DESKTOP || "") && which("kscreen-doctor")) await tool("kscreen-doctor")(["--dpms", "off"]);
    else if (wayland() && which("busctl")) await call(which("busctl"), ["--user", "set-property", "org.gnome.Mutter.DisplayConfig", "/org/gnome/Mutter/DisplayConfig", "org.gnome.Mutter.DisplayConfig", "PowerSaveMode", "i", "3"]);
    else if (which("xset")) await tool("xset")(["dpms", "force", "off"]);
    else throw fail(tr("Ta akcja nie działa na tym komputerze"));
    return "OK";
  }

  function offLater(verb, text) {
    off.plan(() => tool("systemctl")?.([verb]) ?? tool("loginctl")?.([verb]));
    return text;
  }

  async function emptyTrash() {
    if (which("gio")) return void (await tool("gio")(["trash", "--empty"], SCRIPT_MS));
    const dir = path.posix.join(env.XDG_DATA_HOME || path.posix.join(os.homedir(), ".local/share"), "Trash");
    for (const sub of ["files", "info"]) {
      for (const f of listDir(path.posix.join(dir, sub))) await fs.promises.rm(path.posix.join(dir, sub, f), { recursive: true, force: true });
    }
  }

  const SYSTEM = {
    lock,
    displayoff: displayOff,
    sleep: async () => (await tool("systemctl")(["suspend"]), "OK"),
    shutdown: async () => offLater("poweroff", tr("Wyłączanie za 5 s")),
    restart: async () => offLater("reboot", tr("Restart za 5 s")),
    abort: async () => {
      off.cancel();
      return tr("Anulowano");
    },
    emptybin: async () => (await emptyTrash(), "OK"),
    dnsflush: async () => (await tool("resolvectl")(["flush-caches"]), tr("Wyczyszczono pamięć DNS")),
  };
  for (const [key, [profile, text]] of Object.entries(PROFILES)) SYSTEM[key] = async () => (await tool("powerprofilesctl")(["set", profile]), tr(text));

  function systemKeys() {
    const keys = ["lock", "displayoff", "emptybin"];
    if (which("systemctl")) keys.push("sleep", "restart", "shutdown", "abort");
    if (which("resolvectl")) keys.push("dnsflush");
    if (which("powerprofilesctl")) keys.push("power-high", "power-balanced", "power-saver");
    return keys;
  }

  async function idleMs() {
    if (!wayland() && env.DISPLAY && which("xprintidle")) return Number((await tool("xprintidle")([])).trim());
    if (which("busctl")) {
      try {
        const out = await call(which("busctl"), ["--user", "call", "org.gnome.Mutter.IdleMonitor", "/org/gnome/Mutter/IdleMonitor/Core", "org.gnome.Mutter.IdleMonitor", "GetIdletime"], { timeout: 2000 });
        return Number(out.trim().split(/\s+/).pop());
      } catch {
      }
    }
    const login = tool("loginctl");
    if (!login) return -1;
    const id = (env.XDG_SESSION_ID || (await login(["show-user", String(process.getuid()), "-p", "Display", "--value"]))).trim();
    if (!id) return -1;
    const out = await login(["show-session", id, "-p", "IdleHint", "-p", "IdleSinceHint"]);
    if (!/IdleHint=yes/.test(out)) return 0;
    const since = Number(/IdleSinceHint=(\d+)/.exec(out)?.[1]) / 1000;
    return since > 0 ? Math.max(0, Date.now() - since) : -1;
  }

  function parseSs(text) {
    const sockets = [];
    const names = new Map();
    for (const line of String(text).split("\n")) {
      const p = line.trim().split(/\s+/);
      const at = p[3]?.lastIndexOf(":") ?? -1;
      if (at < 0) continue;
      const addr = anyAddress(p[3].slice(0, at).replace(/%.*$/, ""));
      for (const m of line.matchAll(/\("([^"]+)",pid=(\d+),fd=\d+\)/g)) {
        sockets.push({ addr, port: Number(p[3].slice(at + 1)), pid: Number(m[2]) });
        names.set(Number(m[2]), m[1].toLowerCase());
      }
    }
    return { sockets, names };
  }

  async function scanPorts() {
    const found = parseSs(await tool("ss")(["-H", "-l", "-t", "-n", "-p"]));
    for (const pid of found.names.keys()) {
      const main = path.posix.basename(proc.command(pid)[0] || "").toLowerCase();
      if (/^(node|deno|bun|php|ruby|java|dotnet)$/.test(main)) found.names.set(pid, main);
      else if (/^python[\d.]*$/.test(main)) found.names.set(pid, "python");
    }
    return found;
  }

  async function needs() {
    await sessionEnv();
    const pm = ["apt", "dnf", "pacman", "zypper"].find((p) => which(p)) || "";
    const pk = PACKAGES[pm] || PACKAGES.apt;
    const wl = wayland();
    const trouble = await ydotoolTrouble();
    const inputOk = wl ? waylandKeys() && !trouble : Boolean(which("xdotool"));
    const items = [
      { id: "media", ok: Boolean(which("busctl")), pkg: "" },
      { id: "mixer", ok: Boolean(which("pactl")), pkg: pk.pactl },
      { id: "keys", ok: inputOk, pkg: wl ? (trouble ? "" : pk.ydotool) : pk.xdotool, why: trouble },
      { id: "windows", ok: Boolean(wm()), pkg: env.SWAYSOCK || env.HYPRLAND_INSTANCE_SIGNATURE ? "" : pk.wmctrl },
      { id: "clipboard", ok: Boolean(wl ? which("wl-copy") : which("xclip") || which("xsel")), pkg: wl ? pk.wl : pk.xclip },
      { id: "power", ok: Boolean(which("powerprofilesctl")), pkg: pk.power },
    ];
    const missing = [...new Set(items.filter((i) => !i.ok && i.pkg).map((i) => i.pkg))];
    return { session: wl ? "Wayland" : "X11", items: items.map(({ id, ok, why }) => ({ id, ok, ...(why ? { why } : {}) })), command: missing.length ? `${pk.cmd} ${missing.join(" ")}` : "" };
  }

  const shells = () => ["auto", ...SHELLS.filter((s) => which(s))];
  const pc = {
    id: "linux",
    get can() {
      const audio = Boolean(which("pactl"));
      const keys = wayland() ? waylandKeys() : Boolean(env.DISPLAY && which("xdotool"));
      return {
        apps: true,
        windows: Boolean(wm()),
        focus: Boolean(wm()),
        layout: false,
        cliplog: false,
        media: Boolean(which("busctl")),
        mixer: audio,
        outputs: audio,
        mic: audio || Boolean(which("wpctl")),
        keys,
        mouse: wayland() ? Boolean((which("ydotool") && !ydotoolOld) || (env.DISPLAY && which("xdotool"))) : keys,
        clipboard: Boolean(which("wl-copy") || which("xclip") || which("xsel")),
        terminal: Boolean(pickTerminal({ env, which })),
        script: true,
        admin: false,
        fans: false,
        taskbar: false,
        tray: false,
        viz: false,
        shells: shells(),
        termWindows: ["tab", "window"],
        services: [],
        shortcuts: ["autostart", "startmenu"],
        system: systemKeys(),
      };
    },
    needs,
    start: () => {
      procs.useApps((id) => apps.names(id));
      sessionEnv()
        .then(() => wayland() && ydotoolReady())
        .catch(() => {})
        .finally(() => {
          ready = true;
          log(tr("Sterowanie komputerem gotowe"));
        });
    },
    stop: () => {
      off.cancel();
      input?.close();
    },
    get ready() {
      return ready;
    },
    get hasMedia() {
      return Boolean(which("busctl"));
    },

    media: {
      control: (key, position) => mpris.control(key, position),
      key: async (key) => {
        const dev = await keyboard().catch(() => null);
        if (!dev) throw fail(tr("Nic teraz nie gra"));
        await dev.mediaKey(MEDIA_SYMS[key]);
      },
      art: () => mpris.art(),
      select: async (id) => mpris.select(id),
    },
    live: async () => {
      await sessionEnv();
      const safe = (p, fallback) => Promise.resolve(p).catch(() => fallback);
      const [sound, media, fg] = await Promise.all([
        safe(pulse().live(), { volume: null, mic: -1 }),
        which("busctl") ? safe(mpris.live(), { available: false, active: false }) : { available: false, active: false },
        safe(foreground(), ""),
      ]);
      return { ...sound, media, fg };
    },

    volume: {
      set: (level) => pulse().set(level),
      step: (key, times) => pulse().step(key, times),
      read: () => pulse().read(),
    },
    audio: {
      state: () => pulse().state(),
      output: (id) => pulse().output(id),
      cycle: () => pulse().cycle(),
      mic: (mode) => pulse().mic(mode),
      micState: () => pulse().micState(),
      appMute: (key, mode) => pulse().appMute(key, mode),
      appLevel: (key, level) => pulse().appLevel(key, level),
    },

    windows: {
      names: async () => {
        const wins = await openWindows().catch(() => null);
        const shown = new Set((wins || []).flatMap((w) => w.names));
        return wins && seesAllWindows() ? shown : new Set([...shown, ...processNames(proc.processes())]);
      },
      focus: async (name) => {
        const low = String(name).toLowerCase();
        const w = (await openWindows())?.find((x) => x.names.includes(low));
        if (w) await wm().focus(w);
        return Boolean(w);
      },
      focusTree: async (pid, hint) => {
        const chain = proc.parents(pid);
        const mine = ((await openWindows()) || []).filter((w) => chain.includes(w.pid));
        const w = mine.find((x) => hint && x.title.toLowerCase().includes(String(hint).toLowerCase())) || mine[0];
        if (w) await wm().focus(w);
        return Boolean(w);
      },
    },
    programs: {
      open,
      openAdmin: () => Promise.reject(fail(tr("Ta akcja nie działa na tym komputerze"))),
      close,
      pids: async (names) => proc.processes().filter((p) => names.includes(p.name.toLowerCase()) && proc.mine(p.pid)).map((p) => p.pid),
    },

    keys: {
      combo: async (combo) => (await keyboard()).combo(combo),
      send: () => Promise.reject(fail(tr("Ten skrót jest zapisany w starym formacie. Nagraj go jeszcze raz"))),
      type: async (text) => (await keyboard()).type(text),
    },
    mouse: {
      warm: async () => (await pointer()).warm(),
      run: async (ops) => (await pointer()).mouse(ops),
    },
    clipboard,

    script: async (command) => (await runner(which("bash") || "/bin/sh", ["-c", command], { env, cwd: os.homedir(), timeout: SCRIPT_MS, group: true })).trim(),
    task: async (action) => {
      await sessionEnv();
      return startTask((isExecutable(env.SHELL || "") && /\/(ba|z)?sh$/.test(env.SHELL) && env.SHELL) || which("bash") || "/bin/sh", action, env);
    },
    terminal: async (action) => {
      await sessionEnv();
      const term = pickTerminal({ env, which });
      if (!term) throw fail(tr("Nie ma programu terminala na tym komputerze"));
      const dir = action.dir ? expandPath(action.dir, env) : "";
      if (dir && !isDir(dir)) throw fail(`${tr("Nie ma folderu:")} ${dir}`);
      const wanted = SHELLS.includes(action.shell) ? which(action.shell) : "";
      const shell = wanted || (isExecutable(env.SHELL || "") ? env.SHELL : "") || which("bash") || "/bin/sh";
      const [file, ...args] = terminalCommand(term, { ...action, dir }, shell);
      await launcher(file, args, { env, cwd: dir || os.homedir() });
      return tr("Otwarto terminal");
    },
    system: async (key) => {
      await sessionEnv();
      return SYSTEM[key] ? SYSTEM[key]() : null;
    },
    sense: async () => {
      const [idle, fg] = await Promise.all([idleMs().catch(() => -1), foreground().catch(() => "")]);
      return `${Number.isFinite(idle) ? Math.round(idle) : -1}#${fg}`;
    },
    bootTime: async () => 0,
    extras: () => ["terminal", "plans", ...(["spotify", "com.spotify.client", "spotify_spotify"].some((id) => apps.get(id)) ? ["spotify"] : [])],
    openUrl: (url) => openWith(url),
    openVolume: (dir) => openWith(dir),
    notify: (title, text) => call(which("busctl"), ["--user", "call", "org.freedesktop.Notifications", "/org/freedesktop/Notifications", "org.freedesktop.Notifications", "Notify", "susssasa{sv}i", "Deckly", "0", "", String(title), String(text || ""), "0", "0", "8000"]),

    apps: {
      list: async () => apps.list().map((a) => ({ n: a.name, id: a.id })),
      has: (id) => Boolean(apps.get(id)),
      ref: (id) => `app:${id}`,
      icon: async (r, px) => {
        const buf = apps.icon(r, px);
        if (!buf || !imageType(buf)) throw new Error("icon");
        return buf;
      },
    },

    gpu: () => {
      const card = new AmdGpu({});
      return !which("nvidia-smi") && card.available ? card : null;
    },
    sys: {
      stats: async () => proc.stats(),
      net: async () => proc.net(),
      describe: async (names) => Object.fromEntries(names.map((n) => [n, apps.byProcess(n)]).map(([n, e]) => [n, { d: e?.name || "", p: ref(e) }])),
      volumes: () => proc.volumes(),
      gpuMemory: () => Promise.reject(new Error("gpu")),
      hardware: async () => {
        const audio = pulse();
        return hardware({ tool, volumes: () => proc.volumes(), sinks: async () => (await audio.state()).devices.map((d) => d.name), gpuName: () => "" });
      },
      cpuTemp: async () => proc.cpuTemp(),
    },

    ports: {
      scan: scanPorts,
      details: async (pids) => {
        const boot = proc.bootAt();
        const starts = new Map(proc.processes().map((p) => [p.pid, p.start]));
        return pids.map((pid) => ({ pid, started: starts.has(pid) ? boot + (starts.get(pid) / proc.tick) * 1000 : 0, cmd: proc.command(pid).map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ") }));
      },
      kill: (pid) => killTree(pid, proc.processes()),
    },
    services: async () => "",
    runElevated: () => Promise.reject(fail(tr("Ta akcja nie działa na tym komputerze"))),
    parseSs,
    env,
  };
  return pc;
}

module.exports = { createLinux };
