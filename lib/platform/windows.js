"use strict";

const { spawn } = require("child_process");
const { runPS, psq, PSWorker, CSHARP, AUX_INIT, INPUT_INIT } = require("../powershell");
const { VK } = require("../keys");
const { HARDWARE_PS, CPU_TEMP_PS, SENSE_PS, BOOT_PS, SCAN_PS, serviceScript } = require("./windows-scripts");
const { windowsExtras } = require("./windows-extras");
const { terminalScript, taskScript } = require("../terminal");
const { parseNetstat, parseProcNames, parseDetails } = require("../devservers");
const { tr, N } = require("../i18n");

const MEDIA_VK = { playpause: 0xb3, next: 0xb0, prev: 0xb1, stop: 0xb2 };
const VOLUME_VK = { up: 0xaf, down: 0xae, mute: 0xad };
const MUTE_MODE = { unmute: 0, mute: 1, toggle: 2 };

const CAN = {
  apps: true,
  windows: true,
  focus: true,
  layout: true,
  cliplog: true,
  media: true,
  mixer: true,
  outputs: true,
  mic: true,
  keys: true,
  mouse: true,
  clipboard: true,
  terminal: true,
  script: true,
  admin: true,
  fans: true,
  taskbar: true,
  tray: true,
  viz: true,
  shells: ["auto", "pwsh", "powershell", "cmd"],
  termWindows: ["tab", "window", "console"],
  services: ["postgres"],
  shortcuts: ["autostart", "desktop", "startmenu"],
  system: [
    "lock", "displayoff", "sleep", "emptybin", "restart", "shutdown", "abort", "dnsflush", "explorer", "wslstop",
    "power-high", "power-balanced", "power-saver", "audiofix", "dockerfix", "wslfix",
  ],
};

const MOUSE_OPS = {
  move: (o) => `[Deck.Mouse]::Move(${o.dx},${o.dy})`,
  wheel: (o) => `[Deck.Mouse]::Wheel(${o.dy},${o.dx})`,
  click: (o) => `[Deck.Mouse]::Click(${o.b},${o.n})`,
  btn: (o) => `[Deck.Mouse]::Button(${o.b},$${o.down ? "true" : "false"})`,
};

const quoted = (list) => list.map((n) => `'${psq(n)}'`).join(",");
const list = (raw) => {
  const v = JSON.parse(raw || "[]");
  return Array.isArray(v) ? v : v ? [v] : [];
};

const mouseOn = (input) => ({
  warm: () => input.run("'ok'", 20000),
  run: (ops) => input.run(ops.map((o) => MOUSE_OPS[o.k](o)).join(";"), 3000),
});

const portsOn = (aux) => ({
  scan: async () => {
    const [net, procs] = String(await aux.run(SCAN_PS, 8000)).split("@@PROC@@");
    return { sockets: parseNetstat(net), names: parseProcNames(procs) };
  },
  details: async (pids) =>
    parseDetails(
      await aux.run(
        `Get-CimInstance Win32_Process -Filter '${pids.map((pid) => `ProcessId=${Number(pid)}`).join(" OR ")}' | ForEach-Object { $t = 0; if ($_.CreationDate) { $t = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() }; "$($_.ProcessId)\`t$t\`t$($_.CommandLine -replace '[\\r\\n\\t]', ' ')" }`,
        8000
      )
    ),
  kill: (pid) => aux.run(`taskkill.exe /PID ${Number(pid)} /T /F 2>&1 | Out-Null; 'ok'`, 10000),
});

function createWindows({ log = () => {} } = {}) {
  const worker = new PSWorker({ log });
  const aux = new PSWorker({ log, name: N("Worker pomocniczy"), init: AUX_INIT, lazy: true, idleMs: 600000, probeMedia: false });
  const input = new PSWorker({ log, name: N("Worker touchpada"), init: INPUT_INIT, lazy: true, idleMs: 120000, probeMedia: false });

  async function fast(script, timeout) {
    try {
      return await worker.run(script, timeout);
    } catch (err) {
      if (err.code !== "WORKER_DOWN") throw err;
      return runPS(`Add-Type -TypeDefinition @'\n${CSHARP}\n'@\n$global:DeckWsh = New-Object -ComObject WScript.Shell\n${script}`);
    }
  }

  const isTrue = async (script, timeout) => (await worker.run(script, timeout)) === "True";

  const POWER = {
    "power-high": ["SCHEME_MIN", N("Plan: wysoka wydajność")],
    "power-balanced": ["SCHEME_BALANCED", N("Plan: zrównoważony")],
    "power-saver": ["SCHEME_MAX", N("Plan: oszczędzanie energii")],
  };
  const SYSTEM = {
    lock: ["rundll32.exe user32.dll,LockWorkStation"],
    sleep: ["rundll32.exe powrprof.dll,SetSuspendState 0,1,0"],
    displayoff: [
      `(Add-Type '[DllImport("user32.dll")]public static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,IntPtr l);' -Name U32 -PassThru)::SendMessage([IntPtr]0xffff,0x0112,[IntPtr]0xF170,[IntPtr]2) | Out-Null`,
    ],
    shutdown: ["shutdown.exe /s /t 5", N("Wyłączanie za 5 s")],
    restart: ["shutdown.exe /r /t 5", N("Restart za 5 s")],
    abort: ["shutdown.exe /a", N("Anulowano")],
    emptybin: ["Clear-RecycleBin -Force -ErrorAction SilentlyContinue"],
    dnsflush: ["ipconfig.exe /flushdns | Out-Null", N("Wyczyszczono pamięć DNS")],
    explorer: ["Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue", N("Eksplorator uruchamia się ponownie")],
    wslstop: ["wsl.exe --shutdown", N("WSL zatrzymany")],
  };
  for (const [key, [scheme, text]] of Object.entries(POWER)) SYSTEM[key] = [`powercfg.exe /setactive ${scheme}`, text];

  return {
    id: "windows",
    can: CAN,
    needs: async () => ({ session: "", items: [], command: "" }),
    extras: () => windowsExtras(),
    start: () => worker.start(),
    stop: () => {
      worker.close();
      aux.close();
      input.close();
    },
    get ready() {
      return worker.ready;
    },
    get hasMedia() {
      return worker.media;
    },

    media: {
      control: (key, position = 0) => worker.run(`DeckMediaCmd '${psq(key)}' ${Number(position) || 0}`),
      key: (key) => fast(`[Deck.Keys]::Tap(${MEDIA_VK[key]}, 1)`),
      art: () => worker.run("DeckArt", 6000),
      select: (id) => worker.run(`$global:DeckPrefSrc = '${psq(id)}'; 'ok'`, 3000),
    },
    live: async () => JSON.parse(await worker.run("DeckLive", 4000)),

    volume: {
      set: (level) => fast(`[Deck.Audio]::SetMute($false); [Deck.Audio]::SetLevel(${Number(level) || 0})`),
      step: (key, times) => fast(`[Deck.Keys]::Tap(${VOLUME_VK[key]}, ${Number(times) || 1})`),
      read: async () => {
        const [level, muted] = String((await worker.run("\"$([Deck.Audio]::GetLevel())|$([Deck.Audio]::GetMute())\"", 3000)) || "").split("|");
        return level !== "" && Number.isFinite(Number(level)) ? { level: Number(level), muted: muted === "True" } : null;
      },
    },
    audio: {
      state: async () => JSON.parse(await worker.run("'{\"devices\":' + [Deck.Mixer]::Devices() + ',\"apps\":' + [Deck.Mixer]::Apps() + ',\"mic\":' + [Deck.Mixer]::MicState() + '}'", 5000)),
      output: (id, name) => worker.run(`[Deck.Mixer]::SetDefault('${psq(id)}', '${psq(name || "")}')`),
      cycle: () => worker.run("[Deck.Mixer]::Cycle()"),
      mic: (mode) => isTrue(`[Deck.Mixer]::SetMic(${MUTE_MODE[mode] ?? 2})`),
      micState: async () => Number(await worker.run("[Deck.Mixer]::MicState()", 3000)),
      appMute: (app, mode) => isTrue(`[Deck.Mixer]::SetAppMute('${psq(app)}', ${MUTE_MODE[mode] ?? 2})`),
      appLevel: (app, level) => worker.run(`[Deck.Mixer]::SetAppLevel('${psq(app)}', ${Number(level) || 0})`),
    },

    windows: {
      names: async () => new Set((await worker.run("[Deck.Win]::Windowed()", 3000)).split("|").filter(Boolean)),
      place: (name, place) => worker.run(`[Deck.Win]::Place('${psq(name)}', '${psq(place)}')`, 4000),
      focus: (name) => isTrue(`[Deck.Win]::Focus('${psq(name)}')`, 4000),
      focusTree: (pid, hint) => isTrue(`[Deck.Win]::FocusTree(${Number(pid)}, '${psq(hint || "")}')`, 4000),
    },
    programs: {
      pids: async (names) => String((await worker.run(`(Get-Process -Name @(${quoted(names)}) -ErrorAction SilentlyContinue).Id -join ','`, 3000)) || "").split(",").map(Number).filter(Boolean),
      open: (target, args) => fast(args ? `Start-Process -FilePath '${psq(target)}' -ArgumentList '${psq(args)}'` : `Start-Process -FilePath '${psq(target)}'`),
      openAdmin: (target, args) =>
        fast(
          [
            args ? `$p = @{ FilePath = '${psq(target)}'; ArgumentList = '${psq(args)}'; Verb = 'RunAs' }` : `$p = @{ FilePath = '${psq(target)}'; Verb = 'RunAs' }`,
            `$global:DeckBg = @(@($global:DeckBg) | Where-Object { $_ } | Where-Object { if ($_.InvocationStateInfo.State -in 'Completed', 'Failed', 'Stopped') { $_.Dispose(); $false } else { $true } })`,
            `$r = [PowerShell]::Create(); [void]$r.AddScript({ param($p) Start-Process @p }).AddArgument($p); [void]$r.BeginInvoke(); $global:DeckBg += $r`,
            `'ok'`,
          ].join("\n")
        ),
      close: async (names, force) => {
        const script = force
          ? `$all = @(Get-Process -Name @(${quoted(names)}) -ErrorAction SilentlyContinue); $all | Stop-Process -Force -ErrorAction SilentlyContinue; "$($all.Count),$($all.Count)"`
          : `$all = @(Get-Process -Name @(${quoted(names)}) -ErrorAction SilentlyContinue); $n = 0; foreach ($p in $all) { if ($p.MainWindowHandle -ne 0 -and $p.CloseMainWindow()) { $n++ } }; "$($all.Count),$n"`;
        const [found, closed] = String(await fast(script, 10000)).trim().split(",").map(Number);
        return { found, closed };
      },
    },

    keys: {
      combo: (combo) => fast(`[Deck.Keys]::Combo([int[]](${combo.map((k) => VK[k][0]).join(",")}), [bool[]](${combo.map((k) => (VK[k][1] ? "$true" : "$false")).join(",")}))`),
      send: (keys) => fast(`$global:DeckWsh.SendKeys('${psq(keys)}')`),
      type: (text) => fast(`[void][Deck.Keys]::TypeText('${psq(text)}')`),
    },
    mouse: mouseOn(input),
    clipboard: {
      peek: async (seen) => {
        const raw = await worker.run(
          `$s = [Deck.Clip]::Seq(); if ($s -eq '${Number(seen) || 0}' -or ${seen ? "$false" : "$true"} -or [Deck.Clip]::Secret()) { "$s|" } else { "$s|" + (Get-Clipboard -Raw -Format Text) }`,
          4000
        );
        const cut = raw.indexOf("|");
        return { seq: raw.slice(0, cut), text: raw.slice(cut + 1) };
      },
      read: () => worker.run("$t = Get-Clipboard -Raw -Format Text; if ($null -eq $t) { '' } else { $t }", 4000),
      write: (text) => worker.run(`Set-Clipboard -Value '${psq(text)}'`, 4000),
    },

    script: (command) => runPS(command),
    task: (action) => {
      const encoded = Buffer.from(taskScript(action), "utf16le").toString("base64");
      const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-OutputFormat", "Text", "-EncodedCommand", encoded], {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, NO_COLOR: "1" },
      });
      return { child, kill: () => child.pid && spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill()) };
    },
    terminal: async (action) => {
      const out = await fast(terminalScript(action), 8000);
      if (action.admin) return tr("Potwierdź uruchomienie na komputerze");
      return out === "console" && action.window !== "console" ? tr("Otwarto (brak Windows Terminal)") : tr("Otwarto terminal");
    },
    system: async (key) => {
      const def = SYSTEM[key];
      if (!def) return null;
      await runPS(def[0]);
      return def[1] ? tr(def[1]) : "OK";
    },
    sense: () => (worker.ready ? worker.run(SENSE_PS, 3000) : Promise.reject(new Error("worker"))),
    bootTime: async () => Number(await aux.run(BOOT_PS, 8000)),
    openUrl: (url) => worker.run(`Start-Process '${psq(url)}'`, 4000),
    openVolume: (id) => worker.run(`Start-Process -FilePath 'explorer.exe' -ArgumentList '${psq(id)}\\'`, 4000),

    apps: {
      list: async () => list(await aux.run("AuxApps", 30000)),
      ref: (id) => `shell:AppsFolder\\${id}`,
      icon: async (ref, px) => Buffer.from(String((await aux.run(`AuxIcon '${psq(ref)}' ${px}`, 15000)) || "").trim(), "base64"),
    },

    sys: {
      stats: async () => JSON.parse(await aux.run("AuxStats", 8000)),
      net: async () => list(await aux.run("AuxNet", 4000)),
      describe: async (names) => JSON.parse(await aux.run(`AuxDescribe @(${quoted(names)})`, 8000)),
      volumes: async () => list(await aux.run("AuxVolumes", 8000)),
      gpuMemory: async () => Number(await aux.run("AuxGpuMem", 5000)),
      hardware: async () => JSON.parse(await runPS(HARDWARE_PS, { timeoutMs: 30000 })),
      cpuTemp: () => worker.run(CPU_TEMP_PS, 4000),
    },

    ports: portsOn(aux),
    services: (names) => aux.run(names.map(serviceScript).filter(Boolean).join("\n"), 8000),
    runElevated: (script, timeout) => worker.run(script, timeout),
  };
}

module.exports = { createWindows, mouseOn, portsOn };
