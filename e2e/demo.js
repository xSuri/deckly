"use strict";

const MIN = 60e3;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const GB = 1024 ** 3;

const tile = (id, label, icon, color, action, size = "1x1") => ({ id, label, icon, color, size, action });
const widget = (name, size, color = "cyan") => tile(`w-${name}`, "", "activity", color, { type: "widget", widget: name }, size);
const run = (command) => ({ type: "terminal", shell: "auto", window: "tab", command, run: true });

const PAGES = [
  {
    id: "work", name: "Work", icon: "code", color: "cyan",
    buttons: [
      widget("claude", "2x2", "orange"),
      widget("nowplaying", "2x2", "violet"),
      tile("code", "VS Code", "code", "blue", { type: "open", target: "code" }),
      tile("term", "Terminal", "square-terminal", "green", { type: "terminal", shell: "auto", window: "tab" }),
      tile("focus", "Focus", "focus", "orange", { type: "macro", steps: [{ action: { type: "volume", key: "set", level: 20 }, delay: 0 }, { action: { type: "timer", minutes: 25, then: "none" }, delay: 0 }, { action: { type: "open", target: "code" }, delay: 0 }] }),
      tile("docker", "Docker up", "box", "cyan", run("docker compose up -d")),
      tile("pull", "Git pull", "git-branch", "violet", run("git pull --rebase")),
      tile("snip", "Snip", "scissors", "pink", { type: "hotkey", combo: ["SHIFT", "WIN", "S"] }),
      widget("devservers", "2x2", "green"),
      widget("stats", "2x1", "blue"),
      widget("projects", "2x2", "violet"),
      tile("shop", "Shop preview", "globe", "green", { type: "open", target: "http://localhost:5173" }),
      widget("timer", "2x1", "orange"),
      tile("lock", "Lock", "lock", "slate", { type: "system", key: "lock" }),
    ],
  },
  {
    id: "music", name: "Music", icon: "music", color: "violet",
    buttons: [
      widget("nowplaying", "3x2", "violet"),
      widget("mixer", "2x2", "cyan"),
      tile("prev", "Previous", "skip-back", "violet", { type: "media", key: "prev" }),
      tile("play", "Play / Pause", "play", "violet", { type: "media", key: "playpause" }),
      tile("next", "Next", "skip-forward", "violet", { type: "media", key: "next" }),
      widget("volume", "2x1", "cyan"),
      tile("mute", "Mute", "volume-x", "pink", { type: "volume", key: "mute" }),
    ].map((b) => (b.id.startsWith("w-nowplaying") ? { ...b, id: "m-nowplaying" } : b)),
  },
  { id: "system", name: "System", icon: "monitor", color: "blue", buttons: [tile("sleep", "Sleep", "moon", "blue", { type: "system", key: "sleep" }), tile("lock2", "Lock", "lock", "slate", { type: "system", key: "lock" })] },
  { id: "quick", name: "Quick actions", icon: "zap", color: "orange", buttons: [tile("snip2", "Snip", "scissors", "pink", { type: "hotkey", combo: ["SHIFT", "WIN", "S"] })] },
];

const TRACKS = [
  { title: "Neon Drift", artist: "Lumen Fields", album: "Night Shift", duration: 236 },
  { title: "Quiet City", artist: "Northline", album: "Last Tram", duration: 252 },
  { title: "Low Orbit", artist: "Kai Morrow", album: "Low Orbit", duration: 251 },
];

const FONT = "font-family='Segoe UI, Inter, sans-serif'";
const line = (x1, y1, x2, y2, stroke, width = 2) => `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${stroke}" stroke-width="${width}"/>`;
const COVERS = [
  `<defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="#3a1590"/><stop offset="1" stop-color="#160834"/></linearGradient></defs><rect width="600" height="600" fill="url(#a)"/><circle cx="300" cy="250" r="86" fill="#ff4fd8" stroke="#ff9d4a" stroke-width="6"/><rect y="345" width="600" height="255" fill="#12062e"/>${line(0, 345, 600, 345, "#21d4d4", 4)}${[-900, -500, -260, -90, 60, 220, 380, 540, 690, 860, 1100, 1500].map((x) => line(300 + (x - 300) * 0.22, 345, x, 600, "#1c8f9e")).join("")}${[370, 402, 446, 506, 580].map((y) => line(0, y, 600, y, "#1c8f9e")).join("")}<text x="46" y="508" ${FONT} font-size="21" letter-spacing="4" fill="#5ce1e6">LUMEN FIELDS</text><text x="44" y="558" ${FONT} font-size="46" font-weight="800" fill="#fff">NEON DRIFT</text>`,
  `<defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="#ff9a5a"/><stop offset=".55" stop-color="#ff6b6b"/><stop offset="1" stop-color="#c2307e"/></linearGradient><linearGradient id="b" x2="1" y2="1"><stop stop-color="#ffd9a0"/><stop offset="1" stop-color="#ff8f70"/></linearGradient></defs><rect width="600" height="600" fill="url(#a)"/><circle cx="240" cy="230" r="165" fill="url(#b)" opacity=".85"/><circle cx="372" cy="352" r="120" fill="none" stroke="#fff" stroke-width="3" opacity=".8"/><text x="556" y="58" text-anchor="end" ${FONT} font-size="20" letter-spacing="4" fill="#fff">NORTHLINE</text><text x="42" y="502" font-family="Georgia, serif" font-size="48" fill="#fff">Quiet</text><text x="42" y="554" font-family="Georgia, serif" font-size="48" fill="#fff">City</text>`,
  `<defs><radialGradient id="a" cx=".55" cy=".35" r=".8"><stop stop-color="#0f4a6b"/><stop offset="1" stop-color="#03131f"/></radialGradient></defs><rect width="600" height="600" fill="url(#a)"/><g fill="none" stroke="#7fd9d0" stroke-width="2" opacity=".55"><ellipse cx="300" cy="300" rx="260" ry="86" transform="rotate(-9 300 300)"/><ellipse cx="300" cy="300" rx="190" ry="58" transform="rotate(-9 300 300)"/></g><circle cx="418" cy="208" r="54" fill="#2be0b8"/><text x="46" y="502" ${FONT} font-size="20" letter-spacing="5" fill="#46d6b4">KAI MORROW</text><text x="44" y="552" ${FONT} font-size="50" font-weight="800" fill="#fff">low orbit</text>`,
].map((body) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">${body}</svg>`).toString("base64")}`);

function random(seed) {
  let x = seed;
  return () => ((x = (x * 16807) % 2147483647) - 1) / 2147483646;
}

function wave(seed, base, swing, slow = 9) {
  const next = random(seed);
  const shift = next() * 9;
  return (i) => Math.max(1, Math.min(99, base + Math.sin(i / slow + shift) * swing * 0.6 + Math.sin(i / 2.7 + shift * 2) * swing * 0.25 + (next() - 0.5) * swing * 0.6));
}

function claude(now) {
  const reset = new Date(now);
  reset.setHours(reset.getHours() + 3, 10, 0, 0);
  return {
    installed: true,
    sessions: [
      { pid: 11, name: "Refunds in payments", project: "shop-api", status: "waiting", waiting: "needs approval", startedAt: now - 52 * MIN },
      { pid: 12, name: "New settings screen", project: "deckly", status: "busy", bg: 2, startedAt: now - 95 * MIN },
      { pid: 13, name: "Move database to Postgres 17", project: "admin-panel", status: "busy", startedAt: now - 20 * MIN },
      { pid: 14, name: "Checkout e2e tests", project: "shop-web", status: "idle", startedAt: now - 3 * HOUR, lastAt: now - 14 * MIN },
    ],
    counts: { busy: 2, waiting: 1, idle: 1 },
    usage: { plan: "Max", model: "", at: now - 20e3, meter: { warning: 75, critical: 90 }, week: { pct: 63, resets: now + 2.4 * DAY, span: 7 * DAY }, five: { pct: 42, resets: reset.getTime(), span: 5 * HOUR } },
    tokens: {
      today: { total: 15.2e6, out: 466e3 }, five: { total: 8.0e6, out: 256e3 }, week: { total: 52e6, out: 1.6e6 }, month: { total: 96e6, out: 2.9e6, start: now - 20 * DAY, days: 14 },
      hours: [0, 0, 0, 0, 0, 0, 0, 0.1, 0.4, 0.8, 1, 0.7, 0.3, 0.6, 0.9, 0.8, 0.5, 0.2, 0.4, 0.7, 0.6, 0.3, 0.2, 0.5],
      models: [{ name: "Opus", pct: 48 }, { name: "Sonnet", pct: 34 }, { name: "Haiku", pct: 18 }],
    },
    where: { basis: "tokens", cc: null, rows: [{ key: "cc-vscode", name: "VS Code", pct: 47, code: true }, { key: "cc-desktop", name: "Claude app", pct: 30, code: true }, { key: "cc-terminal", name: "Terminal", pct: 23, code: true }] },
    account: "ok",
    statusLine: "ours",
  };
}

const PROCS = [
  ["chrome", "Google Chrome", 22, 34, 6.1], ["code", "Visual Studio Code", 9, 18, 3.4], ["node", "Node.js JavaScript Runtime", 4, 6, 1.2], ["spotify", "Spotify", 1.4, 5, 0.6],
  ["discord", "Discord", 1.1, 6, 0.9], ["explorer", "Windows Explorer", 0.6, 1, 0.3], ["postgres", "PostgreSQL Server", 0.5, 7, 0.4], ["windowsterminal", "Windows Terminal", 0.4, 1, 0.2],
];

function createDemo() {
  const born = Date.now();
  const waves = { cpu: wave(11, 34, 26), ram: wave(23, 46, 3, 30), gpu: wave(37, 42, 24, 7), rx: wave(41, 40, 60, 4), tx: wave(53, 30, 50, 5) };
  const cores = Array.from({ length: 16 }, (_, i) => wave(101 + i * 17, 36, 40, 5 + (i % 4)));
  const past = (key) => Array.from({ length: 60 }, (_, i) => Math.round(waves[key](i)));
  const series = { cpu: past("cpu"), ram: past("ram"), gpu: past("gpu") };
  let step = 60;
  let track = 0;
  let playing = true;
  let level = 64;
  let startedAt = born - 76e3;
  let spent = 76;
  const now = { cpu: 34, ram: 46, gpu: 42 };

  const stats = () => {
    step += 1;
    for (const key of Object.keys(now)) now[key] = Math.round(waves[key](step));
    return {
      cpu: now.cpu, ram: now.ram, ramUsed: Math.round(now.ram * 3.2) / 10, ramTotal: 32, uptime: 28560 + step * 2, cores: 16, cpuTemp: 52 + Math.round(now.cpu / 6),
      gpu: { name: "NVIDIA GeForce RTX 4070", util: now.gpu, memUsed: 3.4, memTotal: 12, temp: 50 + Math.round(now.gpu / 7), power: 60 + now.gpu, powerLimit: 200, fan: 28, clock: 1860, memClock: 1312, clockMax: 2610 },
    };
  };
  const media = () => {
    const t = TRACKS[track];
    return {
      available: true, active: true, status: playing ? "Playing" : "Paused", title: t.title, artist: t.artist, album: t.album, duration: t.duration,
      position: playing ? (Date.now() - startedAt) / 1000 : spent, updatedAt: Date.now(), hasArt: true, app: "Spotify", appName: "Spotify", sessions: [{ id: "Spotify", name: "Spotify", status: "Playing" }],
      canNext: true, canPrev: true, canSeek: true, canShuffle: true, canRepeat: true, shuffle: false, repeat: "none",
    };
  };
  const art = () => ({ key: `demo-${track}`, data: COVERS[track] });
  const servers = [
    { pid: 21, port: 3000, app: "Node.js", label: "shop-api", lan: false, started: born - 51 * MIN, canStop: true },
    { pid: 22, port: 5173, app: "Vite", label: "shop-web", lan: false, started: born - 49 * MIN, canStop: true },
    { pid: 23, port: 8000, app: "Python", label: "admin-panel", lan: false, started: born - 22 * MIN, canStop: true },
    { pid: 24, port: 5432, app: "PostgreSQL", label: "PostgreSQL", lan: false, started: born - 4 * HOUR, canStop: false, kind: "service" },
  ];
  const projects = [["shop-api", "feature/refunds", 7, 4], ["deckly", "main", 3, 12], ["admin-panel", "postgres-17", 12, 41], ["shop-web", "main", 0, 300], ["portfolio", "main", 0, 9000]].map(([name, branch, changes, ago], i) => ({ id: `p${i}`, name, git: { branch, changes }, at: born - ago * MIN }));
  const audio = () => ({
    devices: [{ id: "d1", name: "Speakers (Realtek Audio)", default: true }, { id: "d2", name: "Headphones", default: false }], mic: 0,
    apps: [["chrome", "Google Chrome", 100], ["spotify", "Spotify", 72], ["discord", "Discord", 45], ["_system", "System sounds", 60]].map(([key, name, l]) => ({ key, name, proc: key, level: l, muted: false, active: key === "spotify", icon: key === "chrome" })),
  });
  const sys = () => {
    const s = stats();
    const k = 0.7 + now.cpu / 100;
    return {
      at: Date.now(),
      cpu: { usage: now.cpu, cores: cores.map((f) => Math.round(f(step))), perf: 100, mhz: 4550, threads: 16, model: "AMD Ryzen 7 5800X 8-Core Processor" },
      ram: { used: s.ramUsed * GB, total: 32 * GB, pct: now.ram },
      gpu: { ...s.gpu, memUtil: 22 },
      disk: { read: waves.rx(step) * 9e4, write: waves.tx(step) * 2e5, active: 5, volumes: [["C:", "System", 476, 930], ["D:", "Projects", 1430, 1860], ["E:", "Games", 57, 119]].map(([id, label, free, size]) => ({ id, label, free: free * GB, size: size * GB, type: 3, fs: "NTFS" })) },
      net: { name: "Ethernet", desc: "Ethernet", speed: 1e9, rx: waves.rx(step) * 6e4, tx: waves.tx(step) * 7e3 },
      procs: PROCS.map(([name, desc, cpu, count, mem]) => ({ name, desc, count, cpu: Math.round(cpu * k * 10) / 10, mem: mem * GB, icon: true })),
      procCount: 312, uptime: 28560,
    };
  };
  const hello = () => ({
    now: Date.now(), stats: stats(), series, volume: { level, muted: false }, mic: 0, running: ["code"], media: media(), art: art(), focus: null, recentApps: [], presets: [], services: {},
    claude: claude(Date.now()), notices: [], viz: true, timers: [{ id: "t1", label: "Pomodoro", total: 1500, minutes: 25, started: born - 76e3, ends: born + 1424e3, then: "none", source: "" }],
  });
  const act = ({ action: a } = {}) => {
    if (a?.type === "media") {
      if (a.key === "next") track = (track + 1) % TRACKS.length;
      if (a.key === "prev") track = (track + TRACKS.length - 1) % TRACKS.length;
      if (a.key === "playpause") {
        spent = (Date.now() - startedAt) / 1000;
        playing = !playing;
        startedAt = Date.now() - spent * 1000;
      } else startedAt = Date.now();
      return [{ type: "media", now: Date.now(), media: media() }, { type: "art", ...art() }];
    }
    if (a?.type === "volume" && a.key === "set") {
      level = a.level;
      return [{ type: "volume", now: Date.now(), level, muted: false }];
    }
    return [];
  };
  const bars = () => Array.from({ length: 48 }, (_, i) => Math.round(Math.abs(Math.sin(Date.now() / 210 + i * 0.7) * 0.55 + Math.sin(Date.now() / 90 + i * 1.9) * 0.35) * 255 * (1 - i / 80)).toString(16).padStart(2, "0")).join("");
  const history = () => ({ now: Date.now(), t: series.cpu.map((_, i) => Date.now() - (60 - i) * 2000), ...series, from: born - HOUR, avg: { cpu: 34, ram: 46, gpu: 42 }, peak: {} });
  const replies = {
    "/api/info": (real) => ({ ...real, name: "Deckly", hostname: "DESKTOP-DEMO", addresses: ["192.168.1.20"], port: 7788 }),
    "/api/claude": () => claude(Date.now()),
    "/api/devservers": () => ({ servers }),
    "/api/projects": () => ({ projects }),
    "/api/audio": audio,
    "/api/sys": sys,
    "/api/sys/history": history,
    "/api/sys/more": () => ({ more: null }),
    "/api/smarthome/devices": () => ({ devices: [] }),
    "/api/smarthome": () => ({ configured: false }),
    "/api/history": () => ({ history: [] }),
    "/api/notices": () => ({ notices: [] }),
    "/api/apps": () => ({ apps: [] }),
  };
  return { PAGES, hello, stats, act, bars, replies };
}

module.exports = { createDemo, claude };
