"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const UNIX = process.platform !== "win32";
const ROOT = path.join(__dirname, "..");
const tempDir = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-unix-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test("trzy systemy dają ten sam zestaw części i te same znaczniki możliwości", () => {
  const { createComputer } = require("../lib/platform");
  const quiet = { log: () => {} };
  const [win, linux, mac] = ["windows", "linux", "macos"].map((id) => createComputer(id, quiet));
  assert.deepEqual([win.id, linux.id, mac.id], ["windows", "linux", "macos"]);
  for (const part of ["needs", "start", "stop", "media", "live", "volume", "audio", "windows", "programs", "keys", "mouse", "clipboard", "script", "terminal", "task", "system", "sense", "bootTime", "extras", "openUrl", "openVolume", "apps", "sys", "ports", "services", "runElevated"]) {
    for (const pc of [win, linux, mac]) assert.ok(part in pc, `${pc.id}: ${part}`);
  }
  for (const pc of [win, linux, mac]) assert.deepEqual(Object.keys(pc.programs).sort(), ["close", "open", "openAdmin", "pids"], pc.id);
  const flags = (pc) => Object.keys(pc.can).sort();
  assert.deepEqual(flags(linux), flags(win));
  assert.deepEqual(flags(mac), flags(win));
  for (const pc of [linux, mac]) {
    assert.equal(pc.can.admin, false);
    assert.equal(pc.can.fans, false);
    assert.equal(pc.can.tray, false);
    assert.deepEqual(pc.can.services, []);
    assert.ok(!pc.can.system.some((key) => /fix$/.test(key)), "naprawy z trybu administratora tylko w Windows");
  }
});

test("mapa klawiszy zna każdy klawisz, a panel chowa na Macu te, których tam nie ma", async () => {
  const { VK } = require("../lib/keys");
  const { KEYS, xKeys, evKeys, macKeys } = require("../lib/platform/keymap");
  for (const key of Object.keys(VK)) {
    assert.ok(KEYS[key], key);
    assert.equal(typeof xKeys([key])[0], "string", key);
    assert.equal(typeof evKeys([key])[0], "number", key);
  }
  const source = fs.readFileSync(path.join(ROOT, "public", "js", "action-types.js"), "utf8");
  const [, body, flags] = /const MAC_LACKS = \/(.+)\/(\w*);/.exec(source);
  const lacks = new RegExp(body, flags);
  for (const key of Object.keys(VK)) assert.equal(macKeys([key])[0] === null, lacks.test(key), key);
  assert.deepEqual(xKeys(["CTRL", "C"]), ["Control_L", "c"]);
  assert.deepEqual(evKeys(["WIN", "F12"]), [125, 88]);
  assert.deepEqual(macKeys(["WIN", "V"]), [55, 9]);
});

test("multimedia przez MPRIS: odczyt, sterowanie i przewijanie", async () => {
  const { Mpris, playerId } = require("../lib/platform/mpris");
  const box = (type, data) => ({ type, data });
  const bus = "org.mpris.MediaPlayer2.spotify";
  const props = {
    PlaybackStatus: box("s", "Playing"), CanControl: box("b", true), CanSeek: box("b", true), CanGoNext: box("b", true), CanGoPrevious: box("b", false),
    Shuffle: box("b", false), LoopStatus: box("s", "Playlist"), Position: box("x", 12500000),
    Metadata: box("a{sv}", { "xesam:title": box("s", "Utwór"), "xesam:artist": box("as", ["Ala", "Ola"]), "mpris:length": box("x", 180000000), "mpris:trackid": box("o", "/a/b/1"), "mpris:artUrl": box("s", "file:///x.png") }),
  };
  const sent = [];
  const busctl = async (args) => {
    if (args.includes("ListNames")) return JSON.stringify({ type: "as", data: [["org.freedesktop.DBus", "org.mpris.MediaPlayer2.playerctld", bus]] });
    if (args.includes("GetAll")) return JSON.stringify({ type: "a{sv}", data: [args.at(-1) === "org.mpris.MediaPlayer2" ? { DesktopEntry: box("s", "spotify") } : props] });
    sent.push(args);
    return "{}";
  };
  const player = new Mpris({ busctl, art: async (url) => url, now: () => 1000 });
  const now = await player.live();
  assert.equal(now.title, "Utwór");
  assert.equal(now.artist, "Ala, Ola");
  assert.deepEqual([now.app, now.status, now.position, now.duration, now.repeat, now.canPrev], ["spotify", "playing", 12.5, 180, "list", false]);
  assert.deepEqual(now.sessions, [{ id: "spotify", status: "playing" }], "pośrednik playerctld nie liczy się jako odtwarzacz");
  assert.equal(await player.control("prev"), "refused");
  assert.equal(await player.control("repeat"), "ok");
  assert.deepEqual(sent.at(-1).slice(-3), ["LoopStatus", "s", "Track"]);
  assert.equal(await player.control("seek", 30), "ok");
  assert.deepEqual(sent.at(-1).slice(-4), ["SetPosition", "ox", "/a/b/1", "30000000"]);
  assert.equal(await player.art(), "file:///x.png");
  assert.equal(playerId("org.mpris.MediaPlayer2.firefox.instance_1_23", {}), "firefox");
});

test("dźwięk przez pactl: programy razem, urządzenie tylko z listy", async () => {
  const { Pulse, groupStreams, levelOf } = require("../lib/platform/pulse");
  const vol = (n) => ({ left: { value_percent: `${n}%` }, right: { value_percent: `${n}%` } });
  assert.equal(levelOf(vol(140)), 100);
  const inputs = [
    { index: 1, mute: false, corked: true, volume: vol(40), properties: { "application.process.binary": "/usr/bin/firefox", "application.name": "Firefox" } },
    { index: 2, mute: true, corked: false, volume: vol(70), properties: { "application.process.binary": "firefox", "application.name": "Firefox" } },
    { index: 3, mute: false, corked: false, volume: vol(50), properties: { "media.role": "event" } },
  ];
  const groups = groupStreams(inputs);
  assert.deepEqual(groups.map((g) => [g.key, g.level, g.muted, g.active]), [["firefox", 70, false, true], ["_system", 50, false, true]]);
  const sent = [];
  const answers = { info: { default_sink_name: "a", default_source_name: "m" }, sinks: [{ name: "a", description: "Głośniki", volume: vol(30), mute: false }, { name: "b", description: "Słuchawki", volume: vol(60), mute: false }], sources: [{ name: "m", mute: true }], "sink-inputs": inputs };
  const pulse = new Pulse({ pactl: async (args) => (args[0] === "-f" ? JSON.stringify(answers[args.at(-1)]) : void sent.push(args)), nameFor: (key, name) => ({ name, path: "" }) });
  assert.deepEqual(await pulse.live(), { volume: { level: 30, muted: false }, mic: 1 });
  assert.equal(await pulse.cycle(), "Słuchawki");
  assert.deepEqual(sent[0], ["set-default-sink", "b"]);
  await assert.rejects(pulse.output("--help"), (err) => err.status === 404);
});

test("dane o komputerze z /proc: procesy, dyski, sieć, dyski do pokazania", () => {
  const { parseStat, parseNetDev, parseDiskStats, parseMounts } = require("../lib/platform/procfs");
  const stat = parseStat("1234 (Web (Content) x) S 10 1234 1234 0 -1 4194560 1 0 0 0 250 50 0 0 20 0 5 0 98765 123456789 2048 184467");
  assert.deepEqual(stat, { pid: 1234, comm: "Web (Content) x", ppid: 10, ticks: 300, start: 98765, pages: 2048 });
  const net = parseNetDev("Inter-|\n face |\n    lo: 1 2 3 4 5 6 7 8 9\n  eth0: 1000 2 0 0 0 0 0 0 2000 3 0 0 0 0 0 0\n");
  assert.deepEqual(net.map((n) => [n.n, n.rx, n.tx]), [["eth0", 1000, 2000]]);
  const disk = parseDiskStats("8 0 sda 10 0 8 5 20 0 16 5 0 77 10\n8 1 sda1 10 0 8 5 20 0 16 5 0 77 10\n7 0 loop0 1 0 8 5 20 0 16 5 0 77 10\n");
  assert.deepEqual([disk.read, disk.write, Object.keys(disk.busy)], [4096, 8192, ["sda"]], "partycje i pętle nie liczą się drugi raz");
  const mounts = parseMounts("/dev/sda2 / ext4 rw 0 0\n/dev/sda1 /boot/efi vfat rw 0 0\n/dev/sdb1 /media/ja/Mój\\040dysk ntfs3 rw 0 0\ntmpfs /run tmpfs rw 0 0\n/dev/loop1 /snap/core squashfs ro 0 0\nnas:/x /mnt/nas nfs4 rw 0 0\n/dev/sda2 /home ext4 rw 0 0\n");
  assert.deepEqual(mounts.map((m) => [m.dir, m.type]), [["/", 3], ["/media/ja/Mój dysk", 2], ["/mnt/nas", 4]]);
});

test("aplikacje z plików .desktop: nazwa w języku, polecenie bez powłoki, nazwy procesów", () => {
  const { parseEntry, execArgs, execNames } = require("../lib/platform/xdg");
  const entry = parseEntry("[Desktop Entry]\nType=Application\nName=Files\nName[de]=Dateien\nExec=env FOO=1 nautilus --new-window %U\nIcon=org.gnome.Nautilus\n\n[Desktop Action new]\nName=Other\nExec=rm -rf /\n", "de");
  assert.equal(entry.name, "Dateien");
  assert.deepEqual(execArgs(entry), ["env", "FOO=1", "nautilus", "--new-window"]);
  assert.deepEqual(execNames(entry, "org.gnome.Nautilus"), ["nautilus"]);
  const quoted = parseEntry('[Desktop Entry]\nName=X\nExec="/opt/My App/app" "a;b $(id)" %f\n');
  assert.deepEqual(execArgs(quoted), ["/opt/My App/app", "a;b $(id)"], "znaki powłoki zostają zwykłym tekstem");
  const flatpak = parseEntry("[Desktop Entry]\nName=Spotify\nExec=/usr/bin/flatpak run --command=spotify com.spotify.Client @@u %U @@\n");
  assert.deepEqual(execNames(flatpak, "com.spotify.Client").sort(), ["client", "spotify"]);
  assert.equal(parseEntry("[Desktop Entry]\nType=Link\nName=X\nURL=http://x\n"), null);
});

test("okna na Linuksie: lista z wmctrl, sway i hyprland", () => {
  const { parseWmctrl, swayWindows, hyprWindow, windowId } = require("../lib/platform/wm");
  const [win] = parseWmctrl("0x03a00007  0 4321   code.Code             host  main.js - deckly - Visual Studio Code\n");
  assert.deepEqual(win, { id: "0x03a00007", pid: 4321, names: ["code"], title: "main.js - deckly - Visual Studio Code" });
  const sway = swayWindows({ nodes: [{ nodes: [{ id: 7, pid: 5, app_id: "foot", name: "~", focused: true }], floating_nodes: [{ id: 8, pid: 6, window_properties: { class: "Gimp", instance: "gimp" }, name: "Obraz" }] }] });
  assert.deepEqual(sway.map((w) => [w.id, w.names, w.active]), [["7", ["foot"], true], ["8", ["gimp"], false]]);
  assert.deepEqual(hyprWindow({ address: "0x5", pid: 9, class: "kitty", initialClass: "kitty", title: "x" }).names, ["kitty"]);
  assert.equal(windowId("_NET_ACTIVE_WINDOW(WINDOW): window id # 0x3a00007"), 0x3a00007);
  assert.equal(windowId("_NET_ACTIVE_WINDOW(WINDOW): window id # 0x0"), 0);
});

test("pisanie i mysz na Linuksie: argumenty, nigdy wiersz powłoki", () => {
  const { xdotoolTyping, xdotoolLines, ydotoolCalls, Notches } = require("../lib/platform/input");
  const calls = xdotoolTyping("Ala --help\nŁÓDŹ");
  assert.deepEqual(calls[0], ["type", "--clearmodifiers", "--delay", "6", "--", "Ala --help"]);
  assert.deepEqual(calls[1], ["key", "--clearmodifiers", "Return"]);
  assert.equal(calls[2].at(-1), "shift+U0141");
  const ops = [{ k: "move", dx: -3, dy: 4 }, { k: "click", b: 1, n: 2 }, { k: "wheel", dx: 0, dy: 60 }, { k: "wheel", dx: 0, dy: 60 }];
  assert.deepEqual(xdotoolLines(ops, new Notches()), ["mousemove_relative -- -3 4", "click --repeat 2 --delay 40 3", "click --repeat 1 --delay 1 4"]);
  assert.deepEqual(ydotoolCalls(ops, new Notches()).map((c) => c[0]), ["mousemove", "click", "mousemove"]);
});

test("terminal na Linuksie: folder i polecenie idą jako argumenty", () => {
  const { pickTerminal, terminalCommand } = require("../lib/platform/terminals");
  const term = pickTerminal({ env: { XDG_CURRENT_DESKTOP: "KDE" }, which: (n) => (["konsole", "xterm"].includes(n) ? `/usr/bin/${n}` : "") });
  assert.equal(term.name, "konsole");
  const nasty = "echo 'a'; $(id) `x`";
  const args = terminalCommand(term, { window: "tab", dir: "/tmp/a b", command: nasty, run: false }, "/bin/bash");
  assert.deepEqual(args.slice(0, 5), ["/usr/bin/konsole", "--new-tab", "-e", "sh", "-c"]);
  assert.ok(!args[5].includes(nasty), "skrypt jest stały");
  assert.deepEqual(args.slice(6), ["deckly", "/tmp/a b", nasty, "/bin/bash"]);
  assert.equal(pickTerminal({ env: {}, which: () => "" }), null);
});

test("macOS: odczyty z ps, lsof, netstat, mount i osascript", () => {
  const mac = require("../lib/platform/macos-parse");
  assert.deepEqual(mac.parseVolume("output volume:44, input volume:0, alert volume:100, output muted:true"), { level: 44, muted: true, input: 0 });
  assert.equal(mac.cpuSeconds("1-02:03:04.50"), 86400 + 7384.5);
  const [ps] = mac.parsePs("  501     1   501   0:12.50  20480 /Applications/Visual Studio Code.app/Contents/MacOS/Electron\n");
  assert.deepEqual([ps.pid, ps.ppid, ps.cpu, ps.mem, ps.name], [501, 1, 12.5, 20971520, "Electron"]);
  const lsof = mac.parseLsof("p812\ncnode\nf21\nn*:3000\nf22\nn[::1]:5173\np900\ncPython\nf3\nn127.0.0.1:8000\n");
  assert.deepEqual(lsof.sockets.map((s) => [s.addr, s.port, s.pid]), [["0.0.0.0", 3000, 812], ["[::1]", 5173, 812], ["127.0.0.1", 8000, 900]]);
  assert.equal(lsof.names.get(900), "python");
  const net = mac.parseNetstatLinks("Name Mtu Network Address Ipkts Ierrs Ibytes Opkts Oerrs Obytes Coll\nlo0 16384 <Link#1> 10 0 100 10 0 100 0\nen0 1500 <Link#6> a4:83:e7:00:00:00 50 0 5000 40 0 4000 0\nen0 1500 192.168.1 192.168.1.5 50 - 5000 40 - 4000 -\n");
  assert.deepEqual(net.map((n) => [n.n, n.rx, n.tx]), [["en0", 5000, 4000]]);
  const mounts = mac.parseMountList("/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)\n/dev/disk3s6 on /System/Volumes/VM (apfs, local, nobrowse)\n/dev/disk5s1 on /Volumes/Dane (exfat, local)\n//ja@nas/x on /Volumes/x (smbfs, nodev)\n");
  assert.deepEqual(mounts.map((m) => [m.dir, m.type]), [["/", 3], ["/Volumes/Dane", 2], ["/Volumes/x", 4]]);
  assert.equal(mac.idleOf('    | |   "HIDIdleTime" = 5000000000'), 5000);
  assert.equal(mac.sizeOf("16 GB"), 16 * 1024 ** 3);
});

test("macOS: argumenty poleceń bez pułapek BSD i osascript", async () => {
  const { createMac } = require("../lib/platform/macos");
  const calls = [];
  const answers = { "/usr/bin/osascript": "true" };
  const runner = async (file, args) => {
    calls.push([path.posix.basename(file), ...args]);
    return answers[file] || "";
  };
  const mac = createMac({ runner, finder: () => "", env: { HOME: "/Users/a" }, apps: { get: () => null, list: () => [] } });
  await mac.sys.stats();
  await mac.ports.details([5, "6"]);
  await mac.keys.type("--help -x");
  await mac.notify("-tytuł", "");
  mac.stop();
  const ps = calls.filter((c) => c[0] === "ps");
  assert.equal(ps.length, 2);
  for (const c of ps) assert.ok(c.every((arg) => !/=,/.test(arg)), "kolumny osobno: w ps z macOS nagłówek po = sięga końca argumentu");
  assert.deepEqual(ps[1].slice(-2), ["-p", "5,6"]);
  for (const c of calls.filter((x) => x[0] === "osascript")) {
    const after = c.slice(c.indexOf("-e") + 2);
    assert.ok(after.every((arg) => !arg.startsWith("-")), "tekst użytkownika nie może wyglądać jak opcja");
  }
});

test("macOS: autostart czytany z odpowiedzi launchctl", async (t) => {
  const { createLogin, MacLogin, LABEL } = require("../lib/login");
  assert.equal(typeof createLogin, "function");
  const home = tempDir(t);
  let answer = "";
  const login = new MacLogin({ env: { HOME: home }, node: "/n", root: "/r", uid: 501, run: async () => ({ ok: true, out: answer }) });
  assert.equal((await login.status()).autostart, false);
  login.write();
  assert.equal((await login.status()).autostart, true);
  for (const [state, on] of [["disabled", false], ["true", false], ["enabled", true], ["false", true]]) {
    answer = `disabled services = {\n\t\t"com.apple.x" => disabled\n\t\t"${LABEL}" => ${state}\n\t}`;
    assert.equal((await login.status()).autostart, on, state);
  }
});

test("strony na start dopasowane do systemu", () => {
  const { adaptPages, STARTER_TEXTS } = require("../lib/starter");
  const { validateAction } = require("../lib/validate");
  const { createComputer } = require("../lib/platform");
  const en = require("../lib/lang/en.json");
  const pages = require("../config.default.json").pages;
  for (const label of STARTER_TEXTS) assert.ok(en[label] || label === "Terminal" || label === "Finder" || label === "Spotlight", label);
  for (const id of ["linux", "macos"]) {
    const { can } = createComputer(id, { log: () => {} });
    const out = adaptPages(pages, { id, can, has: (app) => app === "org.gnome.Calculator" });
    const buttons = out.flatMap((p) => p.buttons);
    assert.ok(buttons.length > 15, id);
    for (const b of buttons) {
      assert.ok(!/\.exe|shell:|ms-|[A-Z]:\\/i.test(JSON.stringify(b.action)), `${id}: ${JSON.stringify(b.action)}`);
      if (b.action.type === "system") assert.ok(can.system.includes(b.action.key), b.action.key);
      if (["open", "hotkey", "terminal"].includes(b.action.type)) validateAction(b.action);
    }
  }
  assert.equal(adaptPages(pages, { id: "windows" })[0].buttons, pages[0].buttons, "Windows bez zmian");
});

test("usługa i menu: pliki systemd, .desktop i launchd ze znakami specjalnymi w ścieżce", () => {
  const { unitText, entryText, plistText, RESTART_CODE } = require("../lib/login");
  const env = { APP_HOST_MODE: "installed", APP_HOST_DATA: '/home/a b/50%/$x/"q"', SECRET: "nie" };
  const unit = unitText({ node: "/opt/no de", root: "/srv/a", env });
  assert.match(unit, /^ExecStart="\/opt\/no de" "\/srv\/a\/server\.js"$/m);
  assert.match(unit, /^Environment="APP_HOST_DATA=\/home\/a b\/50%%\/\$\$x\/\\"q\\""$/m);
  assert.match(unit, new RegExp(`^RestartForceExitStatus=${RESTART_CODE}$`, "m"));
  assert.ok(!unit.includes("SECRET"));
  const entry = entryText({ node: "/n", root: "/srv/a", env });
  assert.match(entry, /^Exec=env "APP_HOST_MODE=installed" .* "\/n" "\/srv\/a\/bin\/deckly\.js" "open"$/m);
  const plist = plistText({ node: "/n", root: "/srv/<a>&b", env, logDir: "/l" });
  assert.ok(plist.includes("<string>/srv/&lt;a&gt;&amp;b/server.js</string>"));
});

test("Wayland: za stary ydotool i brak usługi ydotoold nie udają działających klawiszy", async (t) => {
  const { createLinux } = require("../lib/platform/linux");
  const dir = tempDir(t);
  const socket = path.join(dir, "gniazdo");
  const OLD = "Usage: ydotool <cmd> <args>\nAvailable commands:\n  type\n  recorder\n  mousemove\n  key\n  click\n";
  const NEW = "Usage: ydotool <cmd> <args>\nAvailable commands:\n  click\n  mousemove\n  type\n  key\n  debug\n  bakers\n";
  const make = (programs, help) =>
    createLinux({
      env: { WAYLAND_DISPLAY: "wayland-0", DBUS_SESSION_BUS_ADDRESS: "unix:path=/x", YDOTOOL_SOCKET: socket },
      finder: (name) => (programs.includes(name) ? `/usr/bin/${name}` : ""),
      runner: async () => help.text,
    });
  const keys = async (pc) => (await pc.needs()).items.find((i) => i.id === "keys");
  const help = { text: OLD };
  const pc = make(["apt", "ydotool"], help);
  assert.deepEqual(await keys(pc), { id: "keys", ok: false, why: "old" });
  assert.ok(!(await pc.needs()).command.includes("ydotool"), "instalowanie drugi raz nic nie da");
  assert.equal(pc.can.keys, false);
  assert.equal(pc.can.mouse, false);
  help.text = NEW;
  assert.deepEqual(await keys(pc), { id: "keys", ok: false, why: "off" }, "po aktualizacji sprawdzamy od nowa");
  assert.equal(pc.can.keys, true);
  fs.writeFileSync(socket, "");
  assert.deepEqual(await keys(pc), { id: "keys", ok: true });
  const none = make(["apt"], help);
  assert.deepEqual(await keys(none), { id: "keys", ok: false });
  assert.ok((await none.needs()).command.includes("ydotool"));
  const typing = make(["apt", "wtype", "ydotool"], { text: OLD });
  assert.deepEqual(await keys(typing), { id: "keys", ok: true });
});

test("Linux: deckly stop zatrzymuje też usługę, która właśnie próbuje wstać", async (t) => {
  const { LinuxLogin } = require("../lib/login");
  const home = tempDir(t);
  for (const [state, stopped] of [["active", true], ["activating", true], ["reloading", true], ["inactive", false], ["failed", false]]) {
    const calls = [];
    const run = async (file, args) => {
      calls.push(args[1]);
      return args[1] === "is-active" ? { ok: state === "active", out: `${state}\n` } : { ok: true, out: "" };
    };
    const login = new LinuxLogin({ env: { HOME: home }, node: "/n", root: "/r", run });
    await login.writeUnit();
    assert.equal(await login.stopService(), stopped, state);
    assert.equal(calls.includes("stop"), stopped, state);
  }
});

test("zajęty port: usługa kończy się bez błędu, żeby system nie włączał jej w kółko", async (t) => {
  const { spawn } = require("child_process");
  const other = require("http").createServer((req, res) => res.end("inny program"));
  await new Promise((done) => other.listen(0, "0.0.0.0", done));
  t.after(() => other.close());
  const dir = tempDir(t);
  const port = String(other.address().port);
  const start = (extra) =>
    new Promise((done) => {
      const env = { ...process.env, PORT: port, DECK_CONFIG: path.join(dir, "config.json"), DECK_WATCH: "0", ...extra };
      for (const k of ["APP_HOST_PIPE", "APP_HOST_TOKEN", "APP_HOST_MODE", "APP_HOST_DATA"]) delete env[k];
      const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, timeout: 30000 });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (out += d));
      child.on("close", (code) => done({ code, out }));
    });
  const service = await start({ DECKLY_SERVICE: "1" });
  assert.equal(service.code, 0, service.out);
  assert.ok(service.out.includes(port), service.out);
  const terminal = await start({ DECKLY_SERVICE: "" });
  assert.equal(terminal.code, 1, terminal.out);
});

test("wydanie dla Linuksa i macOS: lista plików, uprawnienia i zawartość paczki", (t) => {
  const { tarGz } = require("../scripts/tar");
  const dir = tempDir(t);
  const deep = `lib/${"a".repeat(60)}/${"b".repeat(60)}.js`;
  for (const [name, text] of [["bin/deckly.js", "#!/usr/bin/env node\n"], [deep, "x"], ["zażółć.txt", "ą"]]) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  const bytes = tarGz(dir, (name) => name.startsWith("bin/"));
  assert.ok(bytes.equals(tarGz(dir, (name) => name.startsWith("bin/"))), "ta sama zawartość daje ten sam plik");
  const tar = zlib.gunzipSync(bytes);
  const files = new Map();
  for (let at = 0; tar[at]; ) {
    const text = (from, size) => tar.toString("utf8", at + from, at + from + size).replace(/\0[\s\S]*$/, "");
    const size = parseInt(text(124, 12), 8);
    const name = [text(345, 155), text(0, 100)].filter(Boolean).join("/");
    files.set(name, { mode: text(100, 8), data: tar.toString("utf8", at + 512, at + 512 + size) });
    at += 512 + Math.ceil(size / 512) * 512;
  }
  assert.equal(files.get("bin/deckly.js").mode, "0000755");
  assert.equal(files.get(deep).data, "x");
  assert.equal(files.get("zażółć.txt").data, "ą");
  const { unixPackage, package: windows } = require("../app.json");
  for (const entry of unixPackage) assert.ok(entry === "node_modules" || fs.existsSync(path.join(ROOT, entry)), entry);
  assert.ok(windows.every((entry) => unixPackage.includes(entry) || /^(admin|audio|launcher)\//.test(entry)), "nowy plik serwera trafia do obu paczek");
});

test("deckly update: podpis, suma pliku i cofnięcie", { skip: !UNIX }, async (t) => {
  const { UnixInstall } = require("../lib/unix-install");
  const { signRelease, releaseJson } = require("../scripts/release");
  const { tarGz } = require("../scripts/tar");
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 3072 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const home = tempDir(t);
  const source = path.join(home, "src");
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, "package.json"), JSON.stringify({ version: "9.1.0" }));
  const archive = tarGz(source);
  const unix = { file: "deckly-9.1.0-unix.tar.gz", size: archive.length, sha256: crypto.createHash("sha256").update(archive).digest("hex") };
  const rel = releaseJson({ id: "Deckly", name: "Deckly", version: "9.1.0", file: "x.zip", size: 1, sha256: "0".repeat(64), unix });
  const files = { "/release.json": rel, "/release.json.sig": signRelease(rel, pem), [`/${unix.file}`]: archive };
  const server = http.createServer((req, res) => (files[req.url] ? res.end(files[req.url]) : res.writeHead(404).end()));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  const env = { HOME: home, PATH: "/usr/bin", APP_HOST_MODE: "installed", APP_HOST_DATA: path.join(home, "data"), DECKLY_CHANNEL: `http://127.0.0.1:${server.address().port}` };
  const app = new UnixInstall({ env, version: "9.0.0", manifest: { id: "Deckly", update: { publicKey: publicKey.export({ format: "jwk" }) } } });
  fs.mkdirSync(path.join(app.apps, "9.0.0"), { recursive: true });
  app.use("9.0.0");
  const found = await app.latest();
  assert.equal(found.newer, true);
  await app.install(found);
  app.use("9.1.0");
  assert.equal(fs.readlinkSync(app.current), "9.1.0");
  app.use("9.0.0");
  assert.equal(fs.readlinkSync(app.current), "9.0.0");
  app.clean(["9.0.0"]);
  assert.deepEqual(fs.readdirSync(app.apps).sort(), ["9.0.0", "current"]);

  files[`/${unix.file}`] = Buffer.concat([archive, Buffer.from("x")]);
  await assert.rejects(app.install(found), /uszkodzony/);
  await assert.rejects(app.install({ ...found, unix: { ...unix, file: "../../x.tar.gz" } }), /tego systemu/);
  files["/release.json"] = Buffer.from(rel.toString().replace("9.1.0", "9.2.0"));
  await assert.rejects(app.latest(), /Podpis/);
  assert.deepEqual(fs.readdirSync(app.apps).sort(), ["9.0.0", "current"]);

  assert.equal(app.writeWrapper(), true);
  assert.ok(fs.statSync(app.wrapper).mode & 0o100);
  fs.writeFileSync(app.wrapper, "#!/bin/sh\necho moje\n");
  assert.equal(app.writeWrapper(), false, "cudzego pliku nie nadpisujemy");
  app.remove();
  assert.ok(fs.existsSync(app.wrapper));
  assert.ok(!fs.existsSync(app.apps));
});

test("deckly update odświeża własny Node: suma, wersja, cofnięcie, cudzy Node nietknięty", { skip: !UNIX }, async (t) => {
  const { UnixInstall } = require("../lib/unix-install");
  const home = tempDir(t);
  const kind = `${process.platform}-${{ x64: "x64", arm64: "arm64", arm: "armv7l" }[process.arch]}`;
  const fake = (v) => `#!/bin/sh\necho ${v}\n`;
  const pack = (v, says = v) => {
    const src = path.join(home, `src-${v}-${says}`);
    const top = path.join(src, `node-${v}-${kind}`);
    fs.mkdirSync(path.join(top, "bin"), { recursive: true });
    fs.writeFileSync(path.join(top, "bin", "node"), fake(says), { mode: 0o755 });
    fs.writeFileSync(path.join(top, "LICENSE"), "licencja");
    const file = path.join(home, `${v}-${says}.tar.gz`);
    require("child_process").execFileSync("tar", ["-czf", file, "-C", src, `node-${v}-${kind}`]);
    const bytes = fs.readFileSync(file);
    return { bytes, sum: crypto.createHash("sha256").update(bytes).digest("hex") };
  };
  const good = pack("v22.24.0");
  const liar = pack("v23.0.0", "v1.0.0");
  const files = { [`/v22.24.0/node-v22.24.0-${kind}.tar.gz`]: good.bytes, [`/v23.0.0/node-v23.0.0-${kind}.tar.gz`]: liar.bytes };
  const asked = [];
  const server = http.createServer((req, res) => (asked.push(req.url), files[req.url] ? res.end(files[req.url]) : res.writeHead(404).end()));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const app = new UnixInstall({ env: { HOME: home, APP_HOST_MODE: "installed", APP_HOST_DATA: path.join(home, "data"), DECKLY_NODE_SITE: `http://127.0.0.1:${server.address().port}/` } });
  const node = path.join(app.runtime, "bin", "node");
  const wants = (version, sum) => {
    fs.mkdirSync(path.join(app.apps, "9.0.0", "lib"), { recursive: true });
    fs.writeFileSync(path.join(app.apps, "9.0.0", "lib", "node-runtime.json"), JSON.stringify({ version, sums: { [kind]: sum } }));
  };
  fs.mkdirSync(path.dirname(node), { recursive: true });
  fs.writeFileSync(node, fake("v20.11.0"), { mode: 0o755 });

  assert.equal(await app.refreshNode("9.0.0"), null, "paczka bez wersji Node nic nie zmienia");
  wants("v22.24.0", good.sum);
  const first = await app.refreshNode("9.0.0");
  assert.equal(first.version, "v22.24.0");
  assert.equal(fs.readFileSync(node, "utf8"), fake("v22.24.0"));
  first.undo();
  assert.equal(fs.readFileSync(node, "utf8"), fake("v20.11.0"));
  (await app.refreshNode("9.0.0")).done();
  assert.deepEqual(fs.readdirSync(path.dirname(node)), ["node"]);
  assert.deepEqual(fs.readdirSync(app.runtime).sort(), ["LICENSE", "bin"]);

  const before = asked.length;
  assert.equal(await app.refreshNode("9.0.0"), null, "ta sama wersja nie pobiera się drugi raz");
  wants("v20.0.0", good.sum);
  assert.equal(await app.refreshNode("9.0.0"), null, "nie cofamy do starszej");
  assert.equal(asked.length, before);
  wants("v23.0.0", good.sum);
  await assert.rejects(app.refreshNode("9.0.0"), /uszkodzony/);
  wants("v23.0.0", liar.sum);
  await assert.rejects(app.refreshNode("9.0.0"), /uszkodzony/);
  assert.equal(fs.readFileSync(node, "utf8"), fake("v22.24.0"));
  assert.deepEqual(fs.readdirSync(app.runtime).sort(), ["LICENSE", "bin"]);

  fs.rmSync(node);
  const own = path.join(home, "moj-node");
  fs.writeFileSync(own, fake("v20.11.0"), { mode: 0o755 });
  fs.symlinkSync(own, node);
  wants("v22.24.0", good.sum);
  assert.equal(await app.refreshNode("9.0.0"), null, "Node wskazany przez użytkownika zostaje");
  assert.equal(fs.readlinkSync(node), own);
});

test("stała ścieżka programu przeżywa aktualizację", { skip: !UNIX }, (t) => {
  const { stableRoot, stableNode } = require("../lib/login");
  const data = tempDir(t);
  const dir = path.join(data, "app", "9.0.0");
  fs.mkdirSync(dir, { recursive: true });
  fs.symlinkSync("9.0.0", path.join(data, "app", "current"));
  const env = { APP_HOST_MODE: "installed", APP_HOST_DATA: data };
  assert.equal(stableRoot(dir, env), path.join(data, "app", "current"));
  assert.equal(stableRoot("/srv/deckly", env), "/srv/deckly");
  assert.equal(stableRoot(dir, {}), dir);
  assert.equal(stableNode(env), process.execPath);
  fs.mkdirSync(path.join(data, "runtime", "bin"), { recursive: true });
  fs.writeFileSync(path.join(data, "runtime", "bin", "node"), "");
  assert.equal(stableNode(env), path.join(data, "runtime", "bin", "node"));
});

test("zatrzymanie serwera programisty razem z procesami potomnymi", async () => {
  const { killTree } = require("../lib/platform/posix");
  const list = [{ pid: 10, ppid: 1 }, { pid: 11, ppid: 10 }, { pid: 12, ppid: 11 }, { pid: 20, ppid: 1 }];
  const sent = [];
  let stubborn = true;
  await killTree(10, list, { kill: (pid, sig) => sent.push(`${sig}:${pid}`), alive: (pid) => stubborn && pid === 12, waitMs: 200 });
  assert.deepEqual(sent, ["SIGTERM:10", "SIGTERM:11", "SIGTERM:12", "SIGKILL:10", "SIGKILL:11", "SIGKILL:12"]);
  stubborn = false;
  sent.length = 0;
  await killTree(20, list, { kill: (pid, sig) => sent.push(`${sig}:${pid}`), alive: () => stubborn });
  assert.deepEqual(sent, ["SIGTERM:20"]);
});

test("instalator: sumy Node dla każdego systemu i wykonanie dopiero po całym pobraniu", () => {
  const script = fs.readFileSync(path.join(ROOT, "installer", "install.sh"), "utf8").replace(/\r\n/g, "\n");
  assert.equal([...script.matchAll(/echo ([0-9a-f]{64}) ;;/g)].length, 5);
  const runtime = require("../lib/node-runtime.json");
  assert.equal(/^NODE_VERSION="(.+)"$/m.exec(script)[1], runtime.version, "aktualizacja i instalator biorą tę samą wersję Node");
  assert.deepEqual(Object.fromEntries([...script.matchAll(/^ +([\w-]+)\) echo ([0-9a-f]{64}) ;;$/gm)].map((m) => [m[1], m[2]])), runtime.sums);
  assert.ok(script.trimEnd().endsWith('main "$@"'));
  assert.match(fs.readFileSync(path.join(ROOT, ".gitattributes"), "utf8"), /^\*\.sh text eol=lf$/m);
});
