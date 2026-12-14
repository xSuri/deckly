"use strict";

const { runPS, psq, PSWorker, CSHARP, AUX_INIT, INPUT_INIT } = require("./lib/powershell");
const { VK } = require("./lib/keys");
const { validateAction, ADMIN_SYSTEM_KEYS } = require("./lib/validate");
const { runService } = require("./lib/services");
const { processCandidates, closableProcesses } = require("./lib/procs");
const { terminalScript } = require("./lib/terminal");
const { TuyaCloud } = require("./lib/tuya");
const { SMARTHOME_PATH } = require("./lib/config");

const smarthome = new TuyaCloud({ file: SMARTHOME_PATH });

const worker = new PSWorker({ log: (m) => console.log(`   ${m}`) });
const aux = new PSWorker({ log: (m) => console.log(`   ${m}`), name: "Worker pomocniczy", init: AUX_INIT, lazy: true, idleMs: 600000, probeMedia: false });
const input = new PSWorker({ log: (m) => console.log(`   ${m}`), name: "Worker touchpada", init: INPUT_INIT, lazy: true, idleMs: 120000, probeMedia: false });

const MEDIA_VK = { playpause: 0xb3, next: 0xb0, prev: 0xb1, stop: 0xb2 };
const MUTE_MODE = { unmute: 0, mute: 1, toggle: 2 };
const VOLUME_VK = { up: 0xaf, down: 0xae, mute: 0xad };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function closeProgram(action) {
  const names = closableProcesses(action.target);
  if (!names.length) throw new Error("Nie wiem, który program zamknąć. Wybierz aplikację z listy albo podaj plik .exe");
  const list = names.map((n) => `'${psq(n)}'`).join(",");
  const script = action.force
    ? `$all = @(Get-Process -Name @(${list}) -ErrorAction SilentlyContinue); $all | Stop-Process -Force -ErrorAction SilentlyContinue; "$($all.Count),$($all.Count)"`
    : `$all = @(Get-Process -Name @(${list}) -ErrorAction SilentlyContinue); $n = 0; foreach ($p in $all) { if ($p.MainWindowHandle -ne 0 -and $p.CloseMainWindow()) { $n++ } }; "$($all.Count),$n"`;
  const [found, closed] = String(await runFast(script, 10000)).trim().split(",").map(Number);
  if (!found) return "Program nie był uruchomiony";
  if (closed) return action.force ? "Zamknięto (wymuszone)" : "Zamknięto";
  return "Program działa w tle bez okna. Włącz wymuszone zamykanie";
}

async function runFast(script, timeout) {
  try {
    return await worker.run(script, timeout);
  } catch (err) {
    if (err.code !== "WORKER_DOWN") throw err;
    return runPS(`Add-Type -TypeDefinition @'\n${CSHARP}\n'@\n$global:DeckWsh = New-Object -ComObject WScript.Shell\n${script}`);
  }
}

async function run(action, ctx) {
  switch (action.type) {
    case "media": {
      const viaSession = async () => {
        if (!worker.ready || !worker.media) return "nomedia";
        return worker.run(`DeckMediaCmd '${action.key}' ${action.key === "seek" ? Number(action.position) || 0 : 0}`);
      };
      if (["shuffle", "repeat", "seek"].includes(action.key)) {
        let r;
        try {
          r = await viaSession();
        } catch (err) {
          throw new Error(`Odtwarzacz nie odpowiada (${err.message})`);
        }
        if (r === "nomedia" || r === "nosession") throw new Error("Nic teraz nie gra");
        if (r !== "ok") throw new Error("Ta aplikacja nie pozwala na tę zmianę");
        return "OK";
      }
      if (action.key === "pause") {
        let r;
        try {
          r = await viaSession();
        } catch (err) {
          throw new Error(`Odtwarzacz nie odpowiada (${err.message})`);
        }
        return r === "ok" ? "Pauza" : "Nic nie gra";
      }
      try {
        if ((await viaSession()) === "ok") return "OK";
      } catch {
      }
      await runFast(`[Deck.Keys]::Tap(${MEDIA_VK[action.key]}, 1)`);
      return "OK";
    }

    case "volume": {
      if (action.key === "set") {
        await runFast(`[Deck.Audio]::SetMute($false); [Deck.Audio]::SetLevel(${action.level})`);
        return `Głośność ${action.level}%`;
      }
      const times = action.key === "mute" ? 1 : action.steps || 3;
      await runFast(`[Deck.Keys]::Tap(${VOLUME_VK[action.key]}, ${times})`);
      return "OK";
    }

    case "open": {
      if (action.close) return closeProgram(action);
      if (action.focus !== false && !action.admin && !action.args && worker.ready) {
        for (const name of processCandidates(action.target)) {
          try {
            if ((await worker.run(`[Deck.Win]::Focus('${psq(name)}')`, 4000)) === "True") return "Przełączono na okno";
          } catch {
            break;
          }
        }
      }
      if (action.admin) {
        const p = action.args
          ? `$p = @{ FilePath = '${psq(action.target)}'; ArgumentList = '${psq(action.args)}'; Verb = 'RunAs' }`
          : `$p = @{ FilePath = '${psq(action.target)}'; Verb = 'RunAs' }`;
        await runFast(
          [
            p,
            `$global:DeckBg = @(@($global:DeckBg) | Where-Object { $_ } | Where-Object { if ($_.InvocationStateInfo.State -in 'Completed', 'Failed', 'Stopped') { $_.Dispose(); $false } else { $true } })`,
            `$r = [PowerShell]::Create(); [void]$r.AddScript({ param($p) Start-Process @p }).AddArgument($p); [void]$r.BeginInvoke(); $global:DeckBg += $r`,
            `'ok'`,
          ].join("\n")
        );
        return "Potwierdź na komputerze (okno administratora)";
      }
      const script = action.args
        ? `Start-Process -FilePath '${psq(action.target)}' -ArgumentList '${psq(action.args)}'`
        : `Start-Process -FilePath '${psq(action.target)}'`;
      await runFast(script);
      return "OK";
    }

    case "hotkey": {
      if (action.combo) {
        const vks = action.combo.map((k) => VK[k][0]);
        const ext = action.combo.map((k) => (VK[k][1] ? "$true" : "$false"));
        await runFast(`[Deck.Keys]::Combo([int[]](${vks.join(",")}), [bool[]](${ext.join(",")}))`);
      } else {
        await runFast(`$global:DeckWsh.SendKeys('${psq(action.keys)}')`);
      }
      return "OK";
    }

    case "text": {
      const text = action.text + (action.enter ? "\n" : "");
      await runFast(`[void][Deck.Keys]::TypeText('${psq(text)}')`);
      return "OK";
    }

    case "ps": {
      const out = await runPS(action.command);
      return out || "OK";
    }

    case "terminal": {
      const out = await runFast(terminalScript(action), 8000);
      if (action.admin) return "Potwierdź uruchomienie na komputerze";
      return out === "console" && action.window !== "console" ? "Otwarto (brak Windows Terminal)" : "Otwarto terminal";
    }

    case "system":
      switch (action.key) {
        case "lock":
          await runPS("rundll32.exe user32.dll,LockWorkStation");
          return "OK";
        case "sleep":
          await runPS("rundll32.exe powrprof.dll,SetSuspendState 0,1,0");
          return "OK";
        case "displayoff":
          await runPS(
            `(Add-Type '[DllImport("user32.dll")]public static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,IntPtr l);' -Name U32 -PassThru)::SendMessage([IntPtr]0xffff,0x0112,[IntPtr]0xF170,[IntPtr]2) | Out-Null`
          );
          return "OK";
        case "shutdown":
          await runPS("shutdown.exe /s /t 5");
          return "Wyłączanie za 5 s";
        case "restart":
          await runPS("shutdown.exe /r /t 5");
          return "Restart za 5 s";
        case "abort":
          await runPS("shutdown.exe /a");
          return "Anulowano";
        case "emptybin":
          await runPS("Clear-RecycleBin -Force -ErrorAction SilentlyContinue");
          return "OK";
        case "dnsflush":
          await runPS("ipconfig.exe /flushdns | Out-Null");
          return "Wyczyszczono pamięć DNS";
        case "explorer":
          await runPS("Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue");
          return "Eksplorator uruchamia się ponownie";
        case "wslstop":
          await runPS("wsl.exe --shutdown");
          return "WSL zatrzymany";
        case "power-high":
        case "power-balanced":
        case "power-saver": {
          const scheme = { "power-high": "SCHEME_MIN", "power-balanced": "SCHEME_BALANCED", "power-saver": "SCHEME_MAX" }[action.key];
          await runPS(`powercfg.exe /setactive ${scheme}`);
          return { "power-high": "Plan: wysoka wydajność", "power-balanced": "Plan: zrównoważony", "power-saver": "Plan: oszczędzanie energii" }[action.key];
        }
        default: {
          const svc = ADMIN_SYSTEM_KEYS[action.key];
          if (svc && ctx.admin) return ctx.admin.service(svc);
          if (svc) throw new Error("Ta akcja działa w trybie administratora");
          throw new Error(`Nieznana akcja systemowa: ${action.key}`);
        }
      }

    case "service":
      return runService(action, { services: ctx.services, admin: ctx.admin });

    case "fans": {
      if (!ctx.admin) throw new Error("Ta akcja działa w trybie administratora");
      await ctx.admin.profile(action.profile);
      return { auto: "Wentylatory: ustawienia BIOS", quiet: "Wentylatory: cicho", balanced: "Wentylatory: zrównoważone", full: "Wentylatory: pełne obroty", custom: "Wentylatory: własna krzywa" }[action.profile];
    }

    case "macro": {
      const total = action.steps.length;
      for (let i = 0; i < total; i++) {
        const step = action.steps[i];
        ctx.onStep?.(i, total);
        try {
          await run(step.action, ctx);
        } catch (err) {
          throw new Error(`Krok ${i + 1}: ${err.message}`);
        }
        if (step.delay) await sleep(step.delay);
      }
      ctx.onStep?.(total, total);
      return `Preset: ${total} ${total === 1 ? "krok" : total < 5 ? "kroki" : "kroków"}`;
    }

    case "smart":
      return smarthome.run(action);

    case "audio":
      return runAudio(action);

    case "timer": {
      if (!ctx.timers) throw new Error("Minutnik jest niedostępny");
      const t = ctx.timers.start({ minutes: action.minutes, then: action.then, button: action.button, label: action.label, source: ctx.source || "przycisk" });
      ctx.startedTimers?.push({ id: t.id, minutes: t.minutes, label: t.label });
      return `Minutnik: ${t.minutes} min`;
    }

    case "page":
    case "widget":
    case "tool":
      throw new Error("Ta akcja działa tylko w panelu");

    default:
      throw new Error(`Nieznany typ akcji: ${action.type}`);
  }
}

async function execute(rawAction, ctx = {}) {
  const action = validateAction(rawAction);
  return run(action, ctx);
}

async function runAudio(a) {
  if (!worker.ready) throw new Error("Mikser jest niedostępny (worker PowerShell nie działa)");
  switch (a.op) {
    case "output": {
      const name = await worker.run(`[Deck.Mixer]::SetDefault('${psq(a.device)}', '${psq(a.name || "")}')`);
      audioCache = null;
      return `Wyjście: ${name || a.name || "zmienione"}`;
    }
    case "cycle": {
      const name = await worker.run("[Deck.Mixer]::Cycle()");
      audioCache = null;
      return `Wyjście: ${name}`;
    }
    case "mic": {
      const muted = (await worker.run(`[Deck.Mixer]::SetMic(${MUTE_MODE[a.mode] ?? 2})`)) === "True";
      return muted ? "Mikrofon wyciszony" : "Mikrofon włączony";
    }
    case "appmute": {
      let muted;
      try {
        muted = (await worker.run(`[Deck.Mixer]::SetAppMute('${psq(a.app)}', ${MUTE_MODE[a.mode] ?? 2})`)) === "True";
      } catch (err) {
        if (a.mode === "mute" && /nie odtwarza/.test(String(err.message))) return `${a.name || a.app}: cisza`;
        throw err;
      }
      audioCache = null;
      return `${a.name || a.app}: ${muted ? "wyciszona" : "dźwięk włączony"}`;
    }
    case "appvol": {
      await worker.run(`[Deck.Mixer]::SetAppLevel('${psq(a.app)}', ${Number(a.level) || 0})`);
      audioCache = null;
      return `${a.name || a.app}: ${a.level}%`;
    }
    default:
      throw new Error("Nieznane działanie dźwięku");
  }
}

let audioCache = null;
async function readAudio() {
  if (audioCache && Date.now() - audioCache.at < 800) return audioCache.data;
  if (!worker.ready) throw new Error("Mikser jest niedostępny");
  const out = await worker.run("'{\"devices\":' + [Deck.Mixer]::Devices() + ',\"apps\":' + [Deck.Mixer]::Apps() + ',\"mic\":' + [Deck.Mixer]::MicState() + '}'", 5000);
  const data = JSON.parse(out);
  audioCache = { at: Date.now(), data };
  return data;
}

async function readWindows() {
  const out = await worker.run("[Deck.Win]::Windowed()", 3000);
  return new Set(out.split("|").filter(Boolean));
}

async function readLive() {
  const out = await worker.run("DeckLive", 4000);
  return JSON.parse(out);
}

async function readArt() {
  return worker.run("DeckArt", 6000);
}

async function readPresetState(need) {
  const out = {};
  const safe = async (fn) => {
    try {
      return await fn();
    } catch {
      return undefined;
    }
  };
  if (need.volume) {
    const v = await safe(() => worker.run("\"$([Deck.Audio]::GetLevel())|$([Deck.Audio]::GetMute())\"", 3000));
    const [level, muted] = String(v || "").split("|");
    if (Number.isFinite(Number(level)) && level !== "") out.volume = { level: Number(level), muted: muted === "True" };
  }
  if (need.mic) {
    const m = Number(await safe(() => worker.run("[Deck.Mixer]::MicState()", 3000)));
    if ([-1, 0, 1].includes(m)) out.mic = m;
  }
  if (need.output || need.apps) {
    audioCache = null;
    const data = await safe(() => readAudio());
    if (data && need.output) {
      const d = (data.devices || []).find((x) => x.default);
      if (d) out.output = { id: d.id, name: d.name };
    }
    if (data && need.apps) out.apps = (data.apps || []).map((a) => ({ key: a.key, name: a.name, level: a.level, muted: Boolean(a.muted) }));
  }
  if (need.windows) out.windows = await safe(() => readWindows());
  if (need.media) {
    const live = await safe(() => readLive());
    if (live?.media) out.playing = Boolean(live.media.active) && String(live.media.status || "").toLowerCase() === "playing";
  }
  return out;
}

async function setMediaSource(id) {
  return worker.run(`$global:DeckPrefSrc = '${psq(id)}'; 'ok'`, 3000);
}

module.exports = { execute, readLive, readArt, readAudio, readWindows, readPresetState, setMediaSource, worker, aux, input, smarthome };
