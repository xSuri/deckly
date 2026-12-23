"use strict";

const { computer } = require("./lib/platform");
const { validateAction, ADMIN_SYSTEM_KEYS } = require("./lib/validate");
const { runService } = require("./lib/services");
const { processCandidates, closableProcesses } = require("./lib/procs");
const path = require("path");
const { TuyaCloud } = require("./lib/tuya");
const { HomeAssistant } = require("./lib/homeassistant");
const { SmartHome } = require("./lib/smarthome");
const desktop = require("./lib/desktop");
const { fillAction } = require("./lib/ask");
const { SMARTHOME_PATH } = require("./lib/config");
const { tr, plural } = require("./lib/i18n");

const tuya = new TuyaCloud({ file: SMARTHOME_PATH });
const homeAssistant = new HomeAssistant({ file: path.join(desktop.dataDir(), "homeassistant.json") });
const smarthome = new SmartHome({ tuya, home: homeAssistant });

const pc = computer;

const unsupported = () => Object.assign(new Error(tr("Ta akcja nie działa na tym komputerze")), { status: 409 });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PLACE_TRIES = 8;

async function placeWindow({ app = "", name = "", place }) {
  if (!pc.can.layout) throw unsupported();
  let done = await pc.windows.place(app, place);
  for (let i = 1; app && done === "none" && i < PLACE_TRIES; i++) {
    await sleep(500);
    done = await pc.windows.place(app, place);
  }
  if (done === "ok") return "OK";
  if (done === "single") throw new Error(tr("Komputer ma tylko jeden ekran"));
  if (done === "denied") throw new Error(tr("Windows nie pozwolił przesunąć tego okna. Tak jest z programami uruchomionymi jako administrator"));
  throw new Error(app ? tr`${name || app}: nie ma otwartego okna` : tr("Nie ma okna, które można przesunąć"));
}

async function closeProgram(action) {
  const names = closableProcesses(action.target);
  if (!names.length) throw new Error(pc.can.admin ? tr("Nie wiem, który program zamknąć. Wybierz aplikację z listy albo podaj plik .exe") : tr("Nie wiem, który program zamknąć. Wybierz aplikację z listy"));
  const { found, closed } = await pc.programs.close(names, Boolean(action.force));
  if (!found) return tr("Program nie był uruchomiony");
  if (closed) return action.force ? tr("Zamknięto (wymuszone)") : tr("Zamknięto");
  return tr("Program działa w tle bez okna. Włącz wymuszone zamykanie");
}

async function run(action, ctx) {
  switch (action.type) {
    case "media": {
      const viaSession = async () => {
        if (!pc.ready || !pc.hasMedia) return "nomedia";
        return pc.media.control(action.key, action.key === "seek" ? Number(action.position) || 0 : 0);
      };
      if (["shuffle", "repeat", "seek"].includes(action.key)) {
        let r;
        try {
          r = await viaSession();
        } catch (err) {
          throw new Error(tr`Odtwarzacz nie odpowiada (${err.message})`);
        }
        if (r === "nomedia" || r === "nosession") throw new Error(tr("Nic teraz nie gra"));
        if (r !== "ok") throw new Error(tr("Ta aplikacja nie pozwala na tę zmianę"));
        return "OK";
      }
      if (action.key === "pause") {
        let r;
        try {
          r = await viaSession();
        } catch (err) {
          throw new Error(tr`Odtwarzacz nie odpowiada (${err.message})`);
        }
        return r === "ok" ? tr("Pauza") : tr("Nic nie gra");
      }
      try {
        if ((await viaSession()) === "ok") return "OK";
      } catch {
      }
      await pc.media.key(action.key);
      return "OK";
    }

    case "volume": {
      if (action.key === "set") {
        await pc.volume.set(action.level);
        return tr`Głośność ${action.level}%`;
      }
      const times = action.key === "mute" ? 1 : action.steps || 3;
      await pc.volume.step(action.key, times);
      return "OK";
    }

    case "open": {
      if (action.close) return closeProgram(action);
      if (action.focus !== false && !action.admin && !action.args && pc.ready) {
        for (const name of processCandidates(action.target)) {
          try {
            if (await pc.windows.focus(name)) return tr("Przełączono na okno");
          } catch {
            break;
          }
        }
      }
      if (action.admin) {
        if (!pc.can.admin) throw unsupported();
        await pc.programs.openAdmin(action.target, action.args);
        return tr("Potwierdź na komputerze (okno administratora)");
      }
      await pc.programs.open(action.target, action.args);
      return "OK";
    }

    case "hotkey": {
      if (action.combo) await pc.keys.combo(action.combo);
      else await pc.keys.send(action.keys);
      return "OK";
    }

    case "text": {
      const text = action.text + (action.enter ? "\n" : "");
      await pc.keys.type(text);
      return "OK";
    }

    case "ps": {
      const out = await pc.script(action.command);
      return out || "OK";
    }

    case "terminal":
      return pc.terminal(action);

    case "task": {
      if (!ctx.tasks) throw new Error(tr("Polecenia z wynikiem działają tylko w panelu"));
      await ctx.tasks(action);
      return tr("Uruchomiono");
    }

    case "layout":
      return placeWindow(action);

    case "system": {
      const svc = ADMIN_SYSTEM_KEYS[action.key];
      if (svc && !pc.can.admin) throw unsupported();
      if (svc && ctx.admin) return ctx.admin.service(svc);
      if (svc) throw new Error(tr("Ta akcja działa w trybie administratora"));
      const done = pc.can.system.includes(action.key) ? await pc.system(action.key) : null;
      if (done === null) throw unsupported();
      return done;
    }

    case "service":
      if (!pc.can.admin) throw unsupported();
      return runService(action, { services: ctx.services, admin: ctx.admin });

    case "fans": {
      if (!pc.can.fans) throw unsupported();
      if (!ctx.admin) throw new Error(tr("Ta akcja działa w trybie administratora"));
      await ctx.admin.profile(action.profile);
      return { auto: tr("Wentylatory: ustawienia BIOS"), quiet: tr("Wentylatory: cicho"), balanced: tr("Wentylatory: zrównoważone"), full: tr("Wentylatory: pełne obroty"), custom: tr("Wentylatory: własna krzywa") }[action.profile];
    }

    case "macro": {
      const total = action.steps.length;
      for (let i = 0; i < total; i++) {
        const step = action.steps[i];
        ctx.onStep?.(i, total);
        try {
          await run(step.action, ctx);
        } catch (err) {
          ctx.onStep?.(i, total, true);
          throw new Error(tr`Krok ${i + 1}: ${err.message}`);
        }
        if (step.delay) await sleep(step.delay);
      }
      ctx.onStep?.(total, total);
      return tr`Preset: ${total} ${plural(total, "krok", "kroki", "kroków")}`;
    }

    case "smart":
      return smarthome.run(action);

    case "audio":
      return runAudio(action);

    case "timer": {
      if (!ctx.timers) throw new Error(tr("Minutnik jest niedostępny"));
      const t = ctx.timers.start({ minutes: action.minutes, then: action.then, button: action.button, label: action.label, source: ctx.source || tr("przycisk"), from: ctx.buttonId });
      ctx.startedTimers?.push({ id: t.id, minutes: t.minutes, label: t.label });
      return tr`Minutnik: ${t.minutes} min`;
    }

    case "focus":
      if (!ctx.focus) throw new Error(tr("Skupienie jest niedostępne"));
      ctx.focus({ minutes: action.minutes, mute: action.mute === true, preset: action.preset || "", from: ctx.buttonId });
      return tr`Skupienie: ${action.minutes} min`;

    case "page":
    case "widget":
    case "tool":
      throw new Error(tr("Ta akcja działa tylko w panelu"));

    default:
      throw new Error(tr`Nieznany typ akcji: ${action.type}`);
  }
}

async function execute(rawAction, ctx = {}) {
  const action = fillAction(validateAction(rawAction), ctx.values);
  return run(action, ctx);
}

const appLabel = (a) => (a.app === "_system" ? tr("Dźwięki systemowe") : a.name || a.app);

async function runAudio(a) {
  if (!pc.ready) throw new Error(tr("Mikser jest niedostępny"));
  switch (a.op) {
    case "output": {
      const name = await pc.audio.output(a.device, a.name);
      audioCache = null;
      return tr`Wyjście: ${name || a.name || tr("zmienione")}`;
    }
    case "cycle": {
      const name = await pc.audio.cycle();
      audioCache = null;
      return tr`Wyjście: ${name}`;
    }
    case "mic": {
      const muted = await pc.audio.mic(a.mode);
      return muted ? tr("Mikrofon wyciszony") : tr("Mikrofon włączony");
    }
    case "appmute": {
      let muted;
      try {
        muted = await pc.audio.appMute(a.app, a.mode);
      } catch (err) {
        if (a.mode === "mute" && err.message === tr("Ta aplikacja teraz nie odtwarza dźwięku")) return tr`${appLabel(a)}: cisza`;
        throw err;
      }
      audioCache = null;
      return `${appLabel(a)}: ${muted ? tr("wyciszona") : tr("dźwięk włączony")}`;
    }
    case "appvol": {
      await pc.audio.appLevel(a.app, a.level);
      audioCache = null;
      return `${appLabel(a)}: ${a.level}%`;
    }
    default:
      throw new Error(tr("Nieznane działanie dźwięku"));
  }
}

let audioCache = null;
async function readAudio() {
  if (audioCache && Date.now() - audioCache.at < 800) return audioCache.data;
  if (!pc.ready) throw new Error(tr("Mikser jest niedostępny"));
  const data = await pc.audio.state();
  audioCache = { at: Date.now(), data };
  return data;
}

const readWindows = () => pc.windows.names();
const readLive = () => pc.live();
const readArt = () => pc.media.art();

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
    const v = await safe(() => pc.volume.read());
    if (v) out.volume = v;
  }
  if (need.mic) {
    const m = await safe(() => pc.audio.micState());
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

const setMediaSource = (id) => pc.media.select(id);

module.exports = { execute, readLive, readArt, readAudio, readWindows, readPresetState, setMediaSource, smarthome, tuya, homeAssistant };
