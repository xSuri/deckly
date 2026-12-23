"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { validateAction, validateConfig, validatePin } = require("../lib/validate");
const sec = require("../lib/security");
const { dueKey } = require("../lib/scheduler");
const { psq } = require("../lib/powershell");
const { migrate, publicConfig } = require("../lib/config");
const fmt = require("../lib/fmt");
const taskbar = require("../lib/taskbar");
const flyout = require("../lib/flyout");

function launcherSource() {
  const fs = require("fs");
  const path = require("path");
  const dir = path.join(__dirname, "..", "launcher");
  return fs.readdirSync(dir).filter((f) => f.endsWith(".cs")).sort().map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n");
}
const defaults = require("../config.default.json");

test("psq podwaja zwykłe i typograficzne apostrofy", () => {
  assert.equal(psq("it's"), "it''s");
  assert.equal(psq("a’b"), "a’’b");
  assert.equal(psq("x‘y‚z‛"), "x‘‘y‚‚z‛‛");
});

test("validateAction przepuszcza poprawne akcje i czyści pola", () => {
  assert.deepEqual(validateAction({ type: "media", key: "next", extra: 1 }), { type: "media", key: "next" });
  assert.deepEqual(validateAction({ type: "volume", key: "set", level: 140 }), { type: "volume", key: "set", level: 100 });
  assert.deepEqual(validateAction({ type: "volume", key: "up" }), { type: "volume", key: "up", steps: 3 });
  assert.deepEqual(validateAction({ type: "hotkey", combo: ["s", "win", "SHIFT"] }), { type: "hotkey", combo: ["SHIFT", "WIN", "S"] });
  assert.deepEqual(validateAction({ type: "open", target: "  calc.exe ", args: "" }), { type: "open", target: "calc.exe" });
  assert.equal(validateAction({ type: "text", text: "a\u0000b" }).text, "ab");
});

test("validateAction odrzuca błędne dane", () => {
  assert.throws(() => validateAction({ type: "nope" }), /typ akcji/);
  assert.throws(() => validateAction({ type: "media", key: "boom" }), /klawisz/);
  assert.throws(() => validateAction({ type: "hotkey", combo: ["CTRL", "DROP_TABLE"] }), /Nieznany klawisz/);
  assert.throws(() => validateAction({ type: "open", target: "" }), /wymagane/);
  assert.throws(() => validateAction({ type: "ps", command: "x".repeat(9000) }), /za długie/);
});

test("makro: limity i zakaz zagnieżdżania", () => {
  const ok = validateAction({
    type: "macro",
    steps: [{ action: { type: "media", key: "playpause" }, delay: 500 }, { action: { type: "text", text: "hej" } }],
  });
  assert.equal(ok.steps.length, 2);
  assert.equal(ok.steps[1].delay, 0);
  assert.throws(() => validateAction({ type: "macro", steps: [{ action: { type: "macro", steps: [] } }] }), /Krok 1/);
  assert.throws(() => validateAction({ type: "macro", steps: [{ action: { type: "page", page: "x" } }] }), /Krok 1/);
  const tooLong = Array.from({ length: 5 }, () => ({ action: { type: "media", key: "next" }, delay: 30000 }));
  assert.throws(() => validateAction({ type: "macro", steps: tooLong }), /2 minuty/);
});

test("validateConfig: domyślna konfiguracja przechodzi, ustawienia serwera są chronione", () => {
  const current = { settings: { name: "X", pinHash: "aa", pinSalt: "bb", port: 7788 }, schedules: [] };
  const out = validateConfig({ ...defaults, settings: { name: "Nowy", pinHash: "hack", port: 1 } }, current);
  assert.equal(out.settings.name, "Nowy");
  assert.equal(out.settings.pinHash, "aa");
  assert.equal(out.settings.port, 7788);
  assert.equal(out.pages.length, defaults.pages.length);
});

test("validateConfig: błąd wskazuje stronę i przycisk", () => {
  const bad = { pages: [{ id: "p", name: "Gry", buttons: [{ label: "Steam", action: { type: "open", target: "" } }] }] };
  assert.throws(() => validateConfig(bad, {}), /Strona "Gry": Przycisk "Steam"/);
});

test("validateConfig: harmonogram bez istniejących przycisków znika, nowy dostaje since", () => {
  const cfg = {
    pages: [{ id: "p", name: "A", buttons: [{ id: "b1", label: "x", action: { type: "media", key: "next" } }] }],
    schedules: [
      { id: "s1", name: "ok", buttons: ["b1"], when: { mode: "daily", time: "07:30" } },
      { id: "s2", name: "sierota", buttons: ["nie-ma"], when: { mode: "daily", time: "07:30" } },
    ],
  };
  const out = validateConfig(cfg, {});
  assert.equal(out.schedules.length, 1);
  assert.ok(out.schedules[0].since > Date.now() - 120000);
});

test("validatePin", () => {
  assert.equal(validatePin(""), "");
  assert.equal(validatePin(" 1234 "), "1234");
  assert.throws(() => validatePin("12a4"), /cyfr/);
  assert.throws(() => validatePin("123"), /cyfr/);
});

test("PIN: hash + weryfikacja stałoczasowa", () => {
  const settings = sec.hashPin("2580");
  assert.ok(sec.verifyPin("2580", settings));
  assert.ok(!sec.verifyPin("2581", settings));
  assert.ok(!sec.verifyPin(undefined, settings));
  assert.ok(sec.verifyPin("cokolwiek", {}));
});

test("blokada po błędnych PIN-ach rośnie wykładniczo", () => {
  const lim = new sec.AuthLimiter({ freeAttempts: 3, baseMs: 1000, maxMs: 10000 });
  assert.equal(lim.fail("ip"), 0);
  assert.equal(lim.fail("ip"), 0);
  assert.equal(lim.fail("ip"), 1);
  assert.equal(lim.fail("ip"), 2);
  lim.success("ip");
  assert.equal(lim.retryAfter("ip"), 0);
});

test("Host i Origin", () => {
  assert.ok(sec.hostAllowed("localhost:7788"));
  assert.ok(sec.hostAllowed("127.0.0.1:7788"));
  assert.ok(sec.hostAllowed("[::1]:7788"));
  assert.ok(!sec.hostAllowed("evil.example.com:7788"));
  assert.ok(sec.hostAllowed("deck.home.arpa", ["deck.home.arpa"]));
  assert.ok(sec.originAllowed(undefined, "localhost:7788"));
  assert.ok(sec.originAllowed("http://localhost:7788", "localhost:7788"));
  assert.ok(!sec.originAllowed("http://evil.example.com", "localhost:7788"));
  assert.ok(!sec.originAllowed("null", "localhost:7788"));
});

test("PIN z podprotokołu WebSocket", () => {
  const p = Buffer.from("1234").toString("base64url");
  assert.equal(sec.pinFromProtocols(`deck.v2, pin.${p}`), "1234");
  assert.equal(sec.pinFromProtocols("deck.v2"), "");
});

test("harmonogram: daily, weekly, once i okno spóźnienia", () => {
  const now = new Date(2026, 11, 7, 7, 31, 0);
  const daily = { enabled: true, since: 0, when: { mode: "daily", time: "07:30" } };
  assert.equal(dueKey(daily, now), "2026-12-07T07:30");
  assert.equal(dueKey({ ...daily, lastKey: "2026-12-07T07:30" }, now), null);
  assert.equal(dueKey(daily, new Date(2026, 11, 7, 7, 45)), null);
  assert.equal(dueKey({ ...daily, enabled: false }, now), null);
  assert.equal(dueKey({ ...daily, since: now.getTime() }, now), null);

  const weekly = { enabled: true, since: 0, when: { mode: "weekly", time: "07:30", days: [2, 3, 4, 5, 6] } };
  assert.equal(dueKey(weekly, now), null);
  assert.equal(dueKey({ ...weekly, when: { ...weekly.when, days: [1] } }, now), "2026-12-07T07:30");

  const once = { enabled: true, since: 0, when: { mode: "once", at: "2026-12-07T07:30" } };
  assert.equal(dueKey(once, now), "once:2026-12-07T07:30");
  assert.equal(dueKey(once, new Date(2026, 11, 7, 7, 29)), null);
});

test("migracja v1 -> v2 hashuje PIN i chowa go przed panelem", () => {
  const cfg = { settings: { name: "A", pin: "1234" }, pages: [{ id: "p", name: "x", buttons: [] }] };
  assert.ok(migrate(cfg));
  assert.equal(cfg.settings.pin, undefined);
  assert.ok(sec.verifyPin("1234", cfg.settings));
  const pub = publicConfig(cfg);
  assert.equal(pub.settings.pinSet, true);
  assert.equal(pub.settings.pinHash, undefined);
  assert.deepEqual(pub.schedules, []);
});

const { filterApps, prettyAppName } = require("../lib/apps");
const { GpuMonitor, parseSmiLine } = require("../lib/gpu");
const { parseProcLines, groupProcesses, pickNetwork } = require("../lib/sysinfo");

test("filterApps odrzuca deinstalatory, dokumenty i duplikaty oraz sortuje po polsku", () => {
  const out = filterApps([
    { n: "Żółw", id: "C:/Apps/zolw.exe" },
    { n: "Spotify", id: "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify" },
    { n: "Odinstaluj Grę", id: "C:/Gra/unins000.exe" },
    { n: "Readme", id: "C:/Gra/readme.txt" },
    { n: "Strona", id: "https://example.com" },
    { n: "Folder", id: "C:/Users/Kat" },
    { n: "Spotify", id: "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify" },
    { n: "Aparat", id: "Microsoft.WindowsCamera_8wekyb3d8bbwe!App" },
  ]);
  assert.deepEqual(out.map((a) => a.name), ["Aparat", "Spotify", "Żółw"]);
});

test("prettyAppName robi czytelną nazwę z identyfikatora aplikacji", () => {
  assert.equal(prettyAppName("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"), "Spotify");
  assert.equal(prettyAppName("Microsoft.ZuneMusic_8wekyb3d8bbwe!App"), "ZuneMusic");
  assert.equal(prettyAppName("chrome.exe"), "Google Chrome");
  assert.equal(prettyAppName(""), "");
});

test("parseSmiLine zamienia MiB na GB i [N/A] na null", () => {
  const g = parseSmiLine("NVIDIA GeForce RTX 4070, 37, 12, 2048, 12282, 55, 41.5, 200.00, [N/A], 2520, 10501, 3105");
  assert.equal(g.name, "NVIDIA GeForce RTX 4070");
  assert.equal(g.util, 37);
  assert.equal(g.memUsed, 2);
  assert.equal(g.memTotal, 11.99);
  assert.equal(g.fan, null);
  assert.equal(parseSmiLine("za, mało"), null);
});

test("groupProcesses liczy % CPU z różnicy czasu i grupuje po nazwie", () => {
  const prev = parseProcLines("1|chrome|10|100\n2|chrome|5|100\n3|Idle|0|0");
  const cur = parseProcLines("1|chrome|12|150\n2|chrome|6|50\n3|Idle|99|0\n4|nowy|1|10");
  const out = groupProcesses(prev, cur, 1, 4);
  const chrome = out.find((p) => p.name === "chrome");
  assert.equal(chrome.count, 2);
  assert.equal(chrome.cpu, 75);
  assert.equal(chrome.mem, 200);
  assert.equal(out.find((p) => p.name === "nowy").cpu, 0);
  assert.ok(!out.some((p) => p.name === "Idle"));
});

test("pickNetwork pomija wirtualne karty", () => {
  const net = pickNetwork([
    { n: "Ethernet", d: "Realtek PCIe 2.5GbE", rx: 100, tx: 10, sp: 2500000000 },
    { n: "vEthernet (WSL)", d: "Hyper-V Virtual Ethernet Adapter", rx: 9999, tx: 9999, sp: 10000000000 },
  ]);
  assert.equal(net.rx, 100);
  assert.equal(net.name, "Ethernet");
});

test("rozmiar kafelka: dowolne WxH od 1 do 6, reszta wraca do 1x1", () => {
  const cfg = validateConfig({
    version: 2,
    pages: [{ id: "p", name: "Strona", buttons: [
      { id: "a", label: "A", size: "3x2", action: { type: "media", key: "next" } },
      { id: "b", label: "B", size: "7x1", action: { type: "media", key: "next" } },
      { id: "c", label: "C", size: "2x2; drop", action: { type: "media", key: "next" } },
    ] }],
    schedules: [],
    settings: {},
  });
  assert.deepEqual(cfg.pages[0].buttons.map((b) => b.size), ["3x2", "1x1", "1x1"]);
});

test("media seek wymaga pozycji w sekundach, zaokrągla ją i przycina", () => {
  assert.deepEqual(validateAction({ type: "media", key: "seek", position: 42.7 }), { type: "media", key: "seek", position: 43 });
  assert.equal(validateAction({ type: "media", key: "seek", position: 999999 }).position, 86400);
  assert.throws(() => validateAction({ type: "media", key: "eject" }));
});

const fs = require("fs");
const os = require("os");
const path = require("path");
const { TuyaCloud, signRequest, signUrl, deviceCaps, hexToHsv } = require("../lib/tuya");

test("podpis Tuya zgadza się z przykładami z dokumentacji", () => {
  const base = {
    clientId: "1KAD46OrT9HafiKdsXeg",
    secret: "4OHBOnWOqaEC1mWXOpVL3yV50s0qGSRC",
    t: 1588925778000,
    nonce: "5138cc3a9033d69856923fd07b491173",
    method: "GET",
    signHeaders: "area_id:29a33e8796834b1efa6\ncall_id:8afdb70ab2ed11eb85290242ac130003\n",
  };
  assert.equal(signRequest({ ...base, url: "/v1.0/token?grant_type=1" }), "9E48A3E93B302EEECC803C7241985D0A34EB944F40FB573C7B5C2A82158AF13E");
  assert.equal(
    signRequest({ ...base, accessToken: "3f4eda2bdec17232f67c0b188af3eec1", url: "/v2.0/apps/schema/users?page_no=1&page_size=50" }),
    "AE4481C692AA80B25F3A7E12C3A5FD9BBF6251539DD78E565A1A72A508A88784"
  );
});

test("signUrl sortuje parametry i pomija puste", () => {
  assert.equal(signUrl("/v1.0/x", { size: 50, last_row_key: "", a: 1 }), "/v1.0/x?a=1&size=50");
  assert.equal(signUrl("/v1.0/x", { q: "a b" }, true), "/v1.0/x?q=a%20b");
  assert.equal(signUrl("/v1.0/x"), "/v1.0/x");
});

test("akcja smart: urządzenie, działanie z listy, jasność i kolor", () => {
  assert.deepEqual(validateAction({ type: "smart", device: "bf12ab34cd56ef", op: "toggle", name: " Lampka ", junk: 1 }), { type: "smart", device: "bf12ab34cd56ef", op: "toggle", name: "Lampka" });
  assert.equal(validateAction({ type: "smart", device: "bf12ab34cd56ef", op: "brightness", level: 250 }).level, 100);
  assert.equal(validateAction({ type: "smart", device: "bf12ab34cd56ef", op: "color", color: "#FF8800" }).color, "#ff8800");
  assert.throws(() => validateAction({ type: "smart", device: "../../etc", op: "on" }), /urządzenie/i);
  assert.throws(() => validateAction({ type: "smart", device: "bf12ab34cd56ef", op: "rm -rf" }), /działanie/);
  assert.throws(() => validateAction({ type: "smart", device: "bf12ab34cd56ef", op: "color", color: "red" }), /kolor/i);
  assert.equal(validateAction({ type: "macro", steps: [{ action: { type: "smart", device: "bf12ab34cd56ef", op: "off" } }] }).steps[0].action.op, "off");
});

test("deviceCaps rozpoznaje włącznik, jasność i kolor; hexToHsv", () => {
  const caps = deviceCaps([{ code: "switch_led", value: true }, { code: "bright_value_v2", value: 500 }, { code: "colour_data_v2", value: "{}" }, { code: "work_mode", value: "white" }]);
  assert.deepEqual(caps, { switch: "switch_led", bright: "bright_value_v2", colour: "colour_data_v2", temp: null, mode: true, modes: ["white", "colour"], countdown: null, on: true });
  assert.equal(deviceCaps([{ code: "switch_1", value: false }]).switch, "switch_1");
  assert.equal(deviceCaps([{ code: "switch_1", value: 3 }]).switch, null);
  assert.deepEqual(hexToHsv("#ff0000"), { h: 0, s: 1, v: 1 });
  assert.equal(hexToHsv("#0000ff").h, 240);
  assert.equal(hexToHsv("#ffffff").s, 0);
});

function fakeTuya({ expireOnce = false, offline = false } = {}) {
  const calls = [];
  let tokenN = 0;
  let expired = expireOnce;
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    calls.push({ method: init.method, path: u.pathname, search: u.search, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    const ok = (result) => ({ json: async () => ({ success: true, t: Date.now(), result }) });
    if (u.pathname === "/v1.0/token") return ok({ access_token: `tok${++tokenN}`, expire_time: 7200 });
    if (expired) {
      expired = false;
      return { json: async () => ({ success: false, code: 1010, msg: "token invalid", t: Date.now() }) };
    }
    if (u.pathname.endsWith("/associated-users/devices")) {
      return ok({ has_more: false, devices: [{ id: "bf12ab34cd56ef", name: "Lampka", category: "dj", online: true, local_key: "SEKRET", status: [{ code: "switch_led", value: false }, { code: "bright_value_v2", value: 10 }] }] });
    }
    if (u.pathname.endsWith("/status")) return ok([{ code: "switch_led", value: false }, { code: "bright_value_v2", value: 10 }, { code: "work_mode", value: "white" }, { code: "colour_data_v2", value: "{\"h\":0,\"s\":0,\"v\":0}" }]);
    if (u.pathname.endsWith("/functions")) return ok({ functions: [{ code: "bright_value_v2", values: "{\"min\":10,\"max\":1000}" }] });
    if (u.pathname.endsWith("/commands")) {
      if (offline) return { json: async () => ({ success: false, code: 2001, msg: "device is offline", t: Date.now() }) };
      return ok(true);
    }
    return { json: async () => ({ success: false, code: 1108, msg: "uri path invalid" }) };
  };
  return { calls, fetchImpl };
}

function tmpFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), "deck-sh-")), "config.smarthome.json");
}

test("TuyaCloud: łączenie zapisuje klucze dopiero po udanej liście, bez local_key", async () => {
  const file = tmpFile();
  const { calls, fetchImpl } = fakeTuya();
  const cloud = new TuyaCloud({ file, fetchImpl, baseUrl: "https://tuya.test" });
  assert.equal(cloud.configured, false);
  await assert.rejects(cloud.connect({ accessId: "krótki", accessSecret: "x".repeat(32), region: "eu" }), /Access ID/);
  assert.equal(fs.existsSync(file), false);
  const devices = await cloud.connect({ accessId: "abcdefghij1234567890", accessSecret: "s".repeat(32), region: "eu" });
  assert.equal(devices.length, 1);
  assert.equal(JSON.stringify(devices).includes("SEKRET"), false);
  assert.equal(devices[0].caps.switch, "switch_led");
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).accessId, "abcdefghij1234567890");
  const st = cloud.status();
  assert.equal(st.configured, true);
  assert.equal(JSON.stringify(st).includes("s".repeat(32)), false);
  assert.equal(st.accessId, "abcd…890");
  const list = calls.find((c) => c.path.endsWith("/associated-users/devices"));
  assert.equal(list.headers.client_id, "abcdefghij1234567890");
  assert.equal(list.headers.access_token, "tok1");
  assert.equal(list.headers.sign_method, "HMAC-SHA256");
  assert.match(list.headers.sign, /^[0-9A-F]{64}$/);
  cloud.disconnect();
  assert.equal(fs.existsSync(file), false);
  assert.equal(cloud.configured, false);
});

test("TuyaCloud: przełączanie, jasność w zakresie urządzenia, ponowienie po wygasłym tokenie", async () => {
  const file = tmpFile();
  fs.writeFileSync(file, JSON.stringify({ accessId: "abcdefghij1234567890", accessSecret: "s".repeat(32), region: "eu" }));
  const { calls, fetchImpl } = fakeTuya({ expireOnce: true });
  const cloud = new TuyaCloud({ file, fetchImpl, baseUrl: "https://tuya.test" });
  assert.equal(await cloud.run({ device: "bf12ab34cd56ef", op: "toggle", name: "Lampka" }), "Lampka: włączone");
  assert.equal(calls.filter((c) => c.path === "/v1.0/token").length, 2);
  const cmd = calls.filter((c) => c.path.endsWith("/commands")).pop();
  assert.deepEqual(cmd.body, { commands: [{ code: "switch_led", value: true }] });
  assert.equal(cmd.headers["Content-Type"], "application/json");

  assert.equal(await cloud.run({ device: "bf12ab34cd56ef", op: "brightness", level: 50 }), "jasność 50%");
  const b = calls.filter((c) => c.path.endsWith("/commands")).pop();
  assert.deepEqual(b.body.commands, [{ code: "switch_led", value: true }, { code: "bright_value_v2", value: 505 }]);

  await cloud.run({ device: "bf12ab34cd56ef", op: "color", color: "#00ff00" });
  const c = calls.filter((x) => x.path.endsWith("/commands")).pop();
  assert.deepEqual(c.body.commands.slice(1), [{ code: "work_mode", value: "colour" }, { code: "colour_data_v2", value: { h: 120, s: 1000, v: 1000 } }]);
});

test("TuyaCloud: czytelne błędy (brak kluczy, urządzenie offline)", async () => {
  const empty = new TuyaCloud({ file: tmpFile(), fetchImpl: fakeTuya().fetchImpl, baseUrl: "https://tuya.test" });
  await assert.rejects(empty.run({ device: "bf12ab34cd56ef", op: "on" }), (err) => err.status === 409 && /Ustawieniach/.test(err.message));
  const file = tmpFile();
  fs.writeFileSync(file, JSON.stringify({ accessId: "abcdefghij1234567890", accessSecret: "s".repeat(32), region: "eu" }));
  const cloud = new TuyaCloud({ file, fetchImpl: fakeTuya({ offline: true }).fetchImpl, baseUrl: "https://tuya.test" });
  await assert.rejects(cloud.run({ device: "bf12ab34cd56ef", op: "on" }), /offline/);
});

function fakeRgbLamp(state = {}) {
  const calls = [];
  const st = { on: true, mode: "colour", h: 180, s: 1000, v: 600, countdown: 0, ...state };
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method, path: u.pathname, body });
    const ok = (result) => ({ json: async () => ({ success: true, t: Date.now(), result }) });
    if (u.pathname === "/v1.0/token") return ok({ access_token: "tok", expire_time: 7200 });
    const status = () => [
      { code: "switch_led", value: st.on },
      { code: "work_mode", value: st.mode },
      { code: "colour_data", value: JSON.stringify({ h: st.h, s: st.s, v: st.v }) },
      { code: "countdown", value: st.countdown },
    ];
    if (u.pathname.endsWith("/associated-users/devices")) return ok({ has_more: false, devices: [{ id: "bf00rgb0lamp01", name: "Lampki", category: "dd", online: true, status: status() }] });
    if (u.pathname.endsWith("/status")) return ok(status());
    if (u.pathname.endsWith("/functions")) {
      return ok({
        functions: [
          { code: "switch_led", type: "Boolean", values: "{}" },
          { code: "work_mode", type: "Enum", values: '{"range":["white","colour","scene","music"]}' },
          { code: "colour_data", type: "Json", values: '{"h":{"min":0,"max":360},"s":{"min":0,"max":1000},"v":{"min":0,"max":1000}}' },
          { code: "countdown", type: "Integer", values: '{"unit":"s","min":0,"max":86400}' },
        ],
      });
    }
    if (u.pathname.endsWith("/commands")) return ok(true);
    return { json: async () => ({ success: false, code: 1108, msg: "uri path invalid" }) };
  };
  return { calls, fetchImpl, st };
}

function rgbCloud(state) {
  const file = tmpFile();
  fs.writeFileSync(file, JSON.stringify({ accessId: "abcdefghij1234567890", accessSecret: "s".repeat(32), region: "eu" }));
  const fake = fakeRgbLamp(state);
  const cloud = new TuyaCloud({ file, fetchImpl: fake.fetchImpl, baseUrl: "https://tuya.test" });
  const last = () => fake.calls.filter((c) => c.path.endsWith("/commands")).pop()?.body?.commands;
  return { cloud, last, ...fake };
}

test("TuyaCloud: lampa RGB ze skalą 1000 (stan, tryby, wyłącznik czasowy z opisu funkcji)", async () => {
  const { cloud } = rgbCloud();
  const [d] = await cloud.devices();
  assert.deepEqual(d.caps.modes, ["white", "colour", "scene", "music"]);
  assert.equal(d.caps.countdown, "countdown");
  assert.equal(d.state.level, 60);
  assert.equal(d.state.color, "#00ffff");
  const white = require("../lib/tuya").deviceState([{ code: "switch_led", value: true }, { code: "work_mode", value: "white" }, { code: "colour_data", value: "{}" }]);
  assert.equal(white.level, null);
  assert.match(white.color, /^#[0-9a-f]{6}$/);
});

test("TuyaCloud: jaśniej, ciemniej, jasność bez osobnego kodu, kolor z jasnością", async () => {
  let t = rgbCloud();
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "brighter", step: 20 }), "jasność 80%");
  assert.deepEqual(t.last(), [{ code: "switch_led", value: true }, { code: "colour_data", value: { h: 180, s: 1000, v: 800 } }]);
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "dimmer", step: 50 }), "jasność 10%");
  assert.equal(t.last()[1].value.v, 100);
  t = rgbCloud({ v: 30 });
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "dimmer", step: 20 }), "jasność 1%");
  t = rgbCloud({ v: 950 });
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "brighter", step: 20 }), "jasność 100%");
  t = rgbCloud({ on: false });
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "dimmer", name: "Lampki" }), "Lampki: jest wyłączone");
  assert.equal(t.last(), undefined);
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "brighter" }), "jasność 60%");
  t = rgbCloud({ mode: "white" });
  await t.cloud.run({ device: "bf00rgb0lamp01", op: "brightness", level: 40 });
  assert.deepEqual(t.last(), [{ code: "switch_led", value: true }, { code: "work_mode", value: "colour" }, { code: "colour_data", value: { h: 0, s: 0, v: 400 } }]);
  t = rgbCloud();
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "color", color: "#ff0000", level: 25 }), "kolor ustawiony, jasność 25%");
  assert.deepEqual(t.last().slice(1), [{ code: "work_mode", value: "colour" }, { code: "colour_data", value: { h: 0, s: 1000, v: 250 } }]);
});

test("TuyaCloud: kolejny kolor, scena, biel i wyłącznik czasowy", async () => {
  let t = rgbCloud({ h: 178 });
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "cycle" }), "kolor niebieski");
  assert.deepEqual(t.last()[2], { code: "colour_data", value: { h: 220, s: 1000, v: 600 } });
  t = rgbCloud({ h: 350 });
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "cycle" }), "kolor pomarańczowy");
  t = rgbCloud({ mode: "white" });
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "cycle" }), "kolor czerwony");
  assert.equal(t.last()[2].value.v, 1000);
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "scene" }), "scena z aplikacji");
  assert.deepEqual(t.last(), [{ code: "switch_led", value: true }, { code: "work_mode", value: "scene" }]);
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "white" }), "światło białe");
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "sleep", minutes: 90, name: "Lampki" }), "Lampki: wyłączy się za 1 godz. 30 min");
  assert.deepEqual(t.last(), [{ code: "countdown", value: 5400 }]);
  t = rgbCloud({ on: false });
  assert.equal(await t.cloud.run({ device: "bf00rgb0lamp01", op: "sleep", minutes: 30 }), "już wyłączone");
  assert.equal(t.last(), undefined);
  const file = tmpFile();
  fs.writeFileSync(file, JSON.stringify({ accessId: "abcdefghij1234567890", accessSecret: "s".repeat(32), region: "eu" }));
  const old = new TuyaCloud({ file, fetchImpl: fakeTuya().fetchImpl, baseUrl: "https://tuya.test" });
  await assert.rejects(old.run({ device: "bf12ab34cd56ef", op: "scene" }), /scen/);
  await assert.rejects(old.run({ device: "bf12ab34cd56ef", op: "sleep", minutes: 5 }), /wyłącznika czasowego/);
  assert.deepEqual(validateAction({ type: "smart", device: "bf00rgb0lamp01", op: "dimmer" }), { type: "smart", device: "bf00rgb0lamp01", op: "dimmer", step: 20 });
  assert.equal(validateAction({ type: "smart", device: "bf00rgb0lamp01", op: "sleep", minutes: 9999 }).minutes, 1440);
  assert.equal(validateAction({ type: "smart", device: "bf00rgb0lamp01", op: "color", color: "#00FF00", level: 40 }).level, 40);
  assert.equal("level" in validateAction({ type: "smart", device: "bf00rgb0lamp01", op: "cycle", level: 40 }), false);
});

const { processCandidates, runningButtonIds } = require("../lib/procs");
const { Timers } = require("../lib/timers");
const { deviceState, hsvToHex } = require("../lib/tuya");
const { cleanPsError } = require("../lib/powershell");
const store = require("../lib/config");

test("procs: nazwy procesów z celu akcji open", () => {
  assert.deepEqual(processCandidates("C:\\Program Files\\Notepad++\\notepad++.exe"), ["notepad++"]);
  assert.deepEqual(processCandidates("shell:AppsFolder\\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"), ["spotify"]);
  assert.deepEqual(processCandidates("shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"), ["calculatorapp"]);
  assert.deepEqual(processCandidates("shell:AppsFolder\\Microsoft.Office.WINWORD.EXE.15"), ["winword"]);
  assert.deepEqual(processCandidates("shell:AppsFolder\\Chrome._crx_kippjfofjhcoapiogbkgbpmgej"), []);
  assert.deepEqual(processCandidates("shell:AppsFolder\\Claude_pzs8sxrjxfjjc!Claude"), ["claude"]);
  assert.deepEqual(processCandidates("shell:AppsFolder\\Microsoft.VisualStudioCode"), ["code"]);
  assert.deepEqual(processCandidates("shell:AppsFolder\\Chrome"), ["chrome"]);
  assert.deepEqual(processCandidates("wt"), ["windowsterminal"]);
  assert.deepEqual(processCandidates("spotify:"), ["spotify"]);
  assert.deepEqual(processCandidates("ms-settings:display"), ["systemsettings"]);
  assert.deepEqual(processCandidates("https://youtube.com"), []);
  assert.deepEqual(processCandidates("C:\\Users\\x\\Downloads"), []);
  assert.deepEqual(processCandidates("D:\\raport.pdf"), []);
  assert.deepEqual(processCandidates("explorer.exe"), []);
});

test("procs: działające przyciski po nazwach okien", () => {
  const buttons = [
    { id: "a", action: { type: "open", target: "shell:AppsFolder\\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify" } },
    { id: "b", action: { type: "open", target: "notepad.exe" } },
    { id: "c", action: { type: "media", key: "next" } },
  ];
  assert.deepEqual(runningButtonIds(buttons, new Set(["spotify", "chrome"])), ["a"]);
});

test("validateAction: audio, minutnik, narzędzie, pauza, focus", () => {
  assert.deepEqual(validateAction({ type: "audio", op: "output", device: "{0.0.0.00000000}.{b436a1c8-0156-473f-9c24-6e529a5e25b8}", name: "Słuchawki", x: 1 }), {
    type: "audio",
    op: "output",
    device: "{0.0.0.00000000}.{b436a1c8-0156-473f-9c24-6e529a5e25b8}",
    name: "Słuchawki",
  });
  for (const device of ["-x", "a\nb", ...(process.platform === "win32" ? ["'; Remove-Item C:\\ -Recurse"] : [])]) {
    assert.throws(() => validateAction({ type: "audio", op: "output", device }), /urządzenie/);
  }
  assert.deepEqual(validateAction({ type: "audio", op: "mic" }), { type: "audio", op: "mic", mode: "toggle" });
  assert.deepEqual(validateAction({ type: "audio", op: "appvol", app: "Spotify", level: 140 }), { type: "audio", op: "appvol", app: "spotify", level: 100 });
  assert.throws(() => validateAction({ type: "audio", op: "appmute", app: "a'b" }), /aplikacja/);
  assert.deepEqual(validateAction({ type: "timer", minutes: 30, then: "pause" }), { type: "timer", minutes: 30, then: "pause" });
  assert.equal(validateAction({ type: "timer", minutes: 5, then: "format-c" }).then, "none");
  assert.throws(() => validateAction({ type: "timer", minutes: 5, then: "button", button: "x y" }), /przycisk/);
  assert.deepEqual(validateAction({ type: "tool", tool: "touchpad" }), { type: "tool", tool: "touchpad" });
  assert.throws(() => validateAction({ type: "macro", steps: [{ action: { type: "tool", tool: "touchpad" } }] }), /krokiem presetu/);
  assert.deepEqual(validateAction({ type: "media", key: "pause" }), { type: "media", key: "pause" });
  assert.deepEqual(validateAction({ type: "open", target: "x.exe", focus: false }), { type: "open", target: "x.exe", focus: false });
  assert.deepEqual(validateAction({ type: "open", target: "x.exe", focus: true }), { type: "open", target: "x.exe" });
});

test("validateConfig: kolor strony z listy", () => {
  const cfg = validateConfig({ pages: [{ id: "p1", name: "A", color: "violet", buttons: [] }, { id: "p2", name: "B", color: "red;}", buttons: [] }] }, {});
  assert.equal(cfg.pages[0].color, "violet");
  assert.equal(cfg.pages[1].color, undefined);
});

test("Timers: start, przedłużenie, anulowanie, limity", async () => {
  const done = [];
  const changes = [];
  const t = new Timers({ onDone: (x) => done.push(x), onChange: (l) => changes.push(l.length) });
  assert.throws(() => t.start({ seconds: 2 }), /od 5 sekund/);
  assert.throws(() => t.start({ minutes: 60 * 25 }), /24 godzin/);
  const a = t.start({ seconds: 600, label: "Pizza", then: "pause" });
  assert.equal(a.then, "pause");
  assert.doesNotThrow(() => JSON.stringify(a));
  assert.equal(t.list().length, 1);
  const e = t.extend(a.id, 300);
  assert.equal(e.total, 900);
  assert.equal(t.cancel(a.id), true);
  assert.equal(t.cancel(a.id), false);
  assert.equal(t.start({ seconds: 5, then: "rm -rf" }).then, "none");
  assert.equal(t.start({ seconds: 5, from: "b-1" }).from, "b-1");
  assert.equal("from" in t.start({ seconds: 5, from: "../x" }), false);
  t.stopAll();

  let now = 1000;
  const t2 = new Timers({ onDone: (x) => done.push(x), now: () => now });
  const b = t2.start({ seconds: 5 });
  now += 10000;
  t2.fire(b.id);
  assert.equal(done.length, 1);
  assert.equal(done[0].id, b.id);
  assert.equal(done[0]._timer, undefined);
  assert.deepEqual(t2.list(), []);
});

test("Preset: postęp wskazuje krok, który się nie udał, a minutnik wie, z którego przycisku ruszył", async () => {
  const { execute } = require("../actions");
  const { Timers } = require("../lib/timers");
  const timers = new Timers();
  const seen = [];
  const ctx = { timers, buttonId: "b-7", onStep: (...step) => seen.push(step) };
  const timer = { action: { type: "timer", minutes: 1, then: "none" } };
  await execute({ type: "macro", steps: [timer, timer] }, ctx);
  assert.deepEqual(seen, [[0, 2], [1, 2], [2, 2]]);
  assert.deepEqual(timers.list().map((t) => t.from), ["b-7", "b-7"]);
  timers.stopAll();
  seen.length = 0;
  timers.start = () => {
    throw new Error("nie teraz");
  };
  await assert.rejects(execute({ type: "macro", steps: [timer, timer] }, ctx), /Krok 1: nie teraz/);
  assert.deepEqual(seen, [[0, 2], [0, 2, true]]);
});

test("Timers: minutnik, którego czas minął podczas uśpienia komputera, jest spóźniony", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  const done = [];
  const timers = new Timers({ onDone: (x) => done.push(x), now: () => now });
  const pass = (seconds) => {
    for (let i = 0; i < seconds; i++) {
      now += 1000;
      t.mock.timers.tick(1000);
    }
  };
  timers.start({ minutes: 2, then: "sleep" });
  pass(119);
  assert.equal(done.length, 0);
  pass(1);
  assert.equal(done.length, 1, "kończy się co do sekundy");
  assert.equal(done[0].late, undefined);

  timers.start({ minutes: 30, then: "sleep" });
  pass(60);
  now += 8 * 3600e3;
  pass(30);
  assert.equal(done.length, 2, "zegar stał podczas uśpienia, minutnik i tak widzi, że czas minął");
  assert.equal(done[1].late, true);

  const longer = timers.start({ minutes: 30 });
  pass(60);
  now += 10 * 60e3;
  pass(30);
  assert.equal(timers.list()[0].id, longer.id, "krótkie uśpienie w trakcie odliczania niczego nie kończy");
  pass(18.5 * 60);
  assert.equal(done.length, 3);
  assert.equal(done[2].late, undefined);
});

test("Tryb gościa: role, osobny PIN, okrojona konfiguracja", () => {
  const settings = { ...sec.hashPin("1234"), guest: { ...sec.hashPin("5555"), pages: ["p2"] } };
  assert.equal(sec.roleFor("1234", settings), "admin");
  assert.equal(sec.roleFor("5555", settings), "guest");
  assert.equal(sec.roleFor("0000", settings), null);
  assert.equal(sec.roleFor(undefined, settings), null);
  assert.equal(sec.roleFor("", {}), "admin");
  assert.equal(sec.roleFor("5555", { guest: settings.guest }), "admin");

  const cfg = {
    version: 2,
    settings,
    schedules: [{ id: "s1" }],
    pages: [
      { id: "p1", name: "Prywatne", buttons: [{ id: "b1", action: { type: "ps", command: "secret" } }] },
      {
        id: "p2",
        name: "Impreza",
        buttons: [
          { id: "b2", action: { type: "ps", command: "Get-Secret" } },
          { id: "b3", action: { type: "page", page: "p1" } },
          { id: "b4", action: { type: "macro", steps: [{ delay: 0, action: { type: "text", text: "hasło" } }] } },
          { id: "b5", action: { type: "tool", tool: "touchpad" } },
          { id: "b6", action: { type: "open", target: "x.exe", args: "--token abc" } },
        ],
      },
    ],
  };
  const g = store.guestConfig(cfg);
  assert.deepEqual(g.pages.map((p) => p.id), ["p2"]);
  assert.deepEqual(g.schedules, []);
  assert.equal(g.settings.guest, undefined);
  assert.equal(JSON.stringify(g).includes("Get-Secret"), false);
  assert.equal(JSON.stringify(g).includes("hasło"), false);
  assert.equal(JSON.stringify(g).includes("abc"), false);
  assert.deepEqual(g.pages[0].buttons.map((b) => b.id), ["b2", "b4", "b6"]);
  assert.equal(store.guestButtons(cfg).has("b1"), false);
  assert.equal(store.guestButtons(cfg).get("b2").action.command, "Get-Secret");

  const pub = store.publicConfig(cfg);
  assert.deepEqual(pub.settings.guest, { enabled: true, pages: ["p2"] });
  assert.equal(JSON.stringify(pub).includes(settings.guest.pinHash), false);
});

test("Tuya: stan lampy do kafelka (kolor, jasność, biel)", () => {
  assert.equal(hsvToHex(0, 1, 1), "#ff0000");
  assert.equal(hsvToHex(120, 1, 1), "#00ff00");
  const colour = deviceState([
    { code: "switch_led", value: true },
    { code: "work_mode", value: "colour" },
    { code: "colour_data_v2", value: '{"h":240,"s":1000,"v":500}' },
  ]);
  assert.deepEqual(colour, { on: true, level: 50, color: "#0000ff", mode: "colour" });
  const white = deviceState([
    { code: "switch_led", value: false },
    { code: "work_mode", value: "white" },
    { code: "bright_value_v2", value: 1000 },
    { code: "temp_value_v2", value: 0 },
  ]);
  assert.equal(white.on, false);
  assert.equal(white.level, 100);
  assert.equal(white.color, "#ffb766");
});

test("cleanPsError: wyjątek z metody C# bez otoczki", () => {
  assert.equal(cleanPsError('Exception calling "SetAppLevel" with "2" argument(s): "Ta aplikacja teraz nie odtwarza dźwięku"'), "Ta aplikacja teraz nie odtwarza dźwięku");
});

test("akcja terminal: domyślne, cmd zawsze uruchamia, zły folder i powłoka odpadają", () => {
  const { terminalScript } = require("../lib/terminal");
  assert.deepEqual(validateAction({ type: "terminal" }), { type: "terminal", shell: "auto", window: "tab" });
  assert.deepEqual(validateAction({ type: "terminal", command: "git status  \n", dir: " ~\\dev ", admin: true, extra: 1 }), {
    type: "terminal", shell: "auto", window: "tab", dir: "~\\dev", command: "git status", run: false, admin: true,
  });
  assert.equal(validateAction({ type: "terminal", shell: "cmd", command: "dir" }).run, true);
  assert.throws(() => validateAction({ type: "terminal", dir: 'C:\\x" & calc' }), /niedozwolone/);
  assert.throws(() => validateAction({ type: "terminal", shell: "tcsh" }), /powłoka/);
  assert.throws(() => validateAction({ type: "terminal", window: "x" }), /okno/);

  const decode = (s) => Buffer.from(s.match(/'-EncodedCommand', '([A-Za-z0-9+/=]+)'/)[1], "base64").toString("utf16le");
  const typed = terminalScript({ type: "terminal", shell: "auto", window: "tab", dir: "D:\\it's", command: "echo 'a'", run: false });
  assert.match(typed, /ExpandEnvironmentVariables\('D:\\it''s'\)/);
  assert.match(decode(typed), /Insert\('echo ''a'''\)/);
  assert.match(typed, /'-w', '0', 'nt'/);
  assert.doesNotMatch(typed, /RunAs/);
  const run = terminalScript({ type: "terminal", shell: "powershell", window: "window", command: "npm run dev", run: true, admin: true });
  assert.match(decode(run), /AddToHistory\('npm run dev'\) \} catch \{\}\nnpm run dev$/);
  assert.match(run, /'-w', 'new', 'nt'/);
  assert.match(run, /\$p\.Verb = 'RunAs'/);
  assert.match(run, /BeginInvoke/);
  const g = store.guestConfig({ version: 2, settings: {}, pages: [{ id: "p", name: "P", buttons: [{ id: "t", action: { type: "terminal", shell: "auto", window: "tab", dir: "D:\\tajne", command: "deploy --token x", run: true } }] }] });
  assert.deepEqual(g.pages[0].buttons[0].action, { type: "terminal", shell: "auto", window: "tab" });
});

test("zamknij program: walidacja, procesy chronione, ikona strony", () => {
  const { closableProcesses } = require("../lib/procs");
  assert.deepEqual(validateAction({ type: "open", target: "discord:", close: true, args: "-x", focus: false }), { type: "open", target: "discord:", close: true });
  assert.deepEqual(validateAction({ type: "open", target: "discord:", close: true, force: true }), { type: "open", target: "discord:", close: true, force: true });
  assert.deepEqual(validateAction({ type: "open", target: "x.exe", close: "tak", force: true }), { type: "open", target: "x.exe" });
  assert.deepEqual(closableProcesses("discord:"), ["discord"]);
  assert.deepEqual(closableProcesses("C:\\Games\\Steam\\steam.exe"), ["steam"]);
  assert.deepEqual(closableProcesses("code"), ["code"]);
  for (const t of ["lsass.exe", "csrss", "winlogon.exe", "node", "node.exe", "powershell.exe", "pwsh", "explorer.exe", "C:\\Windows\\System32\\dwm.exe"]) {
    assert.deepEqual(closableProcesses(t), [], t);
  }
  const page = (extra) => validateConfig({ version: 2, settings: {}, pages: [{ id: "p", name: "Dev", buttons: [], ...extra }] }, {}).pages[0];
  assert.equal(page({ icon: "code", emoji: "💻" }).icon, "code");
  assert.equal(page({ icon: "code", emoji: "💻" }).emoji, undefined);
  assert.equal(page({ icon: "Zła ikona!" }).icon, undefined);
  assert.equal(page({ emoji: "💻" }).emoji, "💻");
});

test("aplikacja na komputerze: przeglądarka okna, ikona w zasobniku, urządzenia", () => {
  const desktop = require("../lib/desktop");
  const path = require("path");
  const env = { ProgramFiles: "C:/PF", "ProgramFiles(x86)": "C:/PF86", LOCALAPPDATA: "C:/U/AppData/Local" };
  const edge = path.join("C:/PF86", "Microsoft", "Edge", "Application", "msedge.exe");
  const chrome = path.join("C:/U/AppData/Local", "Google", "Chrome", "Application", "chrome.exe");
  assert.equal(desktop.findBrowser(env, (p) => p === edge || p === chrome, "win32"), edge);
  assert.equal(desktop.findBrowser(env, (p) => p === chrome, "win32"), chrome);
  assert.equal(desktop.findBrowser(env, () => false, "win32"), "");
  assert.ok(desktop.windowArgs(env, "win32").includes(`--user-data-dir=${path.join("C:/U/AppData/Local", "Deckly", "okno")}`));
  assert.equal(desktop.safePage("connect"), "connect");
  assert.equal(desktop.safePage(undefined), "");
  assert.equal(desktop.safePage("../x"), null);
  assert.equal(desktop.appUrl(7788, "connect"), "http://localhost:7788/?open=connect");
  const menu = desktop.hostMenu({ addr: "http://192.168.1.20:7788", label: "192.168.1.20:7788", autostart: true });
  assert.equal(menu.find((m) => m.id === "open").default, true);
  assert.equal(menu.find((m) => m.id === "connect").window, "?open=connect");
  assert.equal(menu.find((m) => m.id === "copy").copy, "http://192.168.1.20:7788");
  assert.equal(menu.find((m) => m.id === "copy").hint, "192.168.1.20:7788", "adres szarym tekstem z prawej");
  assert.equal(menu.find((m) => m.id === "autostart").checked, true);
  assert.equal(desktop.hostMenu({}).find((m) => m.id === "copy").enabled, false, "bez sieci nie ma czego kopiować");
  assert.equal(desktop.hostMenu({ taskbar: true }).find((m) => m.id === "taskbar").checked, true);
  const sec = menu.findIndex((m) => m && m.section === "Pasek zadań");
  assert.ok(sec > 0 && menu[sec - 1] === "-" && menu[sec + 1].id === "taskbar", "etykieta grupy po separatorze, przed parametrami");
  assert.ok(menu.every((m) => typeof m !== "object" || m.section || m.text.length <= 24), "krótkie nazwy pozycji");
  assert.equal(desktop.safePage("monitor"), "monitor", "kliknięcie parametrów na pasku otwiera monitor");
  assert.equal(desktop.hostMenu({ admin: "on" }).find((m) => m.id === "admin").checked, true);
  assert.equal(desktop.hostMenu({ admin: "starting" }).find((m) => m.id === "admin").enabled, false);
  assert.equal(desktop.hostMenu({}).find((m) => m.id === "fans").window, "?open=fans");
  assert.equal(desktop.safePage("fans"), "fans");
  const gi = taskbar.gaugeItems({ cpu: 32.4, ram: 52, cpuTemp: 47.6, gpu: { util: 91, temp: 71.6 } });
  assert.deepEqual(gi.map((g) => `${g.label} ${g.text} ${g.extra?.text}`), ["CPU 32% 48°", "GPU 91% 72°"]);
  assert.deepEqual(gi.map((g) => g.color), ["#22d3ee", "#fb7185"], "obciążenie: kolor wiersza, 90% = gorąco");
  assert.deepEqual(gi.map((g) => g.extra.color), [undefined, "#fb923c"], "temperatura w kolorze dopiero, gdy ciepło");
  assert.ok(gi.every((g) => g.spark === true));
  assert.equal(taskbar.gaugeItems({ cpu: 50, cpuTemp: 91, gpu: null, ram: 1 })[0].extra.color, "#fb7185", "procesor: gorąco od 90°C");
  assert.equal(taskbar.gaugeItems({ cpu: 5, cpuTemp: null, ram: 52 })[0].extra, undefined, "bez HWiNFO bez temperatury procesora");
  assert.deepEqual(taskbar.gaugeItems({ cpu: 5, ram: 52, gpu: null }).map((g) => g.label), ["CPU", "RAM"]);
  assert.equal(taskbar.gaugeItems(null), null);
  assert.equal(taskbar.gaugeItems({ cpu: 140, ram: 1 })[0].text, "100%");
  const tbEnv = { APP_HOST_DATA: fs.mkdtempSync(path.join(os.tmpdir(), "deck-pasek-")) };
  assert.equal(desktop.taskbarStats(tbEnv), true, "domyślnie włączone");
  desktop.setTaskbarStats(false, tbEnv);
  assert.equal(desktop.taskbarStats(tbEnv), false);
  desktop.setTaskbarStats(true, tbEnv);
  assert.equal(desktop.taskbarStats(tbEnv), true);
  fs.rmSync(tbEnv.APP_HOST_DATA, { recursive: true, force: true });
  assert.equal(desktop.dataDir({ APP_HOST_DATA: path.resolve("dane"), LOCALAPPDATA: "C:/U" }), path.resolve("dane"));
  assert.equal(desktop.dataDir({ APP_HOST_DATA: "wzgledna", LOCALAPPDATA: "C:/U" }, "win32"), path.join("C:/U", "Deckly"));
  assert.equal(desktop.dataDir({ HOME: "/home/a" }, "linux"), "/home/a/.local/share/deckly");
  assert.equal(desktop.dataDir({ HOME: "/home/a", XDG_DATA_HOME: "/d" }, "linux"), "/d/deckly");
  assert.equal(desktop.dataDir({ HOME: "/Users/a" }, "darwin"), "/Users/a/Library/Application Support/Deckly");
  assert.equal(desktop.hostExe({ APP_HOST_EXE: "C:\\A\\Deckly.exe" }, (p) => p === "C:\\A\\Deckly.exe", "win32"), "C:\\A\\Deckly.exe");
  assert.equal(desktop.hostExe({ APP_HOST_EXE: "C:\\A\\x.bat" }, () => false, "win32"), "");
  assert.equal(desktop.deviceKind("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)").name, "iPhone");
  assert.equal(desktop.deviceKind("Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari").kind, "phone");
  assert.equal(desktop.deviceKind("Mozilla/5.0 (Linux; Android 13; SM-X200) Safari").kind, "tablet");
  assert.equal(desktop.deviceKind("Mozilla/5.0 (Windows NT 10.0; Win64; x64)").kind, "computer");
  assert.equal(desktop.deviceKind("").kind, "other");
  assert.equal(fmt.plural(1, "a", "b", "c"), "a");
  assert.equal(fmt.plural(3, "a", "b", "c"), "b");
  assert.equal(fmt.plural(12, "a", "b", "c"), "c");
  assert.equal(fmt.plural(22, "a", "b", "c"), "b");
  assert.match(desktop.tipText({ addr: "192.168.1.20:7788", count: 2 }), /2 urządzenia/);
  assert.ok(desktop.tipText({ name: "Bardzo długa nazwa panelu w salonie", addr: "192.168.100.200:7788", count: 25 }).length <= 63);
});

test("samoczynna aktualizacja: wersja plików panelu, pliki serwera, składnia, jedna kopia", () => {
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const { buildId, isServerFile, syntaxError } = require("../lib/updater");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-upd-"));
  try {
    fs.mkdirSync(path.join(dir, "js"));
    fs.writeFileSync(path.join(dir, "js", "a.js"), "export const a = 1;\n");
    const first = buildId(dir);
    assert.match(first, /^[0-9a-f]{12}$/);
    assert.equal(buildId(dir), first, "bez zmian ten sam identyfikator");
    fs.writeFileSync(path.join(dir, "js", "a.js"), "export const a = 22;\n");
    assert.notEqual(buildId(dir), first, "zmiana pliku = nowa wersja");
    assert.ok(isServerFile("server.js"));
    assert.ok(isServerFile("actions.js"));
    assert.ok(!isServerFile("config.json"));
    assert.ok(!isServerFile("deck.log"));
    assert.ok(isServerFile("skrypt.ps1", true));
    assert.ok(isServerFile("updater.js", true));
    assert.ok(!isServerFile("notes.txt", true));
    fs.writeFileSync(path.join(dir, "ok.js"), "module.exports = 1;\n");
    fs.writeFileSync(path.join(dir, "bad.js"), "module.exports = {;\n");
    assert.equal(syntaxError(path.join(dir, "ok.js")), null);
    assert.match(syntaxError(path.join(dir, "bad.js")), /SyntaxError/);
    assert.equal(syntaxError(path.join(dir, "brak.js")), null, "usunięty plik nie blokuje");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("samoczynna aktualizacja: sam odczyt pliku (czas dostępu w Windows) nie restartuje serwera", async () => {
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const { Updater } = require("../lib/updater");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deck-upd2-"));
  const lib = path.join(root, "lib");
  fs.mkdirSync(lib);
  fs.writeFileSync(path.join(root, "server.js"), "module.exports = 1;\n");
  fs.writeFileSync(path.join(root, "actions.js"), "module.exports = 1;\n");
  fs.writeFileSync(path.join(lib, "live.js"), "module.exports = 1;\n");
  const runs = [];
  const u = new Updater({ root, onServer: (files) => runs.push(files), log: () => {}, serverDelay: 30 });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    u.serverChanged(path.join(lib, "live.js"));
    await wait(80);
    assert.deepEqual(runs, []);
    fs.writeFileSync(path.join(lib, "live.js"), "module.exports = 22;\n");
    u.serverChanged(path.join(lib, "live.js"));
    u.serverChanged(path.join(lib, "live.js"));
    await wait(80);
    assert.deepEqual(runs, [[path.join("lib", "live.js")]]);
    u.serverChanged(path.join(lib, "live.js"));
    await wait(80);
    assert.equal(runs.length, 1, "ponowne zdarzenie po tym samym zapisie nie restartuje drugi raz");
    fs.writeFileSync(path.join(lib, "nowy.js"), "module.exports = 3;\n");
    u.serverChanged(path.join(lib, "nowy.js"));
    await wait(80);
    assert.equal(runs.length, 2);
  } finally {
    u.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("program startowy: potok z tokenem, kolejka przed połączeniem, tylko znane polecenia", async () => {
  const net = require("net");
  const { Host, pageFromPath } = require("../lib/host");
  assert.equal(Host.fromEnv({}), null);
  assert.equal(Host.fromEnv({ APP_HOST_PIPE: "C:\\x", APP_HOST_TOKEN: "abcdef0123456789" }), null);
  assert.equal(Host.fromEnv({ APP_HOST_PIPE: "\\\\.\\pipe\\a", APP_HOST_TOKEN: "nie-hex" }), null);
  assert.equal(pageFromPath("?open=connect"), "connect");
  assert.equal(pageFromPath(""), "");
  assert.equal(pageFromPath("open=connect"), "");

  const name = `\\\\.\\pipe\\deck-test-${process.pid}-${Date.now()}`;
  const got = [];
  let sock;
  const server = net.createServer((s) => {
    sock = s;
    s.setEncoding("utf8");
    let buf = "";
    s.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) > -1) {
        got.push(JSON.parse(buf.slice(0, i)));
        buf = buf.slice(i + 1);
      }
    });
  });
  await new Promise((r) => server.listen(name, r));
  const host = Host.fromEnv({ APP_HOST_PIPE: name, APP_HOST_TOKEN: "abcdef0123456789", APP_HOST_MODE: "installed", APP_HOST_EXE: "C:\\x.exe" });
  assert.equal(host.mode, "installed");
  host.ready({ url: "http://localhost:7788/", titles: ["Deckly"] });
  host.connect();
  const until = async (fn) => {
    for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(fn());
  };
  await until(() => got.length >= 2);
  assert.equal(got[0].t, "hello", "najpierw hello z tokenem");
  assert.equal(got[0].token, "abcdef0123456789");
  assert.equal(got[1].t, "ready");
  host.tip("x".repeat(100));
  await until(() => got.length >= 3);
  assert.equal(got[2].text.length, 63, "podpowiedź Windows ma najwyżej 63 znaki");

  const seen = [];
  for (const t of ["click", "opened", "stop", "update", "error", "constructor"]) host.on(t, (m) => seen.push(m.t));
  sock.write('nie json\n{"t":"error"}\n{"t":"constructor"}\n{"t":"click","id":"autostart","checked":true}\n');
  await until(() => seen.length >= 1);
  assert.deepEqual(seen, ["click"], "tylko polecenia z listy, bez specjalnego zdarzenia error");

  const lost = new Promise((r) => host.once("lost", r));
  sock.destroy();
  await lost;
  server.close();
});

test("wydania: podpis RSA-SHA384, porównanie wersji, pliki nigdy w paczce", () => {
  const crypto = require("crypto");
  const rel = require("../scripts/release");
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const jwk = publicKey.export({ format: "jwk" });
  const bytes = rel.releaseJson({ id: "Deckly", name: "Deckly", version: "2.1.0", file: "deckly-2.1.0.zip", size: 10, sha256: "a".repeat(64), date: "2026-12-13T00:00:00.000Z" });
  const sig = rel.signRelease(bytes, pem);
  assert.ok(rel.verifyRelease(bytes, sig, jwk));
  const forged = Buffer.from(bytes.toString("utf8").replace("a".repeat(64), "b".repeat(64)));
  assert.equal(rel.verifyRelease(forged, sig, jwk), false);
  const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ format: "jwk" });
  assert.equal(rel.verifyRelease(bytes, sig, other), false, "obcy klucz");
  assert.equal(rel.verifyRelease(bytes, "zly", jwk), false);
  assert.equal(rel.compareVersions("2.10.0", "2.9.9"), 1);
  assert.equal(rel.compareVersions("2.0", "2.0.0"), 0);
  assert.equal(rel.compareVersions("1.9.9", "2.0.0"), -1);
  for (const f of ["config.json", "config.smarthome.json", "config.bak.json", "config-backups", "deck.log", ".env", "klucz.pem"]) assert.ok(rel.blocked(f), f);
  for (const f of ["config.default.json", "server.js", "app.json"]) assert.ok(!rel.blocked(f), f);
});

test("GpuMonitor: po awarii nvidia-smi próbuje dalej i wraca po aktualizacji sterownika", () => {
  const { EventEmitter } = require("events");
  let clock = 1_000_000;
  let mode = "ok";
  let exe = "stary.exe";
  const runs = [];
  const run = (file) => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), killed: false, file });
    child.kill = () => {
      child.killed = true;
      child.emit("exit", null);
    };
    runs.push(child);
    if (mode === "throw") throw new Error("brak pliku");
    return child;
  };
  const line = "NVIDIA GeForce RTX 4070, 37, 12, 2048, 12282, 55, 41.5, 200.00, 30, 2520, 10501, 3105\n";
  const lost = "NVIDIA GeForce RTX 4070, [Unknown Error], [Unknown Error], [Unknown Error], [Unknown Error], [Unknown Error], [N/A], [N/A], [N/A], [N/A], [N/A], [N/A]\n";
  const said = [];
  const gpu = new GpuMonitor({ log: (m) => said.push(m), find: () => exe, run, now: () => clock });
  const last = () => runs.at(-1);
  const tick = (ms = 2000) => {
    clock += ms;
    gpu.start();
  };

  tick();
  last().stdout.emit("data", Buffer.from(line));
  assert.equal(gpu.read().temp, 55);
  tick();
  assert.equal(runs.length, 1, "działający odczyt nie jest uruchamiany drugi raz");

  for (let i = 0; i < 5; i++) {
    last().emit("exit", 9);
    tick();
  }
  assert.equal(gpu.available, false);
  assert.equal(said.length, 1, "jeden wpis w dzienniku");
  const stopped = runs.length;
  for (let i = 0; i < 10; i++) tick();
  assert.equal(runs.length, stopped, "po serii błędów nie pyta co dwie sekundy");
  exe = "nowy.exe";
  tick(30_000);
  assert.equal(runs.length, stopped + 1, "po przerwie próbuje jeszcze raz");
  assert.equal(last().file, "nowy.exe", "szuka programu od nowa");
  last().emit("exit", 9);
  tick(30_000);
  assert.equal(runs.length, stopped + 1, "kolejna przerwa jest dłuższa");
  tick(31_000);
  assert.equal(runs.length, stopped + 2);
  last().stdout.emit("data", Buffer.from(line));
  assert.equal(gpu.available, true);
  assert.equal(gpu.read().util, 37, "karta wraca bez ponownego uruchomienia");

  const before = runs.length;
  last().stdout.emit("data", Buffer.from(lost));
  tick(21_000);
  assert.equal(runs[before - 1].killed, true, "proces, który zamilkł albo podaje same błędy, jest zamykany");
  assert.equal(runs.length, before + 1);
  runs[before - 1].stdout.emit("data", Buffer.from(line));
  assert.equal(gpu.read(), null, "spóźniona linia starego procesu nic nie znaczy");

  gpu.stop();
  const fails = gpu.fails;
  assert.equal(last().killed, true);
  assert.equal(gpu.fails, fails, "zamknięcie przez nas to nie błąd");

  mode = "throw";
  for (let i = 0; i < 12; i++) tick(400_000);
  assert.ok(runs.length >= before + 12, "próbuje bez końca, najwyżej co 5 minut");
});

test("kolorowy tekst bierze odcień z --text-*, żeby był czytelny w jasnym motywie", () => {
  const dir = path.join(__dirname, "..", "public", "css");
  const PALETTE = "cyan|blue|violet|pink|rose|orange|claude|codex|gold|lime|green|slate|danger|success|warning|brand-1|accent|sc|agent|row-c|page-c|ps-c|dial-c|cc";
  const bare = new RegExp(`^var\\(--(${PALETTE})\\b`);
  const DARK_SURFACE = /\.pl\b|\.pl-|\.scrub-tip|\.rest\b|\.rest-|\.tip\b|\.mx-mic\.is-off/;
  const found = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".css") && x !== "tokens.css")) {
    const css = fs.readFileSync(path.join(dir, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sel = m[1].trim();
      if (DARK_SURFACE.test(sel)) continue;
      for (const d of m[2].matchAll(/(?:^|[;\s])color:\s*([^;]+)/g)) if (bare.test(d[1].trim())) found.push(`${f}: ${sel.slice(-60)} { color: ${d[1].trim()} }`);
    }
  }
  assert.deepEqual(found, []);
  const tokens = fs.readFileSync(path.join(dir, "tokens.css"), "utf8");
  const light = tokens.slice(tokens.indexOf(':root[data-theme="light"] {'));
  const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const shades = [...light.matchAll(/--text-([a-z]+): (#[0-9a-f]{6});/g)];
  assert.ok(shades.length >= 15, "jasny motyw ma własne odcienie tekstu");
  for (const [, name, hex] of shades) assert.ok(ratio(hex, "#d7dbe6") >= 4.5, `--text-${name} ${hex} na ciemniejszej karcie`);
});

test("zainstalowany Deckly uruchamia Node zawsze z tego samego miejsca", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const { run } = JSON.parse(read("app.json"));
  assert.equal(run.stablePath, true);
  assert.equal(run.command[0], "runtime\\node.exe");
  assert.match(read("launcher/AppHost.cs"), /cmd = StableProgram\.For\(L, cmd\);/);
  assert.match(read("installer/setup.iss"), /Type: filesandordirs; Name: "\{app\}\\runtime"/, "odinstalowanie zabiera też wspólny Node");
});

const devsrv = require("../lib/devservers");
const presetsLib = require("../lib/presets");
const { parseFocus } = require("../lib/live");

test("parseNetstat: nasłuch po adresie zdalnym (każdy język Windows), bez portów systemowych", () => {
  const text = [
    "Aktywne połączenia",
    "  Protokół  Adres lokalny          Obcy adres             Stan            PID",
    "  TCP    0.0.0.0:135            0.0.0.0:0              NASŁUCHIWANIE   1234",
    "  TCP    127.0.0.1:5173         0.0.0.0:0              LISTENING       4411",
    "  TCP    0.0.0.0:3000           0.0.0.0:0              ABHÖREN         5522",
    "  TCP    192.168.1.5:50123      140.82.112.4:443       ESTABLISHED     5522",
    "  TCP    [::]:8000              [::]:0                 LISTENING       6633",
    "  TCP    0.0.0.0:445            0.0.0.0:0              LISTENING       4",
    "  UDP    0.0.0.0:5353           *:*                                    999",
  ].join("\r\n");
  assert.deepEqual(devsrv.parseNetstat(text), [
    { addr: "0.0.0.0", port: 135, pid: 1234 },
    { addr: "127.0.0.1", port: 5173, pid: 4411 },
    { addr: "0.0.0.0", port: 3000, pid: 5522 },
    { addr: "[::]", port: 8000, pid: 6633 },
  ]);
});

test("projectLabel: folder projektu, moduł pythona, pakiet globalny; bez wiersza poleceń w wyniku", () => {
  assert.equal(devsrv.projectLabel('"C:\\Program Files\\nodejs\\node.exe" D:\\code\\shop\\node_modules\\vite\\bin\\vite.js --port 5173'), "shop");
  assert.equal(devsrv.projectLabel("node D:\\work\\deckly\\server.js"), "deckly");
  assert.equal(devsrv.projectLabel("python -m http.server 8000"), "http.server");
  assert.equal(devsrv.projectLabel("python D:\\proj\\api\\src\\main.py --token tajne"), "api");
  assert.equal(devsrv.projectLabel("node C:\\Users\\x\\AppData\\Roaming\\npm\\node_modules\\serve\\build\\main.js"), "serve");
  assert.equal(devsrv.projectLabel("node server.js"), null);
});

test("buildList: programy deweloperskie i bazy danych, bez własnego portu, Docker i usługi bez zatrzymywania", () => {
  const sockets = [
    { addr: "127.0.0.1", port: 5173, pid: 10 },
    { addr: "0.0.0.0", port: 3000, pid: 11 },
    { addr: "[::]", port: 3000, pid: 11 },
    { addr: "0.0.0.0", port: 7788, pid: 12 },
    { addr: "0.0.0.0", port: 8080, pid: 13 },
    { addr: "0.0.0.0", port: 5432, pid: 14 },
    { addr: "0.0.0.0", port: 80, pid: 15 },
  ];
  const procs = new Map([
    [10, { name: "node", label: "shop", started: 5 }],
    [11, { name: "python" }],
    [12, { name: "node" }],
    [13, { name: "com.docker.backend" }],
    [14, { name: "postgres" }],
    [15, { name: "node" }],
  ]);
  const list = devsrv.buildList(sockets, procs, { ownPort: 7788 });
  assert.deepEqual(list.map((s) => [s.port, s.label, s.lan, s.canStop]), [
    [3000, "python", true, true],
    [5173, "shop", false, true],
    [8080, "Docker", true, false],
    [5432, "PostgreSQL", true, false],
  ]);
  assert.equal(list.at(-1).kind, "service");
  assert.equal(JSON.stringify(list).includes("cmd"), false);
});

test("DevServers.stop zatrzymuje tylko serwer z listy i nie rusza Dockera", async () => {
  const calls = [];
  let alive = true;
  const net = () => `  TCP    0.0.0.0:3000   0.0.0.0:0   LISTENING   4321\n  TCP    0.0.0.0:8080   0.0.0.0:0   LISTENING   777\n`.replace(alive ? "" : /.*3000.*\n/, "");
  const aux = {
    run: async (script) => {
      calls.push(script);
      if (script.startsWith("taskkill")) {
        alive = false;
        return "ok";
      }
      if (script.includes("Win32_Process")) return "";
      return `${net()}@@PROC@@\n4321\tnode\n777\tcom.docker.backend\n`;
    },
  };
  const ds = new devsrv.DevServers({ ports: require("../lib/platform/windows").portsOn(aux), ownPort: 7788, ownPid: 1 });
  await assert.rejects(() => ds.stop(999, 3000), /już nie działa/);
  await assert.rejects(() => ds.stop(777, 8080), /Docker i WSL/);
  assert.equal(calls.some((c) => c.startsWith("taskkill")), false);
  const s = await ds.stop(4321, 3000);
  assert.equal(s.port, 3000);
  assert.ok(calls.some((c) => c === "taskkill.exe /PID 4321 /T /F 2>&1 | Out-Null; 'ok'"));
});

test("presety: needsFor i plan powrotu (głośność, mikrofon, program, muzyka, minutnik)", () => {
  const steps = [
    { action: { type: "volume", key: "set", level: 30 } },
    { action: { type: "audio", op: "mic", mode: "mute" } },
    { action: { type: "open", target: "C:\\Apps\\Spotify.exe" } },
    { action: { type: "media", key: "playpause" } },
    { action: { type: "timer", minutes: 25 } },
  ];
  assert.deepEqual(presetsLib.needsFor(steps), { volume: true, mic: true, output: false, apps: false, windows: true, media: true });
  const before = { volume: { level: 70, muted: false }, mic: 0, windows: new Set(["code"]), playing: false };
  const after = { volume: { level: 30, muted: false }, mic: 1, windows: new Set(["code", "spotify"]), playing: true };
  const plan = presetsLib.planRestore(steps, before, after, { timers: [{ id: "t1", minutes: 25, label: "" }] });
  assert.deepEqual(plan.actions, [
    { action: { type: "open", target: "C:\\Apps\\Spotify.exe", close: true } },
    { action: { type: "media", key: "pause" } },
    { action: { type: "volume", key: "set", level: 70 } },
    { action: { type: "audio", op: "mic", mode: "unmute" } },
    { timer: "t1" },
  ]);
  assert.equal(plan.summary[0], "Zamknę: Spotify");
  const keep = presetsLib.planRestore(steps.slice(2, 3), { windows: new Set(["spotify"]) }, { windows: new Set(["spotify"]) });
  assert.deepEqual(keep.actions, []);
  const muted = presetsLib.planRestore(steps.slice(0, 1), { volume: { level: 40, muted: true } }, { volume: { level: 30, muted: false } });
  assert.deepEqual(muted.actions.map((a) => a.action), [{ type: "volume", key: "set", level: 40 }, { type: "volume", key: "mute" }]);
});

test("PresetMemory: aktywny tylko z planem, powrót wykonuje plan i zapomina preset", async () => {
  let vol = { level: 70, muted: false };
  const changes = [];
  const mem = new presetsLib.PresetMemory({ readState: async () => ({ volume: { ...vol } }), onChange: (l) => changes.push(l.length) });
  const action = { type: "macro", steps: [{ delay: 0, action: { type: "volume", key: "set", level: 20 } }] };
  assert.equal(await mem.before("b1", { ...action, restore: false }), null);
  const snap = await mem.before("b1", action);
  vol = { level: 20, muted: false };
  await mem.after(snap, { label: "Skupienie" });
  assert.equal(mem.has("b1"), true);
  assert.equal(await mem.before("b1", action), null);
  const done = [];
  const res = await mem.restore("b1", { execute: async (a) => done.push(a), cancelTimer: () => {} });
  assert.deepEqual(done, [{ type: "volume", key: "set", level: 70 }]);
  assert.equal(res.failed.length, 0);
  assert.equal(mem.has("b1"), false);
  assert.deepEqual(changes, [1, 0]);
  const snap2 = await mem.before("b2", action);
  await mem.after(snap2, { label: "x" });
  assert.equal(mem.has("b2"), false);
});

test("parseFocus: nazwa procesu, opis i ścieżka tylko z poprawnych danych", () => {
  assert.deepEqual(parseFocus("code|Visual Studio Code|C:\\Program Files\\Microsoft VS Code\\Code.exe"), { app: "code", name: "Visual Studio Code", file: "C:\\Program Files\\Microsoft VS Code\\Code.exe" });
  assert.deepEqual(parseFocus("spotify||"), { app: "spotify", name: "spotify", file: "" });
  assert.deepEqual(parseFocus("x|y|\\\\serwer\\udział\\a.exe"), { app: "x", name: "y", file: "" });
  assert.equal(parseFocus("../etc|a|b"), null);
  assert.equal(parseFocus(""), null);
});

test("validateConfig: programy strony, preset bez powrotu, widżet Serwery; gość ich nie dostaje", () => {
  const cfg = {
    pages: [
      {
        id: "p",
        name: "Kod",
        apps: ["Code", "code", "chrome.exe", "../zle", "x".repeat(80)],
        buttons: [
          { id: "m", label: "Skupienie", action: { type: "macro", restore: false, steps: [{ delay: 0, action: { type: "media", key: "pause" } }] } },
          { id: "w", label: "Serwery", action: { type: "widget", widget: "devservers" } },
        ],
      },
    ],
  };
  const out = validateConfig(cfg, {});
  assert.deepEqual(out.pages[0].apps, ["code", "chrome"]);
  assert.equal(out.pages[0].buttons[0].action.restore, false);
  assert.equal(out.pages[0].buttons[1].action.widget, "devservers");
  const on = validateConfig({ pages: [{ id: "p", name: "A", buttons: [{ id: "m", action: { type: "macro", restore: true, steps: [{ delay: 0, action: { type: "media", key: "pause" } }] } }] }] }, {});
  assert.equal("restore" in on.pages[0].buttons[0].action, false);
  const g = store.guestConfig({ version: 2, settings: {}, pages: out.pages });
  assert.equal("apps" in g.pages[0], false);
  assert.deepEqual(g.pages[0].buttons.map((b) => b.id), ["m"]);
});

test("cputemp: temperatura procesora z rejestru HWiNFO (Gadget), wybór odczytu, jednostki", async () => {
  const { parseVsb, pickCpuTemp, CpuTemp } = require("../lib/cputemp");
  const out = [
    "CPU [#0]: AMD Ryzen 7 5800X: Enhanced\tCPU Core Clock\t4,243.8 MHz\t4243.8",
    "CPU [#0]: AMD Ryzen 7 5800X: Enhanced\tCPU CCD1 (Tdie)\t44.0 °C\t44.0",
    "CPU [#0]: AMD Ryzen 7 5800X: Enhanced\tCPU (Tctl/Tdie)\t47.6 °C\t47.6",
    "GPU [#0]: NVIDIA GeForce RTX 3080\tGPU Temperature\t56.0 °C\t56.0",
  ].join("\r\n");
  const rows = parseVsb(out);
  assert.equal(rows.length, 4);
  assert.equal(pickCpuTemp(rows), 47.6, "Ryzen: Tctl/Tdie ma pierwszeństwo przed CCD i kartą");
  assert.equal(pickCpuTemp(parseVsb("CPU [#0]: Intel Core i7: DTS\tCore Max\t71 °C\t71\nCPU [#0]: Intel Core i7: DTS\tCPU Package\t68 °C\t68")), 68, "Intel: CPU Package");
  assert.equal(pickCpuTemp(parseVsb("CPU [#0]: X\tMoja nazwa\t51,5 °C\t51.5")), 51.5, "zmieniona nazwa: temperatura z czujnika procesora");
  assert.equal(pickCpuTemp(parseVsb("CPU [#0]: X\tCPU Package\t122.0 °F\t122.0")), 50, "Fahrenheit na Celsjusza");
  assert.equal(pickCpuTemp(parseVsb("CPU [#0]: X\tCPU Package\t1,234 MHz\t1234")), null, "zegar to nie temperatura");
  assert.equal(pickCpuTemp(parseVsb("GPU [#0]: Y\tGPU Temperature\t56 °C\t56")), null, "sama karta nie udaje procesora");
  assert.equal(pickCpuTemp(parseVsb("")), null);

  let now = 1000;
  let calls = 0;
  let reply = "off";
  const ct = new CpuTemp({ run: async () => (calls++, reply), now: () => now });
  const settle = () => new Promise((r) => setImmediate(r));
  ct.poll();
  await settle();
  assert.equal(ct.state, "off");
  assert.equal(ct.read(), null);
  now += 2000;
  ct.poll();
  await settle();
  assert.equal(calls, 1, "bez HWiNFO kolejna próba dopiero po 10 s");
  now += 10000;
  reply = out;
  ct.poll();
  await settle();
  assert.equal(ct.state, "ok");
  assert.equal(ct.read(), 47.6);
  ct.poll();
  await settle();
  assert.equal(calls, 2, "szybki monitor (co 1 s) nie czyta rejestru częściej niż co 2 s");
  now += 2000;
  ct.poll();
  await settle();
  assert.equal(calls, 3, "z HWiNFO czytamy co takt statystyk");
  const good = reply;
  let broken = true;
  ct.run = async () => {
    calls++;
    if (broken) throw new Error("timeout");
    return good;
  };
  now += 2000;
  ct.poll();
  await settle();
  assert.equal(ct.read(), 47.6, "ostatnia dobra wartość zostaje po jednym błędzie");
  now += 2000;
  broken = false;
  ct.poll();
  await settle();
  assert.equal(calls, 5, "ponowna próba po 2 s, nie po 30 s");
  assert.equal(ct.read(), 47.6);
  broken = true;
  for (let i = 0; i < 6; i++) {
    now += 2000;
    ct.poll();
    await settle();
  }
  assert.equal(ct.read(), null, "po kilku błędach z rzędu nie pokazujemy starej wartości");
  const before = calls;
  now += 2000;
  ct.poll();
  await settle();
  assert.equal(calls, before, "po serii błędów kolejna próba dopiero po 30 s");
  broken = false;
  now += 30000;
  ct.poll();
  await settle();
  assert.equal(ct.read(), 47.6);
  now += 16000;
  assert.equal(ct.read(), null, "odczyt sprzed ponad 15 s nie jest pokazywany");
});

test("fans: stan od pomocnika, polecenia z panelu, skrypt startu przez UAC", () => {
  const { sanitizeState, fanCommand, launchScript } = require("../lib/fans");
  const st = sanitizeState({
    driver: true,
    board: "MSI B450 TOMAHAWK (MS-7C02)\u0007",
    profile: "hack",
    cpu: 61.96,
    gpu: 999,
    extra: "x",
    fans: [
      { id: "/lpc/nct6797d/0/control/1", name: "Fan #2", rpm: 1097.6, pct: 72.2, min: 30, mode: "set", pump: false },
      { id: "../../x y", name: "zła", rpm: 1 },
      { id: "/lpc/nct6797d/0/control/0", name: "Fan #1", rpm: 0, pct: 100, min: 60, mode: "?", pump: true, manual: 70 },
    ],
  });
  assert.equal(st.profile, "auto", "nieznany profil = BIOS");
  assert.equal(st.board, "MSI B450 TOMAHAWK (MS-7C02)", "bez znaków sterujących");
  assert.equal(st.cpu, 62);
  assert.equal(st.gpu, null, "temperatura spoza zakresu odpada");
  assert.equal(st.extra, undefined, "tylko znane pola");
  assert.equal(st.confirm, null, "starszy pomocnik bez potwierdzania = null");
  assert.equal(st.gpuOwn, false);
  assert.equal(sanitizeState({ confirm: "tak" }).confirm, null, "tylko prawda albo fałsz");
  assert.equal(sanitizeState({ confirm: false, gpuOwn: true }).confirm, false);
  assert.deepEqual(st.fans.map((f) => f.id), ["/lpc/nct6797d/0/control/1", "/lpc/nct6797d/0/control/0"]);
  assert.equal(st.fans[1].mode, "bios");
  assert.equal(st.fans[1].pump, true);
  assert.equal(st.fans[1].manual, 70);

  assert.deepEqual(fanCommand({ op: "profile", profile: "quiet" }, st), { t: "profile", p: "quiet" });
  assert.throws(() => fanCommand({ op: "profile", profile: "manual" }, st), /profil/, "ręczny tylko przez obroty wentylatora");
  assert.throws(() => fanCommand({ op: "set", id: "/lpc/inny", pct: 50 }, st), /wentylatora/, "identyfikator tylko z listy pomocnika");
  assert.deepEqual(fanCommand({ op: "set", id: "/lpc/nct6797d/0/control/0", pct: 10 }, st), { t: "set", id: "/lpc/nct6797d/0/control/0", pct: 60 }, "nie mniej niż minimum");
  assert.equal(fanCommand({ op: "set", id: "/lpc/nct6797d/0/control/1", pct: 250 }, st).pct, 100);
  assert.throws(() => fanCommand({ op: "run", cmd: "x" }, st), /Nieznane/);

  const ps = launchScript("C:\\Gry's\\deck-admin.exe", "deckly-admin-ab12", "00ff");
  assert.ok(ps.includes("FilePath = 'C:\\Gry''s\\deck-admin.exe'"), "ścieżka przez psq()");
  assert.ok(ps.includes("Verb = 'RunAs'"));
  assert.ok(ps.includes("BeginInvoke()"), "okno UAC nie blokuje workera");
  assert.ok(!ps.includes("EncodedCommand"));
});

test("fans: pomocnik przez nazwany potok (token, polecenia, wyłączenie, brak zgody)", { skip: process.platform !== "win32" }, async () => {
  const net = require("net");
  const { FanControl } = require("../lib/fans");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 3000) => {
    const t = Date.now();
    while (!fn()) {
      if (Date.now() - t > ms) throw new Error("timeout");
      await wait(20);
    }
  };
  const pipePath = (name) => "\\\\.\\pipe\\" + name;
  const got = [];
  let helper = null;
  const launch = async (exe, pipe, token) => {
    assert.match(pipe, /^deckly-admin-[0-9a-f]{16}$/);
    assert.match(token, /^[0-9a-f]{64}$/);
    const bad = net.connect(pipePath(pipe));
    bad.on("error", () => {});
    bad.write(JSON.stringify({ t: "hello", token: "0".repeat(64) }) + "\n");
    await new Promise((r) => bad.on("close", r));
    helper = net.connect(pipePath(pipe));
    helper.setEncoding("utf8");
    let buf = "";
    helper.on("data", (c) => {
      buf += c;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        got.push(JSON.parse(buf.slice(0, i)));
        buf = buf.slice(i + 1);
      }
    });
    helper.write(JSON.stringify({ t: "hello", token, pid: 1, v: 1 }) + "\n");
  };
  const logs = [];
  const fc = new FanControl({ launch, exe: __filename, log: (m) => logs.push(m), gpuTemp: () => 64.4, pingMs: 50 });
  await fc.start();
  await until(() => fc.status === "on");
  assert.ok(logs.some((m) => /bez właściwego tokenu/.test(m)), "obce połączenie odrzucone");
  await until(() => got.some((m) => m.t === "ping"));
  assert.equal(got.find((m) => m.t === "ping").gpu, 64, "temperatura karty idzie do pomocnika");
  assert.throws(() => fc.command({ op: "profile", profile: "quiet" }), /wyłączony/, "bez stanu od pomocnika nic nie wysyłamy");
  helper.write(JSON.stringify({ t: "state", driver: true, profile: "auto", cpu: 55, fans: [{ id: "/lpc/x/0/control/1", name: "Fan #2", rpm: 900, pct: 50, min: 30, mode: "bios" }] }) + "\n");
  await until(() => fc.public().fans.length === 1);
  assert.equal(fc.cpuTemp(), 55, "zapas temperatury procesora bez HWiNFO");
  const after = fc.command({ op: "set", id: "/lpc/x/0/control/1", pct: 12 });
  assert.equal(after.profile, "manual");
  assert.equal(after.fans[0].manual, 30);
  await until(() => got.some((m) => m.t === "set"));
  assert.deepEqual(got.find((m) => m.t === "set"), { t: "set", id: "/lpc/x/0/control/1", pct: 30 });
  assert.throws(() => fc.setConfirm("tak"), /Nieprawidłowe/);
  assert.throws(() => fc.setConfirm(true), (e) => e.status === 409 && /starszy/.test(e.message));
  helper.write(JSON.stringify({ t: "state", driver: true, profile: "manual", cpu: 55, gpu: 61, gpuOwn: true, confirm: true, fans: [{ id: "/lpc/x/0/control/1", name: "Fan #2", rpm: 900, pct: 50, min: 30, mode: "set", manual: 30 }] }) + "\n");
  await until(() => fc.public().confirm === true);
  assert.equal(fc.public().gpuOwn, true);
  const off = fc.setConfirm(false);
  assert.equal(off.asked, true, "wyłączenie czeka na kliknięcie w oknie na komputerze");
  assert.equal(off.confirm, true, "stan zostaje, dopóki pomocnik nie przyśle nowego");
  await until(() => got.some((m) => m.t === "policy"));
  assert.deepEqual(got.find((m) => m.t === "policy"), { t: "policy", confirm: false });
  fc.stop();
  await until(() => got.some((m) => m.t === "quit"));
  assert.equal(fc.status, "off");
  assert.equal(fc.cpuTemp(), null);
  helper.destroy();

  const slow = new FanControl({ launch: async () => {}, exe: __filename, startMs: 60 });
  await slow.start();
  assert.equal(slow.status, "starting");
  await until(() => slow.status === "off");
  assert.match(slow.public().error, /Nie potwierdzono/);
  await assert.rejects(new FanControl({ launch: async () => {}, exe: "Z:\\brak\\deck-admin.exe" }).start(), (e) => e.status === 409);
});

test("validateTaskbar: domyślne, kolejność parametrów, najwyżej 4, błędy po polsku", () => {
  const { validateTaskbar, TASKBAR_DEFAULTS } = require("../lib/validate");
  assert.deepEqual(validateTaskbar({}, null), TASKBAR_DEFAULTS);
  const t = validateTaskbar({ rows: ["net", "cpu", "net", "bogus", "ram", "gpu", "vram"], chart: "bars", motion: "fade", color: "violet", temp: false }, null);
  assert.deepEqual(t.rows, ["net", "cpu", "ram", "gpu"], "bez powtórek i nieznanych, w kolejności wybrania, do 4");
  assert.equal(t.chart, "bars");
  assert.equal(t.motion, "fade");
  assert.equal(t.color, "violet");
  assert.equal(t.temp, false);
  assert.equal(validateTaskbar({ on: false }, t).rows.length, 4, "zmiana jednego pola zostawia resztę");
  assert.throws(() => validateTaskbar({ rows: [] }, null), /co najmniej jeden/);
  assert.throws(() => validateTaskbar({ chart: "pie" }, null), /wykres/i);
  assert.throws(() => validateTaskbar(null, null), /paska zadań/);
  assert.equal(validateTaskbar({ color: "#FF8800" }, null).color, "#ff8800");
  assert.equal(validateTaskbar({ temp: false }, { ...TASKBAR_DEFAULTS, color: "#ff8800" }).color, "#ff8800", "zostaje przy zmianie innego pola");
  for (const bad of ["red", "#ff88", "#ff8800;x", "url(x)"]) assert.throws(() => validateTaskbar({ color: bad }, null), /kolory/i, bad);
});

test("dyski w okienku: kolejność z ustawień, potem reszta od najciaśniejszego, odłączony pomijany", () => {
  const { validateTaskbar } = require("../lib/validate");
  const { diskList, orderDisks, gaugeMore, gaugeDetail } = require("../lib/flyout");
  assert.deepEqual(validateTaskbar({}, null).disks, []);
  assert.deepEqual(validateTaskbar({ disks: ["c", "D:", "c", "f:\\", " e "] }, null).disks, ["C", "D", "F"], "litery, bez powtórek, najwyżej 3");
  for (const bad of [["CC"], ["../x"], ["C:\\Windows"], [""], ["1"]]) assert.throws(() => validateTaskbar({ disks: bad }, null), /dysk/i, String(bad));
  assert.throws(() => validateTaskbar({ disks: "C" }, null), /dysków/);
  assert.deepEqual(validateTaskbar({ temp: false }, { disks: ["D", "C"] }).disks, ["D", "C"], "zostaje przy zmianie innego pola");
  assert.deepEqual(validateTaskbar({}, { disks: ["zz", "C"] }).disks, ["C"], "zły wpis w configu znika");
  assert.deepEqual(validateTaskbar({}, { disk: "F" }).disks, ["F"]);
  assert.deepEqual(validateTaskbar({}, { disk: "auto" }).disks, []);
  assert.deepEqual(validateTaskbar({ disk: "d" }, null).disks, ["D"]);
  assert.equal("disk" in validateTaskbar({}, { disk: "F" }), false);

  const GB = 1024 ** 3;
  const vols = [
    { id: "C:", type: 3, size: 500 * GB, free: 200 * GB },
    { id: "F:", type: 3, size: 1700 * GB, free: 26 * GB },
    { id: "D:", type: 3, size: 1000 * GB, free: 600 * GB, label: "Dane" },
    { id: "E:", type: 2, size: 32 * GB, free: 1 * GB },
  ];
  const list = diskList(vols);
  assert.deepEqual(list.map((v) => v.id), ["F:", "C:", "D:"]);
  const ids = (want) => orderDisks(list, want).map((v) => v.id);
  assert.deepEqual(ids([]), ["F:", "C:", "D:"]);
  assert.deepEqual(ids(["C", "D"]), ["C:", "D:", "F:"]);
  assert.deepEqual(ids(["D"]), ["D:", "F:", "C:"]);
  assert.deepEqual(ids(["Z", "C"]), ["C:", "F:", "D:"], "odłączony pomijany");
  assert.deepEqual(ids(["E"]), ["F:", "C:", "D:"], "pendrive nie jest dyskiem do kafelka");
  assert.deepEqual(ids("D"), ["D:", "F:", "C:"], "jedna litera też");
  assert.deepEqual(orderDisks([], ["C"]), []);

  const chosen = gaugeMore({ volumes: vols, disks: ["C", "D"] }).disk;
  assert.deepEqual(chosen.more.map((r) => r.k), ["Dysk C:", "Dysk D:", "Dysk F:"]);
  assert.equal(chosen.hint, "Na dysku C: wolne 200 GB z 500 GB");
  assert.ok(chosen.hint.length <= 55);
  const auto = gaugeMore({ volumes: vols }).disk;
  assert.deepEqual(auto.more.map((r) => r.k), ["Dysk F:", "Dysk C:", "Dysk D:"]);
  assert.match(auto.hint, /^Najmniej miejsca ma dysk F:/);
  assert.match(gaugeMore({ volumes: vols, disks: ["Z"] }).disk.hint, /^Najmniej miejsca ma dysk F:/, "odłączony: podpowiedź jak bez wyboru");
  assert.equal(gaugeMore({ volumes: vols, disks: ["F"] }).disk.hint, "Na dysku F: wolne 26,0 GB z 1,7 TB", "wybrany najciaśniejszy: zwykła podpowiedź o nim");
  assert.ok(gaugeMore({ volumes: vols, disks: ["D"] }).warn.some((w) => w.includes("F:")), "ostrzeżenie o ciasnym dysku zostaje przy innym wybranym");
  const tile = gaugeDetail({ stats: { cpu: 10, ram: 30 }, volumes: vols, disks: ["D", "C"] }).tiles.find((t) => t.label === "DYSKI");
  assert.equal(tile.sub, "wolne na D: z 1,0 TB");
  assert.equal(tile.value, "600 GB");
});

test("gaugeItems: wybrane wiersze, sieć z dwiema liniami, kolory, rateText, wygląd", () => {
  const { gaugeItems, gaugeLook } = require("../lib/taskbar");
  const { rateText } = require("../lib/fmt");
  const stats = { cpu: 42, cpuTemp: 81.4, ram: 61, ramUsed: 19.6, gpu: { util: 12, temp: 60, memUsed: 4, memTotal: 8 } };
  const def = gaugeItems(stats);
  assert.deepEqual(def.map((i) => i.label), ["CPU", "GPU"]);
  assert.equal(def[0].extra.text, "81°");
  assert.ok(def[0].extra.color, "procesor powyżej 80°C ma kolor ostrzeżenia");
  assert.equal(def[1].extra.color, undefined, "chłodna karta bez koloru");
  const all = gaugeItems(stats, { rows: ["net", "vram", "ram"], color: "green", temp: false }, { rx: 1.5 * 1024 * 1024, tx: 300 * 1024 });
  assert.deepEqual(all.map((i) => i.label), ["SIEĆ", "VRAM", "RAM"]);
  const net = all[0];
  assert.equal(net.auto, true);
  assert.equal(net.text, "↓1,5M");
  assert.equal(net.extra.text, "↑300K");
  assert.equal(net.value2, 300 * 1024);
  assert.equal(all[2].color, "#4ade80", "jeden kolor dla wszystkich");
  assert.equal(gaugeItems(stats, { color: "#FF8800" })[0].color, "#ff8800", "własny kolor");
  assert.equal(gaugeItems(stats, { color: "constructor" })[0].color, "#22d3ee", "nieznana nazwa = kolor parametru");
  assert.equal(all[1].extra.text, "4,0G");
  assert.deepEqual(gaugeItems({ cpu: 5, ram: 30 }, { rows: ["cpu", "gpu", "net"] }).map((i) => i.label), ["CPU", "RAM"]);
  assert.equal(gaugeItems({ cpu: NaN }), null);
  assert.equal(rateText(0), "0K");
  assert.equal(rateText(1023 * 1024 * 1024 + 1), "1,0G");
  assert.equal(rateText(150 * 1024 * 1024), "150M");
  assert.deepEqual(gaugeLook({ chart: "line", motion: "off", rows: ["cpu"] }), { chart: "line", motion: "off" });
});

test("hostMenu: tryb administratora (stany) i podmenu Szybkie akcje tylko z poprawnymi id", () => {
  const { hostMenu } = require("../lib/desktop");
  const admin = (o) => hostMenu(o).find((i) => i && i.id === "admin");
  assert.equal(admin({ admin: "on" }).checked, true);
  assert.equal(admin({ admin: "off" }).checked, false);
  assert.match(admin({ admin: "starting", adminMode: "uac" }).hint, /czeka na zgodę/);
  assert.equal(admin({ admin: "starting", adminMode: "task" }).enabled, false);
  const menu = hostMenu({ quick: [{ id: "quick:0", text: "Wyczyść DNS" }, { id: "rm -rf", text: "zło" }, { id: "quick:1", text: "" }] });
  const quick = menu.find((i) => i && i.id === "quick");
  assert.deepEqual(quick.items, [{ id: "quick:0", text: "Wyczyść DNS", icon: "play" }]);
  const cs = launcherSource();
  const known = new Set([...cs.matchAll(/\{ "([a-z]+)", '\\u[0-9A-F]{4}' \}/g)].map((m) => m[1]));
  const used = [...menu, ...hostMenu({ admin: "starting" })].flatMap((i) => (i && typeof i === "object" ? [i, ...(i.items || [])] : [])).map((i) => i.icon).filter(Boolean);
  assert.ok(known.size > 10 && used.every((n) => known.has(n)), `nieznane ikony: ${used.filter((n) => !known.has(n))}`);
  assert.equal(hostMenu({}).some((i) => i && i.id === "quick"), false, "bez przycisków bez podmenu");
});

test("okienko nad paskiem: obraz okna nie jest klonowany (klon odcina rysowanie od okna)", () => {
  const cs = launcherSource();
  assert.ok(cs.includes("flyOld = flySurf.Copy()"));
  assert.doesNotMatch(cs, /Bmp\s*\.\s*Clone\s*\(/);
});

test("pasek zadań: przyciski w podglądzie okna i lista skoków (ikony znane programowi startowemu)", () => {
  const { thumbItems, jumpList } = require("../lib/desktop");
  const off = thumbItems(null);
  assert.deepEqual(off.map((t) => t.id), ["media:prev", "media:playpause", "media:next"]);
  assert.ok(off.every((t) => t.enabled === false));
  const playing = thumbItems({ active: true, status: "Playing" });
  assert.ok(playing.every((t) => t.enabled));
  assert.equal(playing[1].icon, "pause");
  assert.equal(playing[1].tip, "Pauza");
  assert.equal(thumbItems({ active: true, status: "Paused" })[1].icon, "play");
  assert.equal(thumbItems({ active: true, available: false, status: "Playing" })[1].enabled, false);

  const plain = jumpList();
  assert.deepEqual(plain.tasks.map((t) => t.id), ["open", "connect", "monitor"]);
  assert.equal(plain.group, null);
  const admin = jumpList({
    admin: "on",
    quick: [{ id: "quick:0", text: "Wyczyść DNS" }, { id: "rm -rf", text: "zło" }, { id: "quick:1", text: "" }, ...Array.from({ length: 12 }, (_, i) => ({ id: `quick:${i + 2}`, text: `A${i}` }))],
  });
  assert.ok(admin.tasks.some((t) => t.id === "fans" && t.window === "?open=fans"));
  assert.equal(admin.group.title, "Szybkie akcje");
  assert.equal(admin.group.items.length, 8, "najwyżej 8 szybkich akcji");
  assert.equal(admin.group.items[0].id, "quick:0");
  assert.ok(admin.group.items.every((i) => /^quick:\d+$/.test(i.id)));
  assert.ok(admin.tasks.every((t) => t.window === "" || /^\?open=[a-z]+$/.test(t.window)));

  const cs = launcherSource();
  const known = new Set([...cs.matchAll(/\{ "([a-z]+)", '\\u[0-9A-F]{4}' \}/g)].map((m) => m[1]));
  const icons = [...playing, ...thumbItems({ active: true, status: "Paused" }), ...admin.tasks, ...admin.group.items].map((i) => i.icon);
  assert.ok(icons.every((n) => known.has(n)), `nieznane ikony: ${icons.filter((n) => !known.has(n))}`);
});

test("automatyzacje: start komputera, program, bezczynność, temperatura (z przerwami)", async () => {
  const { Automations, parseSense } = require("../lib/automations");
  assert.deepEqual(parseSense("125000#code|Visual Studio Code|C:\\x\\Code.exe"), { app: "code", idle: 125000 });
  assert.deepEqual(parseSense("śmieci"), { app: "", idle: null });
  assert.deepEqual(parseSense("-1#"), { app: "", idle: null });
  let now = 1_000_000_000;
  let uptime = 20;
  let sensed = "0#explorer|Eksplorator|C:\\Windows\\explorer.exe";
  let temps = { cpu: 60, gpu: 50 };
  const schedules = [
    { id: "b", enabled: true, when: { mode: "boot", delay: 1 }, buttons: ["x"] },
    { id: "a", enabled: true, when: { mode: "app", app: "code" }, buttons: ["x"] },
    { id: "i", enabled: true, when: { mode: "idle", minutes: 15 }, buttons: ["x"] },
    { id: "t", enabled: true, when: { mode: "temp", sensor: "cpu", above: 85 }, buttons: [], notify: "Gorąco {temp}" },
    { id: "off", enabled: false, when: { mode: "temp", sensor: "cpu", above: 40 }, buttons: ["x"] },
    { id: "d", enabled: true, when: { mode: "daily", time: "08:00" }, buttons: ["x"] },
  ];
  const fired = [];
  const auto = new Automations({
    getConfig: () => ({ schedules }),
    fire: (s, detail) => fired.push([s.id, detail]),
    sense: async () => sensed,
    temps: () => temps,
    now: () => now,
    uptime: () => uptime,
  });
  const ids = () => fired.map((f) => f[0]);
  const step = async (ms = 3000) => {
    now += ms;
    uptime += ms / 1000;
    await auto.tick();
    await new Promise((r) => setImmediate(r));
  };
  assert.equal(auto.list().length, 4, "wyłączone i godzinowe nie są automatyzacjami zdarzeń");
  assert.ok(auto.needs("temp") && !auto.needs("daily"));
  await step();
  assert.deepEqual(ids(), [], "za wcześnie po starcie (opóźnienie 1 min), pierwszy program to nie przełączenie");
  await step(40_000);
  assert.deepEqual(ids(), ["b"], "po minucie od startu Windows");
  await step(60_000);
  assert.deepEqual(ids(), ["b"], "start komputera tylko raz");
  sensed = "0#code|VS Code|C:\\c\\Code.exe";
  await step();
  assert.deepEqual(ids(), ["b", "a"]);
  assert.deepEqual(fired[1][1], { app: "code" });
  sensed = "0#explorer|E|C:\\Windows\\explorer.exe";
  await step();
  sensed = "0#code|VS Code|C:\\c\\Code.exe";
  await step();
  assert.equal(ids().filter((x) => x === "a").length, 1, "ten sam program w ciągu 15 min nie odpala drugi raz");
  sensed = `${16 * 60000}#code|VS Code|C:\\c\\Code.exe`;
  await step();
  await step();
  assert.equal(ids().filter((x) => x === "i").length, 1, "bezczynność raz, aż wrócisz");
  sensed = "500#code|VS Code|C:\\c\\Code.exe";
  await step();
  sensed = `${16 * 60000}#code|VS Code|C:\\c\\Code.exe`;
  await step();
  assert.equal(ids().filter((x) => x === "i").length, 2, "po powrocie i kolejnej bezczynności znowu");
  temps = { cpu: 86.4, gpu: 50 };
  await step();
  await step();
  assert.equal(ids().filter((x) => x === "t").length, 1, "temperatura raz, dopóki nie spadnie");
  assert.deepEqual(fired.find((f) => f[0] === "t")[1], { temp: 86 });
  temps = { cpu: 70 };
  await step();
  temps = { cpu: 90 };
  await step();
  assert.equal(ids().filter((x) => x === "t").length, 1, "spadek i ponowny wzrost w ciągu 10 min: przerwa");
  temps = { cpu: 70 };
  await step(11 * 60000);
  temps = { cpu: 90 };
  await step();
  assert.equal(ids().filter((x) => x === "t").length, 2, "po przerwie znowu");
  const late = new Automations({ getConfig: () => ({ schedules: [schedules[0]] }), fire: (s) => fired.push([`late-${s.id}`]), sense: async () => "", temps: () => ({}), now: () => now, uptime: () => 3 * 3600 });
  await late.tick();
  assert.equal(ids().includes("late-b"), false);
});

test("automatyzacje: szybkie uruchamianie Windows liczy się jako start komputera", async () => {
  const { Automations } = require("../lib/automations");
  const now = 1_000_000_000;
  const twoDays = 2 * 86400;
  const boot = (extra = {}) => ({ id: "b", enabled: true, when: { mode: "boot", delay: 0 }, buttons: ["x"], ...extra });
  const run = async (schedule, bootTime, ticks = 1) => {
    const fired = [];
    const auto = new Automations({ getConfig: () => ({ schedules: [schedule] }), fire: (s) => fired.push(s.id), sense: async () => "", temps: () => ({}), now: () => now, uptime: () => twoDays, bootTime });
    for (let i = 0; i < ticks; i++) await auto.tick();
    await new Promise((r) => setImmediate(r));
    return fired.length;
  };
  const minuteAgo = async () => now - 60_000;
  assert.equal(await run(boot(), minuteAgo, 3), 1, "start minutę temu, licznik systemu pokazuje dwa dni");
  assert.equal(await run(boot({ lastRun: now - 30_000 }), minuteAgo), 0, "po restarcie Deckly nie drugi raz");
  assert.equal(await run(boot({ lastRun: now - 86400_000 }), minuteAgo), 1, "wczorajsze uruchomienie nie blokuje dzisiejszego");
  assert.equal(await run(boot(), async () => now - 3600_000), 0, "start godzinę temu");
  assert.equal(await run(boot(), async () => now + 3600_000), 0, "czas z przyszłości pomijamy");
  assert.equal(await run(boot(), async () => 0), 0, "system bez tej informacji: jak dotąd");
  let asked = 0;
  const flaky = async () => {
    if (++asked < 3) throw new Error("zajęty");
    return minuteAgo();
  };
  assert.equal(await run(boot(), flaky, 6), 1, "chwilowy błąd odczytu ponawiamy");
  assert.equal(asked, 3);
  asked = -100;
  await run(boot(), flaky, 20);
  assert.equal(asked, -95, "najwyżej pięć prób");
});

test("scheduler: automatyzacje zdarzeń nie mają terminu godzinowego", () => {
  for (const mode of ["boot", "app", "idle", "temp"]) assert.equal(dueKey({ enabled: true, when: { mode } }, new Date(2026, 11, 13, 8, 0)), null);
});

test("validateConfig: automatyzacje zdarzeń, powiadomienie bez przycisków, przycisk w menu ikony", () => {
  const cfg = {
    version: 3,
    pages: [{ id: "p", name: "Strona", buttons: [{ id: "b1", label: "DNS", action: { type: "system", key: "dnsflush" }, tray: true }] }],
    schedules: [
      { id: "s1", name: "Po starcie", enabled: true, when: { mode: "boot", delay: 2 }, buttons: ["b1"] },
      { id: "s2", name: "Kod", enabled: true, when: { mode: "app", app: "Code" }, buttons: ["b1"] },
      { id: "s3", name: "Gorąco", enabled: true, when: { mode: "temp", sensor: "gpu", above: 83 }, buttons: [], notify: "Karta ma {temp}°C" },
      { id: "s4", name: "Bez niczego", enabled: true, when: { mode: "idle", minutes: 5 }, buttons: [] },
    ],
  };
  const out = validateConfig(cfg);
  assert.equal(out.pages[0].buttons[0].tray, true);
  const ids = out.schedules.map((s) => s.id);
  assert.ok(ids.includes("s1") && ids.includes("s2") && ids.includes("s3"));
  assert.equal(out.schedules.find((s) => s.id === "s2").when.app, "code");
  assert.equal(out.schedules.find((s) => s.id === "s3").notify, "Karta ma {temp}°C");
  assert.equal(ids.includes("s4"), false, "bez przycisków i powiadomienia nie ma czego robić");
  assert.throws(() => validateAction({ type: "fans", profile: "turbo" }), /profil/i);
  assert.deepEqual(validateAction({ type: "fans", profile: "custom" }), { type: "fans", profile: "custom" });
  assert.deepEqual(validateAction({ type: "system", key: "dnsflush" }), { type: "system", key: "dnsflush" });
});

test("seed: strona Szybkie akcje i automatyzacje dodane raz, bez nadpisywania", () => {
  const { seed, QUICK } = require("../lib/seed");
  const base = validateConfig(JSON.parse(JSON.stringify(defaults)));
  const out = seed(base);
  assert.ok(out, "pierwszy raz dodaje");
  assert.equal(out.seededNow, QUICK);
  const page = out.pages.find((p) => p.id === "p-szybkie-akcje");
  assert.ok(page && page.buttons.length >= 10);
  assert.ok(page.buttons.every((b) => !b.tray || !b.confirm), "w menu ikony bez akcji z potwierdzeniem");
  const ids = new Set(page.buttons.map((b) => b.id));
  assert.ok(out.schedules.length >= 5);
  assert.ok(out.schedules.every((s) => s.buttons.every((b) => ids.has(b))), "automatyzacje wskazują istniejące przyciski");
  const valid = validateConfig({ ...out, seededNow: undefined });
  assert.equal(valid.pages.find((p) => p.id === "p-szybkie-akcje").buttons.length, page.buttons.length, "przechodzi walidację bez strat");
  assert.equal(valid.schedules.length, out.schedules.length);
  assert.equal(seed({ ...base, settings: { ...base.settings, seeded: [QUICK] } }), null, "drugi raz nic");
});

test("pierwszy start: tylko przyciski, które zadziałają na tym komputerze", () => {
  const { seed } = require("../lib/seed");
  const { adaptPages } = require("../lib/starter");
  const { createComputer } = require("../lib/platform");
  const first = (id, extras, has) => {
    const computer = { id, can: createComputer(id, { log: () => {} }).can, has, extras };
    const cfg = validateConfig({ ...JSON.parse(JSON.stringify(defaults)), pages: adaptPages(JSON.parse(JSON.stringify(defaults.pages)), computer) });
    const { seededNow, ...out } = seed(cfg, computer);
    const valid = validateConfig(out);
    const buttons = valid.pages.flatMap((p) => p.buttons);
    const ids = buttons.map((b) => b.id);
    assert.equal(new Set(ids).size, ids.length, "bez powtórzonych identyfikatorów");
    const actions = buttons.map((b) => JSON.stringify(b.action));
    assert.equal(new Set(actions).size, actions.length, "żadna akcja nie jest dwa razy");
    assert.ok(valid.schedules.every((s) => s.buttons.every((b) => ids.includes(b))), "automatyzacje wskazują istniejące przyciski");
    return { ...valid, ids, by: (x) => buttons.find((b) => b.id === x) };
  };
  const plain = first("windows", ["terminal"]);
  assert.deepEqual(plain.pages.map((p) => p.id), ["p-media", "p-apps", "p-keys", "p-system"], "bez osobnej strony na same powtórki");
  for (const id of ["b8", "b37", "qa-audio", "qa-docker", "qa-wsl", "qa-perf", "qa-balanced", "qa-fan-quiet", "qa-fan-full", "qa-fan-auto", "qa-lock", "qa-bin"]) assert.ok(!plain.ids.includes(id), id);
  assert.ok(plain.ids.includes("qa-dns") && plain.ids.includes("qa-explorer"));
  assert.equal(plain.by("b20").tray, true, "blokada zostaje w menu ikony");
  assert.equal(plain.by("b15").action.target, "wt.exe");
  assert.deepEqual(plain.schedules.find((s) => s.id === "s-auto-idle-lock").buttons, ["b20"]);
  assert.ok(!plain.schedules.some((s) => s.id === "s-auto-boot-quiet"));
  assert.equal(first("windows", []).by("b15").action.type, "terminal", "Windows 10 bez Windows Terminal");
  const full = first("windows", ["spotify", "terminal", "wsl", "docker", "plans", "admin"]);
  for (const id of ["b8", "qa-audio", "qa-docker", "qa-wsl", "qa-perf", "qa-fan-full"]) assert.ok(full.ids.includes(id), id);
  assert.ok(!first("windows", ["docker"]).ids.includes("qa-docker"), "restart Dockera wymaga trybu administratora");
  for (const id of ["linux", "macos"]) {
    assert.ok(!first(id, ["terminal", "plans"], () => false).ids.includes("b8"));
    assert.ok(first(id, ["terminal", "plans", "spotify"], () => false).ids.includes("b8"));
  }
});

test("Windows: programy do stron startowych rozpoznane po plikach i odpowiedziach systemu", () => {
  const { windowsExtras } = require("../lib/platform/windows-extras");
  const env = { SystemRoot: "C:\\Windows", ProgramFiles: "C:\\Program Files", APPDATA: "C:\\R", LOCALAPPDATA: "C:\\L" };
  const fail = () => {
    throw new Error("brak");
  };
  assert.deepEqual(windowsExtras({ env, exists: () => false, list: fail, run: fail }), [], "nieudane pytanie = nie ma");
  const run = (file, args) => (file.endsWith("reg.exe") ? `${args[1]}\r\n    DefaultVersion    REG_DWORD    0x2\r\n` : "381b4222-f694-41f0-9685-ff5bb260df2e");
  assert.deepEqual(windowsExtras({ env, exists: () => false, list: () => ["wt.exe", "Spotify.exe"], run }), ["spotify", "terminal"], "WSL bez systemu i sam plan zrównoważony się nie liczą");
  const all = (file, args) => (file.endsWith("reg.exe") ? `${args[1]}\\{6e594ff1-23ea-4bae-90c4-b38cdd218495}\r\n` : "GUID: 8C5E7FDA-E8BF-4A96-9A85-A6E23A8C635C");
  assert.deepEqual(windowsExtras({ env, exists: () => true, list: () => ["WT.exe"], run: all }), ["spotify", "terminal", "wsl", "docker", "plans", "admin"]);
});

test("fans: krzywa i nazwy (czyszczenie), zadanie bez UAC i zapas przez okno Windows", { skip: process.platform !== "win32" }, async () => {
  const net = require("net");
  const { FanControl, cleanCurve, cleanName } = require("../lib/fans");
  assert.deepEqual(cleanCurve([[70, 60], [40, 70], [40, 10], [99, 120]]), [[40, 70], [70, 70], [95, 100]], "sortowanie, bez powtórzeń, zakresy, obroty nie maleją");
  assert.deepEqual(cleanCurve([{ t: 30, p: 20 }, { t: 60, p: 80 }]), [[30, 20], [60, 80]]);
  assert.throws(() => cleanCurve([[50, 50]]), /od 2 do 6/);
  assert.throws(() => cleanCurve([[50, 50], [50, 60]]), /dwie różne/);
  assert.throws(() => cleanCurve([[50, "x"], [60, 60]]), /punkt/);
  assert.equal(cleanName("  Procesor\u0007 "), "Procesor");

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 3000) => {
    const t = Date.now();
    while (!fn()) {
      if (Date.now() - t > ms) throw new Error("timeout");
      await wait(20);
    }
  };
  const helpers = [];
  const connect = (pipe, token) => {
    const sock = net.connect("\\\\.\\pipe\\" + pipe);
    const got = [];
    let buf = "";
    sock.setEncoding("utf8");
    sock.on("error", () => {});
    sock.on("data", (c) => {
      buf += c;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        got.push(JSON.parse(buf.slice(0, i)));
        buf = buf.slice(i + 1);
      }
    });
    sock.write(JSON.stringify({ t: "hello", token, pid: 1, v: 2 }) + "\n");
    helpers.push(sock);
    return got;
  };
  let mem = { curve: [[30, 30], [80, 100]], profile: "custom" };
  const prefs = { get: () => mem, set: (p) => (mem = { ...mem, ...p }) };
  let got = null;
  let launched = 0;
  const calls = [];
  const task = {
    status: async () => "ready",
    run: async (pipe, token) => {
      calls.push("run");
      got = connect(pipe, token);
    },
    clear: () => calls.push("clear"),
    forget: () => calls.push("forget"),
    sid: async () => "S-1-5-21-1-2-3-1001",
  };
  const fc = new FanControl({ launch: async () => launched++, task, prefs, exe: __filename, pingMs: 50 });
  await fc.start({ interactive: false });
  await until(() => fc.status === "on");
  assert.equal(fc.mode, "task");
  assert.equal(launched, 0, "zadanie bez okna UAC");
  assert.equal(mem.on, true, "tryb zapamiętany");
  await until(() => got.some((m) => m.t === "curve") && got.some((m) => m.t === "profile"));
  assert.deepEqual(got.find((m) => m.t === "curve").pts, [[30, 30], [80, 100]], "zapisana krzywa wraca do pomocnika");
  assert.equal(got.find((m) => m.t === "profile").p, "custom");
  fc.setName("/lpc/x/0/control/1", "Procesor");
  assert.equal(mem.names["/lpc/x/0/control/1"], "Procesor");
  fc.setCurve([[40, 35], [75, 90]]);
  await until(() => got.filter((m) => m.t === "curve").length === 2);
  assert.throws(() => fc.setName("../zło", "x"), /Nie ma takiego/);
  fc.stop();
  assert.equal(mem.on, false, "wyłączenie zapomina tryb");
  await wait(30);

  const bad = { ...task, run: async () => { throw new Error("schtasks: odmowa"); } };
  let opts = null;
  const fc2 = new FanControl({ launch: async (exe, pipe, token, o) => { opts = o; connect(pipe, token); }, task: bad, exe: __filename, pingMs: 50 });
  await fc2.start({ interactive: true });
  await until(() => fc2.status === "on");
  assert.equal(fc2.mode, "uac");
  assert.deepEqual(opts, { install: true, sid: "S-1-5-21-1-2-3-1001" });
  fc2.stop();
  const fc3 = new FanControl({ launch: async () => launched++, task: { ...task, status: async () => "missing" }, exe: __filename });
  await fc3.start({ interactive: false });
  assert.equal(fc3.status, "off");
  assert.match(fc3.public().error, /Windows raz poprosi/);
  assert.equal(launched, 0, "bez człowieka przy komputerze nie ma okna UAC");
  for (const s of helpers) s.destroy();
});

test("tryb administratora: nowa wersja Deckly nie prosi o zgodę, dopóki kod pomocnika jest ten sam", async (t) => {
  const { systemTask, helperCode } = require("../lib/fans");
  const admin = require("../admin/build.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-code-"));
  const place = (name, exe, { config = "<a>\n</a>\n", lib = "dll" } = {}) => {
    const to = path.join(dir, name);
    fs.mkdirSync(path.join(to, "lib"), { recursive: true });
    fs.writeFileSync(path.join(to, "deck-admin.exe"), exe);
    fs.writeFileSync(path.join(to, "deck-admin.exe.config"), config);
    fs.writeFileSync(path.join(to, "lib", "a.dll"), lib);
    return to;
  };
  const state = (mine, installed) => systemTask({ exe: path.join(mine, "deck-admin.exe"), installDir: installed, exec: async () => ({ code: 0, out: "" }) }).status();
  const code = (c, build) => Buffer.from(`MZ ${build} \u0000deckly-admin-code:${c.repeat(64)}\u0000`, "latin1");
  try {
    const installed = place("installed", code("a", "2.2.2"));
    assert.equal(await state(place("same", code("a", "2.3.0"), { config: "<a>\r\n</a>\r\n" }), installed), "ready", "inna kompilacja, ten sam kod");
    assert.equal(await state(place("changed", code("b", "2.3.0")), installed), "outdated", "zmieniony kod");
    assert.equal(await state(place("lib", code("a", "2.3.0"), { lib: "inna dll" }), installed), "outdated", "zmieniona biblioteka");
    assert.equal(await state(place("config", code("a", "2.3.0"), { config: "<b/>" }), installed), "outdated", "zmieniony plik config");
    assert.equal(await state(installed, path.join(dir, "brak")), "outdated");
    const old = place("old", "MZ bez znacznika");
    assert.equal(await state(old, place("old2", "MZ bez znacznika")), "ready", "stary plik bez znacznika po staremu, cały");
    assert.equal(await state(old, place("old3", "MZ inny plik bez znacznika")), "outdated");
    if (process.platform !== "win32" || !require("../launcher/build.js").findCsc()) return t.diagnostic("bez kompilatora C#");
    const exe = admin.build({ out: path.join(dir, "deck-admin.exe") });
    assert.equal(await helperCode(exe), admin.codeId(), "znacznik trafia do programu");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("tryb administratora: usunięcie z komputera przez zadanie, ponowienie, odmowa, brak zadania", async () => {
  const { systemTask, FanControl } = require("../lib/fans");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-rm-"));
  const handoff = path.join(dir, "admin-start.json");
  const fake = ({ taskThere = true, ignoreRuns = 0, helper }) => {
    const st = { task: taskThere, alive: false, runs: 0, files: [] };
    st.exec = async (file, args) => {
      const exe = path.basename(file).toLowerCase();
      if (exe === "tasklist.exe") return { code: 0, out: st.alive ? '"deck-admin.exe","4242","Console","1","9 000 K"\r\n' : "INFORMACJA: brak\r\n" };
      if (args[0] === "/query") return { code: st.task ? 0 : 1, out: "" };
      if (args[0] === "/run") {
        st.runs++;
        st.files.push(JSON.parse(fs.readFileSync(handoff, "utf8")));
        if (st.runs > ignoreRuns) setTimeout(() => helper(st), 5);
        return { code: 0, out: "" };
      }
      return { code: 1, out: "" };
    };
    return st;
  };
  const opts = (st) => ({ handoff, installDir: path.join(dir, "brak"), exe: path.join(dir, "brak", "deck-admin.exe"), exec: st.exec, pause: () => wait(5) });
  const removes = (st) => {
    fs.rmSync(handoff, { force: true });
    st.task = false;
  };

  const none = fake({ taskThere: false });
  assert.equal(await systemTask(opts(none)).remove(), "missing");
  assert.equal(none.runs, 0, "bez zadania nic nie uruchamiamy");

  const ok = fake({ helper: removes });
  assert.equal(await systemTask(opts(ok)).remove(), "removed");
  assert.equal(ok.runs, 1);
  assert.deepEqual(Object.keys(ok.files[0]).sort(), ["at", "lang", "op"], "w pliku tylko polecenie, język i czas, bez potoku i tokenu");
  assert.equal(ok.files[0].op, "uninstall");
  assert.ok(!fs.existsSync(handoff));

  const busy = fake({ ignoreRuns: 2, helper: removes });
  assert.equal(await systemTask(opts(busy)).remove({ resend: 30 }), "removed");
  assert.equal(busy.runs, 3, "nieodebrany plik idzie jeszcze raz");

  const no = fake({ helper: (st) => fs.rmSync(handoff, { force: true }) });
  assert.equal(await systemTask(opts(no)).remove(), "refused", "pomocnik skończył, zadanie zostało = nikt nie potwierdził");
  assert.ok(!fs.existsSync(handoff));

  const asking = fake({
    helper: (st) => {
      fs.rmSync(handoff, { force: true });
      st.alive = true;
      setTimeout(() => ((st.task = false), (st.alive = false)), 60);
    },
  });
  assert.equal(await systemTask(opts(asking)).remove(), "removed", "czeka, aż pomocnik skończy (okno z pytaniem)");

  const dead = fake({ ignoreRuns: 99, helper: removes });
  assert.equal(await systemTask(opts(dead)).remove({ resend: 1 }), "failed");
  assert.ok(dead.runs <= 6, "najwyżej kilka prób");
  assert.ok(!fs.existsSync(handoff), "plik sprzątnięty także po porażce");

  let mem = { on: true };
  const prefs = { get: () => mem, set: (p) => (mem = { ...mem, ...p }) };
  let release;
  const task = { status: async () => "missing", clear() {}, forget() {}, remove: () => new Promise((r) => (release = r)) };
  const fc = new FanControl({ launch: async () => {}, task, prefs, exe: __filename });
  const pending = fc.remove();
  await wait(5);
  assert.equal(mem.on, false, "tryb zapomniany");
  await assert.rejects(fc.start(), (e) => e.status === 409, "bez startu w trakcie usuwania");
  release("removed");
  assert.equal((await pending).removed, true);
  task.remove = async () => "refused";
  await assert.rejects(fc.remove(), /Nie potwierdzono/);
  await assert.rejects(new FanControl({ launch: async () => {}, exe: __filename }).remove(), (e) => e.status === 409);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("usługi: odczyt stanów, przełącznik start/stop ze świeżego stanu, zamknięta lista", async () => {
  const { parseStates, runService, SERVICE_DEFS } = require("../lib/services");
  assert.deepEqual(parseStates("postgres=Running\r\nfoo=Running\npostgres=x y"), { postgres: "running" }, "obca nazwa i śmieci pominięte");
  assert.deepEqual(parseStates("postgres=StopPending"), { postgres: "pending" });
  assert.deepEqual(parseStates("postgres=missing"), { postgres: "missing" });
  assert.ok(SERVICE_DEFS.postgres.admin.start === "pg-start");
  const sent = [];
  const admin = { service: async (cmd) => (sent.push(cmd), "ok") };
  const marks = [];
  let state = "running";
  const services = { poll: async () => ({ postgres: state }), mark: (n, s) => marks.push(`${n}:${s}`) };
  await runService({ name: "postgres", op: "toggle" }, { services, admin });
  state = "stopped";
  await runService({ name: "postgres" }, { services, admin });
  await runService({ name: "postgres", op: "restart" }, { services, admin });
  assert.deepEqual(sent, ["pg-stop", "pg-start", "pg-restart"]);
  assert.deepEqual(marks, ["postgres:pending", "postgres:pending", "postgres:pending"]);
  state = "missing";
  await assert.rejects(runService({ name: "postgres" }, { services, admin }), /nie jest zainstalowany/);
  await assert.rejects(runService({ name: "postgres" }, { services, admin: null }), /trybie administratora/);
  await assert.rejects(runService({ name: "mysql" }, { services, admin }), /Nieznana usługa/);
  assert.deepEqual(validateAction({ type: "service", name: "postgres" }), { type: "service", name: "postgres", op: "toggle" });
  assert.throws(() => validateAction({ type: "service", name: "postgres; rm" }), /usługa/);
  assert.throws(() => validateAction({ type: "service", name: "postgres", op: "delete" }), /działanie usługi/);
  assert.equal(validateAction({ type: "open", target: "notepad.exe", admin: true }).admin, true);
  assert.equal(validateAction({ type: "open", target: "notepad.exe", admin: "tak" }).admin, undefined);
});

test("projekty: folder z adresu VS Code, status git, id bez ścieżki, otwieranie z zamkniętej listy", async () => {
  const { folderFromUri, parseGitStatus, projectId, Projects, OPEN_WITH } = require("../lib/projects");
  assert.equal(folderFromUri("file:///d%3A/CL/Moj%20projekt", true), "D:\\CL\\Moj projekt");
  assert.equal(folderFromUri("vscode-remote://wsl+Ubuntu/home/x"), null, "zdalne foldery pomijamy");
  assert.equal(folderFromUri("file:///%E0%A4%A"), null, "zepsute kodowanie");
  const g = parseGitStatus("# branch.oid abc\n# branch.head feat/x\n# branch.upstream origin/feat/x\n# branch.ab +2 -1\n1 .M N... 100644 100644 100644 a b src/a.js\n2 R. N... 100644 100644 100644 a b R100 n.js\to.js\nu UU N... 1 2 3 4 a b c x.js\n? nowy.txt\n");
  assert.deepEqual(g, { branch: "feat/x", changes: 4, ahead: 2, behind: 1, upstream: true });
  assert.equal(parseGitStatus("# branch.head (detached)\n").branch, "");
  const id = projectId("D:\\CL\\App");
  assert.match(id, /^[0-9a-f]{12}$/);
  assert.equal(projectId("d:\\cl\\app"), id, "wielkość liter w ścieżce Windows nie zmienia id");
  assert.deepEqual(OPEN_WITH, ["code", "terminal", "claude", "explorer"]);
  const p = new Projects();
  p.byId = new Map([[id, "D:\\CL\\App"]]);
  const t = (await p.actionFor(id, "terminal")).action;
  assert.equal(t.type, "terminal");
  assert.equal(t.dir, "D:\\CL\\App");
  const c = (await p.actionFor(id, "claude")).action;
  assert.equal(c.command, "claude");
  assert.equal(c.run, true);
  assert.equal((await p.actionFor(id, "explorer")).action.target, "D:\\CL\\App");
  assert.equal(validateAction(t).dir, "D:\\CL\\App", "akcja przechodzi zwykłą walidację");
  await assert.rejects(p.actionFor("D:\\Windows", "code"), (e) => e.status === 404);
  await assert.rejects(p.actionFor(id, "cmd /c calc"), (e) => e.status === 400);
});

test("Claude: sesje z `claude agents`, limity z linii stanu, pasek zadań", () => {
  const { parseAgents, parseUsage, waitingText } = require("../lib/claude");
  const desktop = require("../lib/desktop");
  const list = parseAgents(JSON.stringify([
    { pid: 10, cwd: "D:\\CL\\app", name: "Poprawki", status: "idle", startedAt: 5, sessionId: "tajne" },
    { pid: 11, cwd: "D:\\CL\\api", status: "waiting", waitingFor: "permission for Bash", startedAt: 1 },
    { pid: 12, cwd: "D:\\CL\\web", name: "Nowa\u0007 funkcja", status: "busy", startedAt: 9 },
    { pid: -1, status: "busy" },
  ]));
  assert.deepEqual(list.map((s) => s.pid), [11, 12, 10], "czekające, potem pracujące, potem reszta");
  assert.equal(list[0].name, "api", "bez nazwy: nazwa folderu");
  assert.equal(list[0].waiting, "czeka na zgodę");
  assert.equal(list[1].name, "Nowa funkcja", "znaki sterujące znikają");
  assert.ok(list.every((s) => !("sessionId" in s) && !("cwd" in s)), "bez id sesji i pełnych ścieżek");
  assert.equal(parseAgents("nie json"), null);
  const seen = [];
  const idle = parseAgents(JSON.stringify([
    { pid: 20, cwd: "D:\\CL\\stara", sessionId: "aaaa-1111", status: "idle", startedAt: 50 },
    { pid: 21, cwd: "D:\\CL\\nowa", sessionId: "bbbb-2222", status: "idle", startedAt: 10 },
  ]), (cwd, id) => (seen.push(id), id === "bbbb-2222" ? 900 : 100));
  assert.deepEqual(idle.map((s) => [s.pid, s.lastAt]), [[21, 900], [20, 100]]);
  assert.deepEqual(seen, ["aaaa-1111", "bbbb-2222"]);
  const { transcriptTime } = require("../lib/claude");
  const troot = fs.mkdtempSync(path.join(os.tmpdir(), "deck-tr-"));
  fs.mkdirSync(path.join(troot, "D--CL-app"));
  fs.writeFileSync(path.join(troot, "D--CL-app", "c9568fe6-beeb.jsonl"), "{}\n");
  assert.ok(transcriptTime("D:\\CL\\app", "c9568fe6-beeb", troot) > 0, "folder jak w Claude Code");
  assert.equal(transcriptTime("D:\\CL\\app", "../../x", troot), 0, "id sesji tylko z liter, cyfr i kresek");
  assert.equal(transcriptTime("D:\\CL\\inny", "c9568fe6-beeb", troot), 0);
  fs.rmSync(troot, { recursive: true, force: true });
  assert.equal(waitingText("plan approval"), "czeka na zgodę");
  assert.equal(waitingText("exit_plan_mode"), "czeka na akceptację planu");
  assert.equal(waitingText(""), "czeka na Ciebie");
  const now = Date.UTC(2026, 11, 14, 12);
  const u = parseUsage(JSON.stringify({ model: { display_name: "Opus" }, rate_limits: { five_hour: { used_percentage: 41.6, resets_at: now / 1000 + 3600 }, seven_day: { used_percentage: 130, resets_at: now / 1000 - 10 } }, context_window: { used_percentage: 12.2 } }), now);
  assert.equal(u.model, "Opus");
  assert.deepEqual(u.five, { pct: 42, resets: now + 3600000 });
  assert.deepEqual(u.week, { pct: 0, resets: 0, renewed: true }, "okno odnowione od zapisu migawki");
  assert.equal(u.context, 12);
  assert.equal(parseUsage("{}", now).five, null);
  const items = taskbar.agentGaugeItems({ installed: true, counts: { busy: 1, waiting: 2, idle: 1 }, usage: u });
  assert.deepEqual(items.map((r) => r.label), ["5H", "SESJE"], "5 godzin (42%) bliżej końca niż odnowiony tydzień");
  assert.equal(items[0].text, "42%");
  assert.ok(!items[0].extra, "bez dopisku, wiersz wąski jak procesor obok");
  assert.deepEqual(items[1].counts.map((x) => [x.icon, x.n]), [["dot", 2], ["spin", 1], ["check", 1]]);
  assert.equal(items[1].counts[0].strong, true, "czekające na czerwono, także liczba");
  const week = taskbar.agentGaugeItems({ installed: true, counts: { busy: 0, waiting: 0, idle: 0 }, usage: { week: { pct: 86 }, five: { pct: 40 } } });
  assert.deepEqual(week.map((r) => [r.label, r.text]), [["TYDZ", "86%"], ["SESJE", "0"]], "bez sesji dalej dwa wiersze, same zera");
  const solo = taskbar.agentGaugeItems({ installed: true, counts: { busy: 1, waiting: 0, idle: 2 }, usage: null });
  assert.deepEqual(solo.map((r) => r.label), ["SESJE"]);
  assert.equal(taskbar.agentGaugeItems({ installed: true, counts: { busy: 0, waiting: 0, idle: 0 }, usage: null }), null);
  assert.equal(taskbar.agentGaugeItems({ installed: false }), null);
});

test("Claude: zadania w tle z transkryptu (sesja z zadaniami w tle nie jest gotowa)", async () => {
  const { BackgroundTasks, taskEvents } = require("../lib/claude-bg");
  const { parseAgents, agentFiles, ClaudeAgents } = require("../lib/claude");
  const T = (s) => new Date(Date.UTC(2026, 11, 14, 12, 0, s)).toISOString();
  const since = Date.UTC(2026, 11, 14, 12, 0, 10);
  const user = (r, s) => ({ type: "user", timestamp: T(s), message: { role: "user", content: [{ type: "tool_result", content: "x" }] }, toolUseResult: r });
  const note = (id, status) => `<task-notification>\n<task-id>${id}</task-id>\n${status ? `<status>${status}</status>\n` : ""}<summary>x</summary>\n</task-notification>`;
  assert.deepEqual(taskEvents(user({ backgroundTaskId: "b1" }, 20), since), [{ op: "start", id: "b1" }]);
  assert.deepEqual(taskEvents(user({ isAsync: true, agentId: "a1", status: "async_launched" }, 20), since), [{ op: "start", id: "a1" }]);
  assert.deepEqual(taskEvents(user({ resumedAgentId: "a1" }, 20), since), [{ op: "start", id: "a1" }]);
  assert.deepEqual(taskEvents(user({ taskId: "m1", timeoutMs: 900000 }, 20), since), [{ op: "start", id: "m1" }]);
  assert.deepEqual(taskEvents(user({ backgroundTaskId: "old" }, 1), since), [], "zadanie poprzedniego procesu już nie żyje");
  assert.deepEqual(taskEvents(user({ agentId: "a2", status: "completed" }, 20), since), [], "agent na pierwszym planie");
  assert.deepEqual(taskEvents({ type: "queue-operation", operation: "enqueue", timestamp: T(30), content: note("b1", "completed") }, since), [{ op: "end", id: "b1" }]);
  assert.deepEqual(taskEvents({ type: "attachment", timestamp: T(30), attachment: { type: "queued_command", prompt: note("a1", "failed") } }, since), [{ op: "end", id: "a1" }]);
  assert.deepEqual(taskEvents({ type: "user", timestamp: T(30), message: { role: "user", content: note("m1", "stopped") } }, since), [{ op: "end", id: "m1" }]);
  assert.deepEqual(taskEvents({ type: "queue-operation", timestamp: T(30), content: note("m1") }, since), [], "zdarzenie monitora w trakcie (bez stanu) nie kończy");
  assert.deepEqual(taskEvents(user({ message: "Successfully stopped task: b1 (npm run dev)", task_id: "b1", task_type: "local_bash" }, 30), since), [{ op: "end", id: "b1" }]);
  assert.deepEqual(taskEvents({ type: "attachment", timestamp: T(30), attachment: { type: "task_status", taskId: "b9", status: "running" } }, since), [{ op: "start", id: "b9" }]);
  assert.deepEqual(taskEvents({ type: "assistant", timestamp: T(30), message: { content: [{ type: "text", text: note("b1", "completed") }] } }, since), []);
  assert.deepEqual(taskEvents(user({ stdout: note("b1", "completed") }, 30), since), []);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-bg-"));
  const file = path.join(dir, "s.jsonl");
  const line = (o) => JSON.stringify(o) + "\n";
  let old = "";
  for (let i = 0; i < 400; i++) old += line({ type: "assistant", timestamp: T(0), message: { content: [{ type: "text", text: "x".repeat(200) }] } });
  old += line(user({ backgroundTaskId: "dead" }, 2));
  old += line({ type: "api-request-blob", message: { content: [{ type: "text", text: note("zzz", "completed") }] } });
  fs.writeFileSync(file, old + line(user({ backgroundTaskId: "b1" }, 20)) + line(user({ isAsync: true, agentId: "a1" }, 21)));
  const bt = new BackgroundTasks({ chunk: 4096, probe: 1024 });
  const fh = await fs.promises.open(file, "r");
  const off = await bt.startOffset(fh, fs.statSync(file).size, since);
  await fh.close();
  assert.ok(off > old.length / 2 && off < old.length, "czyta od okolic startu procesu, nie od początku pliku");
  bt.track([{ pid: 7, file, since }]);
  assert.equal(await bt.refresh(), true);
  assert.equal(bt.count(7), 2);
  const done = line({ type: "queue-operation", operation: "enqueue", timestamp: T(40), content: note("b1", "completed") });
  fs.appendFileSync(file, done.slice(0, 30));
  assert.equal(await bt.refresh(), false, "niedokończony wiersz czeka na resztę");
  fs.appendFileSync(file, done.slice(30));
  assert.equal(await bt.refresh(), true);
  assert.equal(bt.count(7), 1);
  bt.track([{ pid: 7, file, since: Date.UTC(2026, 11, 14, 12, 0, 50) }]);
  await bt.refresh();
  assert.equal(bt.count(7), 0, "nowy start procesu = liczenie od nowa");
  bt.track([]);
  assert.equal(bt.count(7), 0);
  fs.rmSync(dir, { recursive: true, force: true });

  assert.deepEqual(agentFiles(JSON.stringify([{ pid: 5, cwd: "D:\\CL\\app", sessionId: "c9568fe6-beeb", startedAt: 77 }, { pid: 6, cwd: "D:\\x", sessionId: "../../x" }]), "R"), [{ pid: 5, file: path.join("R", "D--CL-app", "c9568fe6-beeb.jsonl"), since: 77 }]);
  assert.equal(agentFiles("nie json"), null);
  const agents = JSON.stringify([
    { pid: 5, cwd: "D:\\CL\\app", status: "idle", startedAt: 1 },
    { pid: 6, cwd: "D:\\CL\\api", status: "idle", startedAt: 2 },
    { pid: 8, cwd: "D:\\CL\\web", status: "waiting", startedAt: 3 },
  ]);
  const withBg = parseAgents(agents, () => 0, (pid) => (pid === 5 ? 2 : pid === 8 ? 1 : 0));
  assert.deepEqual(withBg.map((s) => [s.pid, s.status, s.bg]), [[8, "waiting", 0], [5, "busy", 2], [6, "idle", 0]]);

  const events = [];
  const fake = { n: 0, track() {}, refresh: async () => true, count: () => fake.n };
  let rawNow = JSON.stringify([{ pid: 5, cwd: "D:\\CL\\app", status: "busy", startedAt: 1 }]);
  const ca = new ClaudeAgents({ exe: "claude.exe", run: async () => rawNow, account: null, tokens: null, bg: fake, onEvent: (e) => events.push(e.kind) });
  await ca.poll();
  rawNow = rawNow.replace("busy", "idle");
  fake.n = 1;
  ca.sig = "zmiana";
  ca.lastAt = 0;
  await ca.poll();
  assert.deepEqual(ca.sessions.map((s) => [s.status, s.bg]), [["busy", 1]]);
  assert.deepEqual(events, [], "tura skończona, zadanie w tle trwa: bez powiadomienia");
  fake.n = 0;
  ca.lastAt = 0;
  await ca.poll();
  assert.deepEqual(events, ["done"]);
  assert.ok(!JSON.stringify(ca.snapshot()).includes("jsonl"), "do panelu bez ścieżek transkryptów");
  ca.stop();
});

test("linia stanu Claude przechodzi z Node w folderze wersji na stały Node tej samej instalacji", () => {
  const { ClaudeAgents } = require("../lib/claude");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "deck-home-"));
  const root = path.join(home, "Programs", "Deckly");
  const dataDir = path.join(home, "AppData", "Local", "Deckly");
  const script = path.join(dataDir, "claude-statusline.js");
  const other = path.join(home, "kopia", "claude-statusline.js");
  for (const f of [script, other]) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, "");
  }
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  const settings = path.join(home, ".claude", "settings.json");
  const fwd = (p) => p.replace(/\\/g, "/");
  const write = (node, file = script) => fs.writeFileSync(settings, JSON.stringify({ model: "opus", statusLine: { type: "command", command: `"${fwd(node)}" "${fwd(file)}"` } }));
  const read = () => JSON.parse(fs.readFileSync(settings, "utf8"));
  const versionNode = (v) => path.join(root, "app", v, "runtime", "node.exe");
  const stable = path.join(root, "runtime", "node.exe");
  const saved = process.env.USERPROFILE;
  process.env.USERPROFILE = home;
  try {
    const ca = new ClaudeAgents({ exe: null, account: null, tokens: null, bg: null, dataDir });
    write(versionNode("2.2.1"));
    assert.equal(ca.statusLineRepair({ node: versionNode("2.2.2") }), false, "Deckly sam działa jeszcze z folderu wersji: czeka");
    assert.equal(ca.statusLineRepair({ node: path.join(home, "Inny", "runtime", "node.exe") }), false, "Node innej instalacji nie przejmuje linii");
    assert.equal(ca.statusLineRepair({ node: stable }), true, "Node ze stałego miejsca tej instalacji: przepięcie");
    assert.equal(read().statusLine.command, `"${fwd(stable)}" "${fwd(script)}"`);
    assert.equal(read().model, "opus", "reszta ustawień zostaje");
    assert.equal(ca.statusLineRepair({ node: stable }), false, "już na stałym miejscu");
    write(versionNode("2.2.1"), other);
    assert.equal(ca.statusLineRepair({ node: stable }), false, "skrypt innej kopii zostaje");
    write("C:/Program Files/nodejs/node.exe");
    assert.equal(ca.statusLineRepair({ node: stable }), false, "Node spoza folderów wersji zostaje");
  } finally {
    process.env.USERPROFILE = saved;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("Deckly: wsparcie na GitHubie (menu ikony, informacje) i linia stanu po przeniesieniu folderu danych", () => {
  const desktop = require("../lib/desktop");
  const { ClaudeAgents } = require("../lib/claude");
  assert.deepEqual(desktop.projectLinks({ funding: { url: "https://github.com/sponsors/xSuri" }, homepage: "https://github.com/xSuri/deckly" }), { sponsor: "https://github.com/sponsors/xSuri", repo: "https://github.com/xSuri/deckly" });
  assert.deepEqual(desktop.projectLinks({ funding: "https://zly.example/x", homepage: "javascript:alert(1)" }), { sponsor: "", repo: "" }, "tylko adresy GitHuba");
  assert.deepEqual(desktop.hostMenu({ sponsor: "https://github.com/sponsors/xSuri" }).slice(-1), [{ id: "donate", text: "Wesprzyj Deckly", icon: "heart" }]);
  assert.ok(!desktop.hostMenu({ sponsor: "" }).some((x) => x?.id === "donate"), "bez adresu bez pozycji");
  assert.ok(desktop.projectLinks().sponsor, "package.json ma funding");

  const home = fs.mkdtempSync(path.join(os.tmpdir(), "deck-home-"));
  const local = path.join(home, "AppData", "Local");
  const oldScript = path.join(local, "StreamDeck", "claude-statusline.js").replace(/\\/g, "/");
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  const settings = path.join(home, ".claude", "settings.json");
  const write = (cmd) => fs.writeFileSync(settings, JSON.stringify({ model: "opus", statusLine: { type: "command", command: cmd } }));
  const saved = process.env.USERPROFILE;
  process.env.USERPROFILE = home;
  try {
    const ca = new ClaudeAgents({ exe: null, account: null, tokens: null, bg: null, dataDir: path.join(local, "Deckly") });
    write(`"node.exe" "${oldScript}"`);
    assert.equal(ca.statusLineRepair(), true, "dawny folder obok zniknął: przepięcie");
    const now = JSON.parse(fs.readFileSync(settings, "utf8"));
    assert.match(now.statusLine.command, /AppData\/Local\/Deckly\/claude-statusline\.js"$/);
    assert.equal(now.model, "opus", "reszta ustawień zostaje");
    assert.ok(fs.existsSync(path.join(local, "Deckly", "claude-statusline.js")));
    assert.equal(ca.statusLineRepair(), false, "skrypt jest: nic do roboty");
    write(`"node.exe" "D:/inne/miejsce/claude-statusline.js"`);
    assert.equal(ca.statusLineRepair(), false, "skrypt w innym miejscu (np. kopia testowa) zostaje");
    write("bash ~/.claude/moja-linia.sh");
    assert.equal(ca.statusLineRepair(), false, "cudza linia stanu zostaje");
    assert.equal(JSON.parse(fs.readFileSync(settings, "utf8")).statusLine.command, "bash ~/.claude/moja-linia.sh");
  } finally {
    process.env.USERPROFILE = saved;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("historia monitora: kubełki ze średnią, szczyty z surowych próbek, dziury bez zer", () => {
  const { historyBuckets, Live } = require("../lib/live");
  const now = 1_000_000_000;
  const samples = [];
  for (let i = 0; i < 300; i++) samples.push({ t: now - 600_000 + i * 2000 + 1000, cpu: i === 150 ? 97 : 10, ram: 40, gpu: i < 100 ? null : 20 });
  const h = historyBuckets(samples, { now, range: 600_000, points: 120 });
  assert.equal(h.t.length, 120);
  assert.equal(h.peak.cpu.v, 97, "krótki skok widać w szczycie, choć znika w średniej");
  assert.equal(h.avg.ram, 40);
  assert.ok(h.gpu.slice(0, 30).every((v) => v === null) && h.gpu.at(-1) === 20, "bez odczytu karty: null, nie zero");
  const gap = historyBuckets([{ t: now - 500_000, cpu: 5, ram: 1, gpu: null }, { t: now - 1000, cpu: 7, ram: 1, gpu: null }], { now, range: 600_000, points: 120 });
  assert.deepEqual(gap.cpu, [5, 7], "puste kubełki pominięte");
  assert.deepEqual(gap.gpu, [], "karta bez żadnego odczytu = pusta seria");
  assert.deepEqual(historyBuckets([{ t: now - 700_000, cpu: 1, ram: 1 }], { now, range: 600_000 }).t, [], "próbki spoza zakresu");
  const live = Object.create(Live.prototype);
  live.long = [];
  for (let i = 0; i < 4000; i++) live.recordLong(1, 2, 3, now + i * 1000);
  assert.ok(live.long.length >= 1790 && live.long.length <= 1802, String(live.long.length));
  assert.ok(live.long[0].t >= live.long.at(-1).t - 3600_000, "nic starszego niż godzina");
});

test("okienko nad paskiem: kafelki ze wszystkim, krótkie opisy, wykresy 0..1", () => {
  const desktop = require("../lib/desktop");
  assert.equal(flyout.gaugeDetail({ stats: null }), null);
  const d = flyout.gaugeDetail({
    name: "PC",
    stats: { cpu: 18, ram: 39, ramUsed: 12.4, ramTotal: 31.9, uptime: 11_600, cores: 16, cpuTemp: 91, gpu: { util: 23, temp: 61, power: 120.4, memUsed: 3.03, memTotal: 12 } },
    series: { cpu: [0, 50, 100, 250], ram: [39], gpu: [23] },
    net: { rx: 1_300_000, tx: 120_000 },
    netHist: { rx: [1000, 1_300_000], tx: [0, 120_000] },
  });
  assert.equal(d.title, "PC");
  assert.match(d.sub, /^Włączony od 3 godz\. 13 min$/);
  assert.deepEqual(d.tiles.map((t) => t.label), ["PROCESOR", "KARTA GRAFICZNA", "PAMIĘĆ RAM", "PAMIĘĆ KARTY", "DYSKI", "SERWERY", "SIEĆ"], "Claude tylko w swoim okienku");
  const [cpu, gpu, ram, vram, , , net] = d.tiles;
  assert.equal(cpu.sub, "91°C · 16 wątków");
  assert.equal(cpu.subColor, "#fb7185", "gorący procesor: kolor opisu");
  assert.deepEqual(cpu.spark, [0, 0.5, 1, 1], "procenty jako 0..1, z obcięciem");
  assert.equal(gpu.sub, "61°C · 120 W");
  assert.equal(ram.value, "12,4 GB");
  assert.equal(vram.value, "3,0 GB");
  assert.equal(vram.sub, "z 12 GB · 25%", "pamięć karty w GB, bez drugiego dzielenia przez 1024");
  assert.ok(vram.pct > 0.25 && vram.pct < 0.26);
  assert.ok(ram.pct > 0.38 && ram.pct < 0.4 && !ram.spark, "pamięć RAM jako pasek zajętości");
  assert.equal(net.value, "↓ 1,2 MB/s");
  assert.ok(net.spark.every((v) => v >= 0 && v <= 1) && net.spark2.length === 2);
  assert.ok(d.tiles.every((t) => !t.open), "kafelki komputera otwierają monitor");
  for (const t of d.tiles) assert.ok(t.sub.length <= 30, `krótki opis: ${t.sub}`);
  const bare = flyout.gaugeDetail({ stats: { cpu: 5, ram: 20 } });
  assert.deepEqual(bare.tiles.map((t) => t.label), ["PROCESOR", "PAMIĘĆ RAM", "DYSKI", "SERWERY", "SIEĆ"], "dyski i serwery czekają na odczyt, układ nie skacze");
  assert.ok(bare.tiles.slice(2).every((t) => t.value === "" && !t.more));
  assert.equal(fmt.uptimeText(59), "0 min");
  assert.equal(fmt.uptimeText(2 * 86400 + 4 * 3600), "2 dni 4 godz.");
});

test("paski dźwięku: tylko poprawne linie, tylko zapisani, pomocnik gaśnie bez widzów", async () => {
  const { AudioViz, BANDS, LINE_RE } = require("../lib/audioviz");
  const { EventEmitter } = require("events");
  const spawned = [];
  const spawnImpl = () => {
    const p = new EventEmitter();
    p.stdout = new EventEmitter();
    p.stdout.setEncoding = () => {};
    p.stdin = new EventEmitter();
    p.stdin.end = () => (p.ended = true);
    p.exitCode = null;
    p.kill = () => (p.killed = true);
    spawned.push(p);
    return p;
  };
  const viz = new AudioViz({ exe: __filename, spawnImpl });
  const sock = () => ({ readyState: 1, bufferedAmount: 0, sent: [], send(t) { this.sent.push(t); } });
  const a = sock();
  const b = sock();
  viz.want(a, true);
  assert.equal(spawned.length, 1);
  assert.deepEqual(a.sent, ['{"type":"viz","z":true}'], "nowy widz od razu wie o ciszy");
  const line = "b " + "0a".repeat(BANDS);
  assert.ok(LINE_RE.test(line));
  spawned[0].stdout.emit("data", line + "\nb zz\n" + "b " + "0a".repeat(BANDS - 1) + "\nz\n");
  assert.equal(a.sent.length, 3);
  assert.deepEqual(JSON.parse(a.sent[1]), { type: "viz", b: "0a".repeat(BANDS) });
  assert.deepEqual(JSON.parse(a.sent[2]), { type: "viz", z: true }, "złe linie przepadają");
  assert.equal(b.sent.length, 0, "niezapisany nic nie dostaje");
  a.bufferedAmount = 1e6;
  viz.onLine(line);
  assert.equal(a.sent.length, 3);
  viz.drop(a);
  assert.ok(viz.stopTimer, "po ostatnim widzu chwila zwłoki");
  viz.want(b, true);
  assert.equal(viz.stopTimer, null, "nowy widz w czasie zwłoki: ten sam pomocnik");
  assert.equal(spawned.length, 1);
  viz.stop();
  assert.ok(spawned[0].ended, "koniec przez zamknięcie stdin");
});

test("limity z konta: kształt odpowiedzi, token tylko w nagłówku, rzadkie odczyty", async () => {
  const { AccountUsage, parseAccount, readToken, USAGE_URL } = require("../lib/claude-usage");
  const now = Date.parse("2026-12-14T01:50:00Z");
  const p = parseAccount({
    five_hour: null,
    seven_day: { utilization: 84.5, resets_at: "2026-12-15T04:00:00.37+00:00" },
    limits: [
      { kind: "weekly_all", percent: 85, resets_at: "2026-12-15T04:00:00Z", scope: null },
      { kind: "weekly_scoped", percent: 3, resets_at: "2026-12-15T04:00:00Z", scope: { model: { display_name: "Fable" } } },
    ],
    seven_day_breakdown: { rows: [{ key: "claude_code", display_name: "Claude Code", percent_of_limit: 83 }, { key: "chat", display_name: "Chats", percent_of_limit: 1 }] },
    meter: { warning: 75, critical: 90 },
  }, now);
  assert.equal(p.five, null);
  assert.deepEqual(p.week, { pct: 85, resets: Date.parse("2026-12-15T04:00:00.37Z") });
  assert.deepEqual(p.scoped, [{ name: "Fable", pct: 3, resets: Date.parse("2026-12-15T04:00:00Z") }]);
  assert.deepEqual(p.shares.map((s) => `${s.name} ${s.pct}`), ["Claude Code 83", "Czaty 1"]);
  assert.deepEqual(parseAccount({ seven_day: { utilization: 50, resets_at: "2026-12-13T00:00:00Z" } }, now).week, { pct: 0, resets: 0, renewed: true }, "minione okno = od zera");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-acc-"));
  const file = path.join(dir, ".credentials.json");
  const TOKEN = "sk-ant-oat01-" + "x".repeat(40);
  fs.writeFileSync(file, JSON.stringify({ claudeAiOauth: { accessToken: TOKEN, expiresAt: now + 3600e3, subscriptionType: "max" } }));
  assert.equal(readToken(file, now).plan, "Max");
  assert.equal(readToken(file, now + 7200e3).error, "expired");
  assert.equal(readToken(path.join(dir, "brak.json"), now).error, "missing");

  let t = now;
  const calls = [];
  const fetchImpl = async (url, opt) => {
    calls.push({ url, auth: opt.headers.Authorization });
    return { ok: true, status: 200, json: async () => ({ seven_day: { utilization: 85, resets_at: "2026-12-15T04:00:00Z" } }) };
  };
  const acc = new AccountUsage({ fetchImpl, file, now: () => t });
  assert.equal(await acc.refresh(), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, USAGE_URL, "tylko stały adres");
  assert.equal(calls[0].auth, `Bearer ${TOKEN}`);
  assert.equal(acc.state, "ok");
  assert.equal(acc.view().week.pct, 85);
  assert.ok(!JSON.stringify(acc.view()).includes("sk-ant") && !JSON.stringify(acc).includes(TOKEN), "token nie trafia do danych dla panelu ani do obiektu");
  t += 60_000;
  await acc.refresh();
  assert.equal(calls.length, 1, "zwykły odczyt najwyżej co 5 minut");
  t += 40_000;
  await acc.refresh({ soon: true });
  assert.equal(calls.length, 2, "otwarte okno: odczyt, gdy starszy niż 1,5 min");
  const deny = new AccountUsage({ fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}) }), file, now: () => t });
  await deny.refresh();
  assert.equal(deny.state, "denied");
  assert.equal(await deny.refresh({ soon: true }), false, "po odmowie przerwa");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("tokeny z transkryptów: tylko odpowiedzi asystenta, bez powtórek, dopisywanie, nazwy modeli", async () => {
  const { ClaudeTokens, aggregate, modelName } = require("../lib/claude-tokens");
  assert.equal(modelName("claude-opus-5-5"), "Opus 5.5");
  assert.equal(modelName("claude-sonnet-4-20250514"), "Sonnet 4");
  assert.equal(modelName("claude-3-5-haiku-20241022"), "Haiku 3.5");
  assert.equal(modelName("<synthetic>"), "");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-tok-"));
  const proj = path.join(dir, "projects", "d--projekt");
  fs.mkdirSync(proj, { recursive: true });
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const asst = (id, model, out, ms, extra = {}) => JSON.stringify({ type: "assistant", requestId: `req_${id}`, timestamp: iso(ms), message: { id: `msg_${id}`, model, usage: { input_tokens: 10, output_tokens: out, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000 }, content: [{ type: "text", text: "tajne" }] }, ...extra });
  const file = path.join(proj, "a.jsonl");
  fs.writeFileSync(file, [
    JSON.stringify({ type: "user", timestamp: iso(now), message: { content: 'cytat "output_tokens": 999' } }),
    asst("1", "claude-opus-5-5", 200, now - 60e3, { entrypoint: "claude-vscode" }),
    asst("1", "claude-opus-5-5", 200, now - 60e3, { entrypoint: "claude-vscode" }),
    asst("2", "claude-fable-5-2", 100, now - 3 * 864e5),
    asst("3", "claude-opus-5-5", 50, now - 10 * 864e5),
    "",
  ].join("\n") + asst("4", "claude-opus-5-5", 7, now));
  const cacheFile = path.join(dir, "cache.json");
  const ct = new ClaudeTokens({ root: path.join(dir, "projects"), cacheFile });
  try {
    assert.equal(await ct.refresh(), true);
    const d = ct.data;
    assert.equal(d.week.out, 300, "powtórka i stara odpowiedź nie liczą się, niedokończona linia jeszcze nie");
    assert.equal(d.week.total, 300 + 2 * 1110);
    assert.equal(d.today.out, 200);
    assert.deepEqual(d.models, [{ name: "Opus 5.5", pct: 67 }, { name: "Fable 5.2", pct: 33 }]);
    assert.equal(d.hours.length, 24);
    assert.deepEqual(d.places, [{ key: "vscode", name: "VS Code", pct: 63 }, { key: "other", name: "Inne", pct: 37 }]);
    assert.ok(!fs.readFileSync(cacheFile, "utf8").includes("tajne"), "w pamięci tylko liczby");
    fs.appendFileSync(file, "\n" + asst("5", "claude-opus-5-5", 1, now) + "\n");
    ct.at = 0;
    await ct.refresh();
    assert.equal(ct.data.week.out, 308);
    ct.stop();
    const again = new ClaudeTokens({ root: path.join(dir, "projects"), cacheFile });
    await again.refresh();
    assert.equal(again.data.week.out, 308);
    again.stop();
    assert.equal(aggregate(new Map(), now).models.length, 0);
    assert.deepEqual(aggregate(new Map(), now).places, []);
    const mNow = new Date(2026, 11, 14, 12).getTime();
    const sec = (d, h = 10) => Math.round(new Date(2026, 11, d, h).getTime() / 1000);
    const m = aggregate(new Map([
      ["a", [sec(1, 0), "claude-opus-5-5", 1, 10, 0, 0]],
      ["b", [sec(1, 23), "claude-opus-5-5", 0, 5, 0, 0]],
      ["c", [sec(3), "claude-opus-5-5", 0, 2, 0, 0]],
      ["d", [Math.round(new Date(2026, 10, 30, 23, 59).getTime() / 1000), "claude-opus-5-5", 0, 99, 0, 0]],
    ]), mNow);
    assert.deepEqual([m.month.out, m.month.total, m.month.days], [17, 18, 2]);
    assert.equal(m.month.start, new Date(2026, 11, 1).getTime());
    assert.equal(m.week.out, 0, "tydzień osobno: te wiadomości są starsze niż 7 dni");
  } finally {
    ct.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("okienka nad paskiem: szczegóły w kafelkach, stopka pod myszą i obraz tła", () => {
  const desktop = require("../lib/desktop");
  const now = Date.parse("2026-12-14T12:00:00");
  const check = (tiles) => {
    for (const t of tiles) {
      if (t.hint) {
        assert.ok(t.hint.length <= 55, `stopka w jednej linii: ${t.hint}`);
        assert.ok(!/ - |undefined|NaN|null/.test(t.hint), `bez myślników i dziur: ${t.hint}`);
      }
      if (!t.more) continue;
      assert.ok(t.more.length >= 1 && t.more.length <= 3, `${t.label}: 1 do 3 wierszy`);
      for (const r of t.more) {
        assert.ok(r.k.length <= 14 && r.v.length >= 1 && r.v.length <= 13, `mieści się w kafelku: ${r.k} / ${r.v}`);
        assert.ok(!/ - |undefined|NaN|null/.test(r.k + r.v), `bez dziur: ${r.k} / ${r.v}`);
        assert.ok(!r.c || /^#[0-9a-f]{6}$/.test(r.c));
      }
    }
  };
  const long = [];
  for (let i = 0; i < 1800; i++) long.push({ t: now - 3600e3 + i * 2000, cpu: i === 900 ? 92 : 20, gpu: i === 1000 ? 88 : 10 });
  const sys = {
    procs: [{ name: "chrome", desc: "Google Chrome", cpu: 12.3, mem: 2.6e9 }, { name: "Code", desc: "Visual Studio Code", cpu: 4, mem: 3.1e9 }, { name: "x", desc: "", cpu: 0, mem: 1 }],
    volumes: [{ id: "C:", type: 3, size: 1e12, free: 4.12e11 }, { id: "D:", type: 3, size: 2e12, free: 1e11 }, { id: "E:", type: 2, size: 1e9, free: 1 }],
  };
  const stats = { cpu: 18, ram: 39, ramUsed: 12.4, ramTotal: 31.9, cores: 16, gpu: { name: "NVIDIA GeForce RTX 4070 Ti SUPER", util: 23, temp: 61, power: 120.4, memUsed: 3.03, memTotal: 16, fan: 45, clock: 1920 } };
  const dev = [{ pid: 10, port: 3000, app: "Node.js", label: "Sklep" }, { pid: 11, port: 5173, app: "Node.js", label: "dashboard" }, { pid: 12, port: 5432, app: "PostgreSQL", label: "PostgreSQL", kind: "service" }];
  const pc = flyout.gaugeDetail({ name: "PC", stats, net: { rx: 1.3e6, tx: 1.2e5 }, netHist: { rx: [1e3, 2e3, 3e3, 4e3, 1.3e6], tx: [0, 1, 2, 3, 1.2e5] }, cores: [10, 78, 20, 15, 12, 8, 9, 30], long, sys, dev, windowed: new Set(["chrome"]), now });
  const [cpu, gpu, ram, vram, disk, servers, net] = pc.tiles;
  const rows = (t) => t.more.map((r) => `${r.k}: ${r.v}`);
  assert.deepEqual(rows(cpu), ["Chrome: 12%", "VS Code: 4%", "Szczyt o 11:30: 92%"]);
  assert.equal(cpu.hint, "Najwięcej procesora: Chrome, 12%");
  assert.deepEqual(rows(gpu), ["Wentylator: 45%", "Taktowanie: 1920 MHz", "Szczyt o 11:33: 88%"]);
  assert.equal(gpu.hint, "Karta RTX 4070 Ti SUPER, teraz 120 W");
  assert.deepEqual(rows(ram), ["VS Code: 2,9 GB", "Chrome: 2,4 GB", "Wolne: 19,5 GB"]);
  assert.equal(ram.hint, "Najwięcej pamięci: VS Code, 2,9 GB");
  assert.deepEqual(rows(vram), ["Wolne: 13,0 GB", "Razem: 16 GB", "Karta: RTX 4070 Ti…"]);
  assert.deepEqual(rows(net), ["Szczyt ↓: 1,2 MB/s", "Szczyt ↑: 117 kB/s", "Średnio ↓: 256 kB/s"]);
  assert.deepEqual(cpu.more.map((r) => r.id || ""), ["fly:p:chrome", "", ""], "VS Code bez okna na liście: bez polecenia");
  assert.equal(cpu.more[0].tip, "Przełącz na okno: Chrome");
  assert.equal(disk.label, "DYSKI");
  assert.equal(disk.value, "93,1 GB");
  assert.equal(disk.sub, "wolne na D: z 1,8 TB");
  assert.equal(disk.color, "#fb7185", "dysk zajęty w 95%: czerwony, jak próg na pasku");
  assert.deepEqual(rows(disk), ["Dysk D:: 93,1 GB wolne", "Dysk C:: 384 GB wolne"]);
  assert.deepEqual(disk.more.map((r) => r.id), ["fly:d:d", "fly:d:c"]);
  assert.equal(disk.hint, "Najmniej miejsca ma dysk D:, wolne 93,1 GB z 1,8 TB");
  assert.equal(servers.value, "3");
  assert.equal(servers.sub, ":3000 · :5173 · :5432");
  assert.deepEqual(servers.more.map((r) => `${r.k} ${r.v} ${r.id || "-"}`), ["Sklep :3000 fly:v:3000", "dashboard :5173 fly:v:5173", "PostgreSQL :5432 -"]);
  assert.equal(servers.hint, "2 serwery: Sklep, dashboard");
  assert.equal(cpu.sparkH.length, 60);
  assert.ok(cpu.sparkH.every((v) => v >= 0 && v <= 1));
  assert.equal(cpu.hintH, "Ostatnia godzina: średnio 20%, szczyt 92% o 11:30");
  assert.equal(flyout.hourSeries(long.slice(-60), "cpu", now), null, "krótsza historia niż 5 minut: bez wykresu z godziny");
  check(pc.tiles);
  assert.deepEqual(flyout.parseFlyId("fly:p:chrome"), { kind: "p", key: "chrome" });
  assert.deepEqual(flyout.parseFlyId("fly:v:5173"), { kind: "v", key: 5173 });
  assert.deepEqual(flyout.parseFlyId("fly:s:4242"), { kind: "s", key: 4242 });
  assert.deepEqual(flyout.parseFlyId("fly:d:f"), { kind: "d", key: "f" });
  for (const bad of ["fly:d:ff", "fly:v:70000", "fly:v:0", "fly:y:1", "fly:p:Chrome", "fly:p:a b", "fly:p:../x", "quick:1", null, 5]) assert.equal(flyout.parseFlyId(bad), null, String(bad));
  assert.deepEqual(flyout.gaugeMore({ stats: { cpuTemp: 91, gpu: { temp: 61, fan: 40 } } }).temp.more, [{ k: "Procesor", v: "91°C", c: "#fb7185" }, { k: "Karta", v: "61°C" }, { k: "Wentylator", v: "40%" }]);
  assert.deepEqual(pc.notes, ["Mało miejsca na dysku D: 93,1 GB z 1,8 TB"]);
  assert.equal(pc.hint, "Klik pokaże szczegóły, kółko zmieni zakres wykresu");
  assert.equal(pc.art, "pc");
  const calm = flyout.gaugeMore({ stats: { cpu: 5 }, cores: [5, 6, 7], long: long.slice(-100), now });
  assert.ok(!calm.cpu.more && !calm.cpu.hint && !calm.net.more && calm.warn.length === 0);
  assert.equal(flyout.gaugeMore({ sys: { volumes: [{ id: "C:", type: 3, size: 1e12, free: 4e11 }] } }).warn.length, 0, "dużo miejsca: bez ostrzeżenia");
  assert.equal(flyout.procName({ desc: "Host Process for Windows Services" }), "Host usług");
  assert.equal(flyout.procName({ desc: "Steam Client WebHelper" }), "Steam Client…");
  assert.equal(flyout.procName({ desc: "Windows PowerShell 5.1" }), "PowerShell");
  assert.equal(fmt.dayTime(Date.parse("2026-12-13T22:00:00"), now), "wczoraj 22:00");
  assert.match(fmt.dayTime(Date.parse("2026-12-17T18:00:00"), now), /^\S+\. 18:00$/);
  assert.equal(fmt.dayTime(Date.parse("2026-12-24T05:00:00"), now), "24 gru 5:00");
  const snap = {
    installed: true,
    counts: { busy: 1, waiting: 1, idle: 0 },
    sessions: [{ name: "a", project: "deckly", status: "waiting" }, { pid: 77, name: "b", project: "Sklep-application-frontend", status: "busy" }],
    usage: { week: { pct: 87, resets: Date.parse("2026-12-15T05:00:00") } },
    tokens: { hours: [...Array(21).fill(1e6), 48e6, 2e6, 3e6], today: { total: 9e7, out: 1e6 }, week: { total: 3.6e9 }, month: { total: 6.7e9, start: Date.parse("2026-12-01T00:00:00") }, five: { total: 1.2e8 }, models: [{ name: "Opus 5.5", pct: 95 }, { name: "Opus 4.8", pct: 5 }] },
  };
  const k = flyout.agentDetail(snap, { now });
  const by = (label) => k.tiles.find((t) => t.label === label);
  assert.deepEqual(rows(by("TYDZIEŃ")), ["Dzień: 7 z 7", "Odnowa: jutro 5:00", "Na koniec: ok. 97%"]);
  assert.equal(by("TYDZIEŃ").hint, "W tym tempie limit wystarczy, na koniec ok. 97%");
  assert.deepEqual(rows(by("TOKENY DZIŚ")), ["Szczyt 10:00: 48 mln", "Ta godzina: 3,0 mln", "5 godzin: 120 mln"]);
  assert.equal(by("TOKENY DZIŚ").hint, "24 godziny, najwięcej o 10:00: 48 mln");
  assert.deepEqual(rows(by("TOKENY 7 DNI")), ["Dziennie: ok. 514 mln", "Na godzinę: ok. 21 mln"]);
  assert.equal(by("GRUDZIEŃ").hint, "Ten miesiąc w tym tempie: ok. 15,4 mld tokenów");
  assert.deepEqual(rows(by("NAJCZĘŚCIEJ")), ["Opus 5.5: 95%", "Opus 4.8: 5%"]);
  assert.deepEqual(by("SESJE").more, [{ k: "deckly", v: "czeka", c: "#fb7185" }, { k: "Sklep-applica…", v: "pracuje", c: "#e0875f", id: "fly:s:77", tip: "Przejdź do sesji Sklep-application-frontend" }]);
  assert.equal(by("SESJE").hint, "Czeka na Ciebie: deckly");
  check(k.tiles);
  assert.deepEqual(k.notes, []);
  assert.equal(k.art, "claude");
  const fast = flyout.agentMore({ usage: { week: { pct: 60, resets: Date.parse("2026-12-19T05:00:00") } } }, { now }).week;
  assert.match(fast.hint, /^W tym tempie limit skończy się \S+ 1[5-8] gru \d+:\d\d$/);
  assert.equal(fast.more.at(-1).k, "Koniec limitu");
  assert.equal(fast.more.at(-1).c, "#fb923c");
  assert.deepEqual(flyout.agentMore({ usage: { week: { pct: 100, resets: Date.parse("2026-12-15T05:00:00") } } }, { now }).warn, ["Limit tygodnia wyczerpany, odnowa jutro 5:00"]);
  assert.deepEqual(flyout.agentMore({ usage: { week: { pct: 5, resets: now + 7 * 864e5 - 3600e3 } } }, { now }).week.hint, "");
  assert.equal(flyout.agentMore({ tokens: { hours: [9e6, ...Array(23).fill(0)] } }, { now }).today.hint, "24 godziny, najwięcej wczoraj o 13:00: 9,0 mln");
});

test("okienko Claude na pasku i przełączniki w menu ikony", () => {
  const desktop = require("../lib/desktop");
  const { validateTaskbar } = require("../lib/validate");
  const now = Date.parse("2026-12-14T12:00:00");
  const snap = {
    installed: true,
    counts: { busy: 1, waiting: 1, idle: 2 },
    account: "ok",
    usage: { plan: "Max", at: now, week: { pct: 85, resets: Date.parse("2026-12-15T05:00:00") }, five: null, scoped: [{ name: "Fable", pct: 3, resets: 0 }], shares: [{ key: "chat", name: "Czaty", pct: 1 }, { key: "claude_code", name: "Claude Code", pct: 83 }, { key: "other", name: "Inne", pct: 0 }], meter: { warning: 75, critical: 90 } },
    tokens: { today: { total: 155_231_469, out: 793_626 }, five: { total: 1, out: 1 }, week: { total: 3_447_352_900, out: 17_266_191 }, month: { total: 9_800_000_000, out: 44_000_000, days: 12, start: Date.parse("2026-12-01T00:00:00") }, models: [{ name: "Opus 5.5", pct: 95 }, { name: "Opus 4.8", pct: 4 }], hours: [0, 5, 10] },
  };
  const { whereWent, placeOf } = require("../lib/claude-tokens");
  assert.deepEqual(["claude-vscode", "claude-desktop", "cli", "sdk-ts", "", "nowe"].map(placeOf), ["vscode", "desktop", "cli", "sdk", "other", "other"]);
  snap.where = whereWent(snap.usage.shares, [{ key: "vscode", name: "VS Code", pct: 80 }, { key: "desktop", name: "Aplikacja Claude", pct: 20 }]);
  assert.deepEqual(snap.where.rows.map((r) => `${r.name} ${r.pct}`), ["VS Code 66", "Aplikacja Claude 17", "Czaty 1"], "suma Claude Code zostaje 83%");
  assert.equal(snap.where.cc, 83);
  assert.equal(whereWent([], [{ key: "cli", name: "Terminal", pct: 100 }]).basis, "tokens");
  assert.equal(whereWent(null, null), null);
  const d = flyout.agentDetail(snap, { now });
  assert.equal(d.title, "Claude Code");
  assert.match(d.sub, /^Plan Max · odczyt 12:00$/);
  assert.deepEqual(d.tiles.map((t) => t.label), ["TYDZIEŃ", "FABLE · TYDZIEŃ", "TOKENY DZIŚ", "TOKENY 7 DNI", "GRUDZIEŃ", "NAJCZĘŚCIEJ", "GDZIE POSZEDŁ LIMIT", "SESJE"]);
  const [week, , today, sevenDays, month, model, share, sessions] = d.tiles;
  assert.equal(week.value, "85%");
  assert.equal(week.color, "#fb923c", "powyżej progu ostrzeżenia");
  assert.equal(week.sub, "od nowa jutro 5:00", "odnowa z dniem, nie sama godzina");
  assert.equal(week.hint, "W tym tempie limit wystarczy, na koniec ok. 95%", "stopka pod myszą: tempo, dzień i odnowa są w szczegółach");
  assert.deepEqual(week.more.map((r) => r.v), ["7 z 7", "jutro 5:00", "ok. 95%"]);
  assert.ok(d.tiles.every((t) => !t.hint || t.hint.length <= 55), "podpowiedź w jednej linii");
  assert.equal(fmt.resetWhen(Date.parse("2026-12-14T17:30:00"), now), "dziś 17:30");
  assert.match(fmt.resetWhen(Date.parse("2026-12-17T05:00:00"), now), /^\S+ 17 gru 5:00$/);
  assert.equal(month.value, "9,8 mld");
  assert.equal(month.sub, "wyjście 44 mln · 12 dni");
  assert.equal(share.value, "VS Code");
  assert.equal(share.sub, "66% limitu · Aplikacja 17%", "tyle miejsc, ile się zmieści");
  assert.equal(share.hint, "Claude Code 83% limitu, podział z plików na komputerze");
  assert.equal(today.value, "155 mln");
  assert.equal(sevenDays.value, "3,4 mld");
  assert.deepEqual(today.spark, [0, 0.5, 1]);
  assert.equal(model.value, "Opus 5.5");
  assert.equal(sessions.sub, "1 pracuje · 1 czeka · 2 gotowe");
  for (const t of d.tiles) assert.ok(t.sub.length <= 30 && t.label.length <= 24, `krótko: ${t.label} / ${t.sub}`);
  assert.equal(fmt.tokText(793_626), "794 tys.");
  assert.equal(fmt.tokText(1_234_567), "1,2 mln");
  assert.equal(flyout.agentDetail({ installed: false }), null);
  const five = flyout.agentDetail({ ...snap, usage: { ...snap.usage, five: { pct: 42, resets: now + 2 * 3600e3 } } }, { now });
  assert.equal(five.tiles.length, 8);
  assert.equal(five.tiles[1].label, "5 GODZIN");
  assert.equal(five.tiles.at(-1).label, "SESJE");
  assert.ok(!five.tiles.some((t) => t.label === "GDZIE POSZEDŁ LIMIT"));
  const menu = desktop.hostMenu({ taskbar: true, tbClaude: false, tbPeek: true });
  assert.deepEqual(menu.filter((i) => i.id === "tbclaude" || i.id === "tbpeek").map((i) => [i.id, i.checked, i.enabled]), [["tbclaude", false, true], ["tbpeek", true, true]]);
  assert.ok(!desktop.hostMenu({ taskbar: true, tbClaude: null }).some((i) => i.id === "tbclaude"));
  assert.equal(validateTaskbar({}, null).peek, true);
  assert.equal(validateTaskbar({ peek: false }, null).peek, false);
});

const x509 = require("../lib/x509");
const webpush = require("../lib/webpush");

test("bezpieczny adres: certyfikat tylko dla domowej sieci (ograniczenia nazw w urzędzie Deckly)", async () => {
  const crypto = require("crypto");
  const https = require("https");
  const tls = require("tls");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-tls-"));
  const opts = { hostname: "BIURKO", addresses: ["192.168.1.20", "8.8.8.8", "fe80::1"], label: "BIURKO" };
  assert.deepEqual(x509.wantedNames("BIURKO", opts.addresses), { dns: ["localhost", "biurko.local", "biurko.lan", "biurko.home"], ip: ["127.0.0.1", "192.168.1.20"] });
  assert.equal(x509.privateIp("10.1.2.3"), true);
  assert.equal(x509.privateIp("172.32.0.1"), false);
  const c = x509.ensureCerts(dir, opts);
  const ca = new crypto.X509Certificate(c.ca);
  const leaf = new crypto.X509Certificate(c.cert);
  assert.ok(ca.ca && !leaf.ca);
  assert.ok(leaf.verify(ca.publicKey));
  assert.equal(leaf.checkHost("biurko.local"), "biurko.local");
  assert.equal(leaf.checkIP("192.168.1.20"), "192.168.1.20");
  assert.equal(leaf.checkIP("8.8.8.8"), undefined, "publiczny adres nie trafia do certyfikatu");
  assert.ok(new Date(leaf.validTo) - Date.now() < 398 * 86400e3, "certyfikat serwera najwyżej 397 dni");
  assert.equal(x509.ensureCerts(dir, opts).fresh, false, "drugi odczyt bez nowego certyfikatu");
  assert.equal(x509.ensureCerts(dir, { ...opts, addresses: ["192.168.1.21"] }).fresh, true, "nowy adres = nowy certyfikat");
  const fresh = x509.ensureCerts(dir, opts);
  const srv = https.createServer({ key: fresh.key, cert: fresh.cert }, (q, r) => r.end("ok"));
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  const get = (name, withCa = true) =>
    new Promise((res) =>
      https
        .get({ host: "127.0.0.1", port, servername: name, ca: withCa ? fresh.ca : undefined, checkServerIdentity: (h, cert) => tls.checkServerIdentity(name, cert) }, (r) => {
          r.resume();
          res("ok");
        })
        .on("error", (e) => res(`${e.code} ${e.message}`))
    );
  try {
    assert.equal(await get("biurko.local"), "ok");
    assert.notEqual(await get("biurko.local", false), "ok", "bez zaufania do urzędu Deckly połączenie nie przechodzi");
    const evil = x509.createServerCert({ key: fs.readFileSync(path.join(dir, "ca-key.pem"), "utf8"), cert: fresh.ca }, { dns: ["google.com"], ip: ["8.8.8.8"] });
    srv.setSecureContext({ key: evil.key, cert: evil.cert });
    assert.match(await get("google.com"), /subtree/i);
  } finally {
    srv.close();
  }
  const profile = String(x509.mobileconfig(fresh.caDer, { label: "BIURKO" }));
  assert.match(profile, /com\.apple\.security\.root/);
  assert.ok(!profile.includes("PRIVATE KEY"), "profil bez klucza prywatnego");
});

test("powiadomienia: szyfrowanie z wektora RFC 8291 i podpis VAPID (RFC 8292)", () => {
  const crypto = require("crypto");
  const b = (s) => Buffer.from(s, "base64url");
  const out = webpush.encrypt(
    b("V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24"),
    { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" },
    { salt: b("DGv6ra1nlYgDCS1FRnbzlw"), asPrivate: b("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw") }
  );
  assert.equal(
    out.toString("base64url"),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
  );
  assert.throws(() => webpush.encrypt(Buffer.from("x"), { p256dh: "AAAA", auth: "BTBZMqHH6r4Tts7J_aSIgg" }), /klucze/);
  const v = webpush.newVapid();
  const header = webpush.vapidAuth("https://web.push.apple.com/QGuQyavXutnMH", v, 1_800_000_000_000);
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
  assert.ok(m);
  const claims = JSON.parse(Buffer.from(m[2], "base64url"));
  assert.equal(claims.aud, "https://web.push.apple.com");
  assert.equal(claims.exp, 1_800_000_000 + 12 * 3600);
  assert.equal(claims.sub, "mailto:deckly-push@example.com", "w tokenie żadnych danych użytkownika");
  assert.equal(m[4], v.publicKey);
  const pub = crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: v.jwk.x, y: v.jwk.y }, format: "jwk" });
  assert.ok(crypto.verify("sha256", Buffer.from(`${m[1]}.${m[2]}`), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(m[3], "base64url")));
});

test("powiadomienia: tylko znane usługi push jako adres wysyłki", () => {
  for (const ok of ["https://web.push.apple.com/abc", "https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-par02p.notify.windows.com/w/?token=x"]) {
    assert.equal(webpush.allowedEndpoint(ok), true, ok);
  }
  for (const bad of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://evil.example/fcm.googleapis.com", "https://fcm.googleapis.com.evil.example/x", "https://u:p@fcm.googleapis.com/x", "https://192.168.0.1/x", "https://localhost/x", "javascript:alert(1)", "", null]) {
    assert.equal(webpush.allowedEndpoint(bad), false, String(bad));
  }
});

test("powiadomienia: zapis telefonu, wybory, wysyłka, wygasłe usuwane, progi limitu, podsumowanie dnia", async () => {
  const crypto = require("crypto");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-push-"));
  const calls = [];
  let status = 201;
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    return { status, text: async () => "" };
  };
  const p = new webpush.PushService({ dir, fetchImpl });
  assert.equal(p.https, false, "bez pliku: wyłączone (false, nie null)");
  const ua = crypto.createECDH("prime256v1");
  ua.generateKeys();
  const keys = { p256dh: ua.getPublicKey().toString("base64url"), auth: crypto.randomBytes(16).toString("base64url") };
  assert.throws(() => p.subscribe({ subscription: { endpoint: "https://evil.example/x", keys } }), /Nieznana usługa/);
  assert.throws(() => p.subscribe({ subscription: { endpoint: "https://web.push.apple.com/a", keys: { p256dh: "AAAA", auth: keys.auth } } }), /klucze/);
  const d = p.subscribe({ subscription: { endpoint: "https://web.push.apple.com/a", keys } }, { ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)" });
  assert.equal(d.kind, "iphone");
  assert.equal(d.name, "iPhone");
  assert.deepEqual(Object.keys(d).sort(), ["created", "id", "kind", "last", "name", "prefs"], "do panelu bez adresu i kluczy");
  assert.ok(!JSON.stringify(p.list()).includes("push.apple.com"));
  assert.deepEqual(p.setPrefs(d.id, { done: false, summary: 25, away: "tak", evil: 1 }).prefs, { wait: true, done: false, limit: true, auto: true, away: false, summary: -1 });
  p.setPrefs(d.id, { summary: 18, away: true });
  assert.throws(() => p.setPrefs("nie-ma", {}), /Nie ma takiego/);
  assert.equal(p.subscribe({ subscription: { endpoint: "https://web.push.apple.com/a", keys } }).prefs.done, false);
  const d2 = p.subscribe({ subscription: { endpoint: "https://web.push.apple.com/b", keys }, replaces: d.id });
  assert.equal(p.list().length, 1);
  assert.notEqual(d2.id, d.id);
  assert.equal(d2.prefs.done, false);
  assert.equal(d2.prefs.summary, 18);
  assert.equal(new webpush.PushService({ dir, fetchImpl }).list()[0].id, d2.id, "zapisane na dysku");
  assert.equal(await p.notify({ kind: "claude-done", title: "x", text: "y" }, { away: async () => true }), 0);
  assert.equal(calls.length, 0);
  assert.equal(await p.notify({ kind: "claude-wait", title: "Claude czeka na Ciebie", text: "projekt" }, { away: async () => true, badge: 2 }), 1);
  const c = calls[0];
  assert.equal(c.url, "https://web.push.apple.com/b");
  assert.equal(c.opts.headers["Content-Encoding"], "aes128gcm");
  assert.equal(c.opts.headers.Urgency, "high");
  assert.match(c.opts.headers.Authorization, /^vapid t=.+, k=/);
  assert.equal(c.opts.body.includes(Buffer.from("Claude czeka")), false, "treść zaszyfrowana");
  assert.equal(await p.notify({ kind: "claude-wait", title: "a", text: "b" }, { away: async () => false }), 0);
  assert.equal(await p.notify({ kind: "claude-limit", title: "Limit tygodnia: 80%", text: "x" }, { away: async () => false }), 1);
  assert.equal(await p.notify({ kind: "inne", title: "a" }), 0);
  assert.equal(p.limitOnce("week:500000:80"), true);
  assert.equal(p.limitOnce("week:500000:80"), false);
  const at18 = new Date(2026, 11, 14, 18, 5).getTime();
  let made = 0;
  const make = () => (made++, { title: "Claude dziś", body: "tydzień 40%" });
  assert.equal(await p.summaryTick(at18, make), 1);
  assert.equal(await p.summaryTick(at18 + 60e3, make), 0);
  assert.equal(await p.summaryTick(new Date(2026, 11, 14, 9, 0).getTime(), make), 0);
  assert.equal(made, 1);
  status = 410;
  assert.equal(await p.notify({ kind: "claude-limit", title: "L", text: "x" }), 0);
  assert.equal(p.list().length, 0);
});

test("widżet: klucz tylko do odczytu, skrót w pliku, nowy unieważnia stary", () => {
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const { WidgetKeys, widgetData, KEY_RE } = require("../lib/widget");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-widget-"));
  let now = 1_000_000;
  const k = new WidgetKeys({ dir, now: () => now });
  assert.equal(k.status().on, false);
  assert.equal(k.check("x".repeat(43)), false);
  const key = k.create();
  assert.match(key, KEY_RE);
  const raw = fs.readFileSync(path.join(dir, "widget.json"), "utf8");
  assert.ok(!raw.includes(key), "w pliku tylko skrót");
  assert.equal(k.recent(), false);
  assert.equal(k.check(key), true);
  assert.equal(k.recent(), true);
  for (const bad of [undefined, null, 42, "", key.slice(1), `${key}A`, (key[0] === "a" ? "b" : "a") + key.slice(1)]) assert.equal(k.check(bad), false);
  assert.equal(new WidgetKeys({ dir, now: () => now }).check(key), true);
  now += 21 * 60e3;
  assert.equal(k.recent(), false, "po 20 min bez pytań Deckly nie trzyma odczytów dla widżetu");
  const key2 = k.create();
  assert.equal(k.check(key), false, "stary klucz nie działa");
  assert.equal(k.check(key2), true);
  assert.deepEqual(Object.keys(k.status()).sort(), ["at", "on", "usedAt"]);
  k.revoke();
  assert.equal(k.check(key2), false);
  assert.equal(fs.existsSync(path.join(dir, "widget.json")), false);
  fs.rmSync(dir, { recursive: true, force: true });

  const d = widgetData(
    {
      installed: true,
      counts: { busy: 2, waiting: 1, idle: 0 },
      sessions: [{ name: "tajny projekt", cwd: "C:/x" }],
      usage: { week: { pct: 86.6, resets: 2e12 }, five: { pct: 12, resets: 1 }, plan: "max", model: "Opus" },
      where: { rows: [{ name: "VS Code" }] },
    },
    1e12
  );
  assert.deepEqual(d, { at: 1e12, installed: true, week: { pct: 87, resets: 2e12 }, five: { pct: 12, resets: 0 }, counts: { waiting: 1, busy: 2, idle: 0 } });
  assert.deepEqual(widgetData(null, 5).week, null);
});

test("widżet: skrypt Scriptable działa na atrapach (rodziny, zapas adresów, pamięć poza domem, zły klucz)", async () => {
  const { widgetScript } = require("../lib/widget");
  const key = "A".repeat(43);
  assert.throws(() => widgetScript({ urls: ["http://192.168.1.5:7788"], key: "zły" }));
  assert.throws(() => widgetScript({ urls: ["javascript:alert(1)"], key }));
  const src = widgetScript({ urls: ["http://192.168.1.5:7788", "https://192.168.1.5:7789", "http://evil.com/x?y", "http://pc.local:7788"], key });
  assert.match(src, /const URLS = \["http:\/\/192\.168\.1\.5:7788","https:\/\/192\.168\.1\.5:7789","http:\/\/pc\.local:7788"\];/);
  assert.ok(!/[\u2013\u2014]| - /.test(src.split("\n").filter((l) => /"[^"]*[a-ząćęłńóśźż][^"]*"/i.test(l)).join("\n")), "bez myślników w tekstach");

  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const NOW = Date.now();
  const files = new Map();
  async function run({ family, param = "", net }) {
    const texts = [];
    const out = { texts, widget: null, requests: [], presented: false };
    class Node {
      constructor() {
        this.kids = [];
      }
      addText(s) {
        const t = { text: String(s) };
        texts.push(t.text);
        this.kids.push(t);
        return t;
      }
      addStack() {
        const s = new Node();
        this.kids.push(s);
        return s;
      }
      addSpacer() {}
      addImage(img) {
        assert.equal(img.kind, "image");
        const i = { centerAlignImage() {} };
        this.kids.push(i);
        return i;
      }
      centerAlignContent() {}
      setPadding() {}
    }
    class ListWidget extends Node {
      async presentAccessoryRectangular() {
        out.presented = true;
      }
      async presentSmall() {
        out.presented = true;
      }
    }
    class DrawContext {
      getImage() {
        return { kind: "image" };
      }
    }
    for (const m of ["setFillColor", "setStrokeColor", "setLineWidth", "addPath", "fillPath", "strokePath", "fillEllipse", "setTextColor", "setTextAlignedCenter", "setFont"]) DrawContext.prototype[m] = () => {};
    DrawContext.prototype.drawTextInRect = (s) => texts.push(`[ring] ${s}`);
    class Path {
      addRoundedRect() {}
      addLines(pts) {
        assert.ok(pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
      }
    }
    class Request {
      constructor(url) {
        this.url = url;
        out.requests.push(url);
      }
      async loadJSON() {
        assert.equal(this.headers["X-Widget-Key"], key);
        const r = net(this.url);
        if (r instanceof Error) throw r;
        this.response = { statusCode: r.status };
        return r.body;
      }
    }
    const font = () => ({});
    const globals = {
      Request,
      ListWidget,
      DrawContext,
      Path,
      Font: { boldSystemFont: font, mediumSystemFont: font, semiboldSystemFont: font, systemFont: font, boldRoundedSystemFont: font, body: font },
      Color: Object.assign(function Color(hex, a) { this.hex = hex; this.a = a; }, { white: () => ({}) }),
      Size: function Size(w, h) { this.w = w; this.h = h; },
      Rect: function Rect(x, y, w, h) { Object.assign(this, { x, y, w, h }); },
      Point: function Point(x, y) { this.x = x; this.y = y; },
      FileManager: {
        local: () => ({
          cacheDirectory: () => "/cache",
          joinPath: (a, b) => `${a}/${b}`,
          fileExists: (p) => files.has(p),
          readString: (p) => files.get(p),
          writeString: (p, s) => files.set(p, s),
        }),
      },
      config: { widgetFamily: family, runsInWidget: Boolean(family) },
      args: { widgetParameter: param },
      Script: { setWidget: (w) => (out.widget = w), complete: () => {} },
    };
    const fn = new AsyncFunction(...Object.keys(globals), src);
    await fn(...Object.values(globals));
    for (const t of texts) assert.ok(!/undefined|NaN|null/.test(t), `tekst: ${t}`);
    return out;
  }
  const good = {
    status: 200,
    body: { ok: true, at: NOW, installed: true, week: { pct: 87, resets: NOW + 2 * 86400e3 }, five: { pct: 34, resets: NOW + 3 * 3600e3 }, counts: { waiting: 1, busy: 2, idle: 0 } },
  };
  const down = () => new Error("timeout");

  let r = await run({ family: "accessoryRectangular", net: (u) => (u.startsWith("http://192") ? down() : good) });
  assert.deepEqual(r.requests, ["http://192.168.1.5:7788/api/widget", "https://192.168.1.5:7789/api/widget"]);
  assert.ok(r.widget, "Script.setWidget");
  assert.equal(r.widget.url, "https://192.168.1.5:7789/?open=claude");
  assert.ok(r.texts.includes("Tydzień 87%"), r.texts.join(" | "));
  assert.ok(r.texts.includes("za 2 dni"));
  assert.ok(r.texts.includes("5 godz. 34% · 1 czeka · 2 w toku"), r.texts.join(" | "));

  r = await run({ family: "accessoryCircular", param: "5h", net: () => good });
  assert.equal(r.requests[0], "https://192.168.1.5:7789/api/widget");
  assert.ok(r.texts.includes("[ring] 34") && r.texts.includes("[ring] 5H"), r.texts.join(" | "));

  r = await run({ family: "accessoryInline", net: () => good });
  assert.deepEqual(r.texts, ["Claude 87% · 1 czeka"]);

  r = await run({ family: "small", net: () => good });
  for (const t of ["Claude", "1 czeka", "Tydzień", "87%", "5 godzin", "34%", "odnowienie za 2 dni", "odnowienie za 3 godz."]) assert.ok(r.texts.includes(t), `${t}: ${r.texts.join(" | ")}`);

  r = await run({ family: "accessoryRectangular", net: down });
  assert.equal(r.requests.length, 3);
  assert.ok(r.texts.some((t) => /^stan z \d{1,2}:\d\d · 5 godz\. 34%/.test(t)), r.texts.join(" | "));

  r = await run({ family: "accessoryRectangular", net: () => ({ status: 401, body: { ok: false, error: "x" } }) });
  assert.ok(r.texts.some((t) => /Klucz jest nieaktualny/.test(t)), r.texts.join(" | "));

  files.clear();
  r = await run({ family: null, net: down });
  assert.equal(r.widget, null);
  assert.equal(r.presented, true);
  assert.ok(r.texts.some((t) => /Brak połączenia z Deckly/.test(t)));
});

test("siatka: kafelki na swoich miejscach (dziury, zamiana, większy kafelek, węższy ekran, nowe na końcu)", async () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "../public/js/placement.js"), "utf8");
  const { placeItems, rowsOf, readingOrder } = await import(`data:text/javascript,${encodeURIComponent(src)}`);
  const pos = (m) => Object.fromEntries([...m].map(([id, p]) => [id, [p.x, p.y]]));
  const one = (id, x, y) => ({ id, w: 1, h: 1, at: x === undefined ? undefined : [x, y] });

  const items = [one("a", 0, 0), one("b", 3, 0), one("c", 1, 1), one("new"), one("+add")];
  assert.deepEqual(pos(placeItems(items, 6)), { a: [0, 0], b: [3, 0], c: [1, 1], new: [2, 1], "+add": [3, 1] });

  const base = [one("a", 0, 0), one("b", 3, 0), one("c", 1, 1)];
  assert.deepEqual(pos(placeItems(base, 6, { pin: { id: "a", at: [3, 0] }, swap: { x: 0, y: 0, w: 1, h: 1 } })), { a: [3, 0], b: [0, 0], c: [1, 1] });
  const moved = placeItems(base, 6, { pin: { id: "a", at: [5, 2] }, swap: { x: 0, y: 0, w: 1, h: 1 } });
  assert.deepEqual(pos(moved), { a: [5, 2], b: [3, 0], c: [1, 1] });
  assert.equal(rowsOf(moved), 3);
  assert.deepEqual(readingOrder(moved), ["b", "c", "a"]);

  const big = [{ id: "A", w: 2, h: 2, at: [0, 0] }, one("B", 2, 0), one("C", 3, 1)];
  assert.deepEqual(pos(placeItems(big, 6, { pin: { id: "A", at: [2, 0] }, swap: { x: 0, y: 0, w: 2, h: 2 } })), { A: [2, 0], B: [0, 0], C: [1, 1] });

  const grow = [{ id: "a", w: 2, h: 1, at: [0, 0] }, one("b", 1, 0), one("c", 2, 0)];
  assert.deepEqual(pos(placeItems(grow, 6, { pin: { id: "a", at: [0, 0] } })), { a: [0, 0], c: [2, 0], b: [3, 0] });

  assert.deepEqual(pos(placeItems([one("x", 5, 0), one("y", 1, 0)], 4)), { y: [1, 0], x: [3, 0] });
  assert.deepEqual(pos(placeItems([one("x", 5, 0), one("y", 3, 0)], 4)), { y: [3, 0], x: [0, 1] });
  const wide = placeItems([{ id: "w", w: 9, h: 1, at: [0, 0] }, one("d1", 0, 1), one("d2", 0, 1)], 4);
  assert.deepEqual(pos(wide), { w: [0, 0], d1: [0, 1], d2: [1, 1] });
  assert.equal(wide.get("w").w, 4);

  let seed = 7;
  const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n);
  for (let round = 0; round < 200; round++) {
    const cols = 4 + rnd(5);
    const list = Array.from({ length: 3 + rnd(12) }, (_, i) => ({ id: `t${i}`, w: 1 + rnd(3), h: 1 + rnd(2), at: rnd(5) ? [rnd(cols + 2), rnd(6)] : undefined }));
    const pin = rnd(2) ? { id: "t0", at: [rnd(cols), rnd(5)] } : null;
    const layout = placeItems(list, cols, { pin, swap: pin ? { x: 0, y: 0, w: 2, h: 2 } : null });
    assert.equal(layout.size, list.length);
    const seen = new Set();
    for (const p of layout.values()) {
      assert.ok(p.x >= 0 && p.x + p.w <= cols, "w granicach kolumn");
      for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) {
        assert.ok(!seen.has(`${x},${y}`), "pole zajęte dwa razy");
        seen.add(`${x},${y}`);
      }
    }
  }

  const cfg = structuredClone(defaults);
  const btns = cfg.pages[0].buttons;
  btns[0].at = [2, 1];
  if (btns[1]) btns[1].at = [99, 1];
  if (btns[2]) btns[2].at = [1.5, 0];
  const out = validateConfig(cfg).pages[0].buttons;
  assert.deepEqual(out[0].at, [2, 1]);
  if (btns[1]) assert.equal(out[1].at, undefined);
  if (btns[2]) assert.equal(out[2].at, undefined);
});

function configIn(files) {
  const fs = require("fs");
  const path = require("path");
  const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "deckly-config-"));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  const file = require.resolve("../lib/config");
  const cached = require.cache[file];
  const before = process.env.DECK_CONFIG;
  process.env.DECK_CONFIG = path.join(dir, "config.json");
  delete require.cache[file];
  const store = require("../lib/config");
  require.cache[file] = cached;
  if (before === undefined) delete process.env.DECK_CONFIG;
  else process.env.DECK_CONFIG = before;
  return {
    store,
    read: (name) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8").replace(/^\uFEFF/, "")),
    names: () => fs.readdirSync(dir).sort(),
    remove: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

const savedConfig = (name) => JSON.stringify({ version: 2, settings: { name, pinHash: "aa", pinSalt: "bb" }, pages: [{ id: "p1", name: "Dom", buttons: [] }], schedules: [] });

test("uszkodzony plik ustawień wraca z kopii razem z PIN-em, a kopia zostaje dobra", () => {
  const good = savedConfig("Salon");
  for (const broken of [good.slice(0, 60), "", "null", "[]", "{}", "\0".repeat(200)]) {
    const box = configIn({ "config.json": broken, "config.bak.json": good });
    try {
      const cfg = box.store.load();
      assert.equal(cfg.settings.name, "Salon", JSON.stringify(broken.slice(0, 10)));
      assert.equal(cfg.settings.pinHash, "aa");
      assert.equal(box.store.recovery().from, "backup");
      assert.ok(box.store.recovery().at > 0);
      assert.equal(box.read("config.json").settings.name, "Salon");
      assert.equal(box.read("config.bak.json").settings.name, "Salon");
      assert.equal(box.names().filter((n) => n.includes("uszkodzony")).length, 1);
      box.store.write({ ...cfg, settings: { ...cfg.settings, name: "Biuro" } });
      assert.equal(box.read("config.bak.json").settings.name, "Salon");
    } finally {
      box.remove();
    }
  }
});

test("po zmianie PIN-u kopia ustawień od razu ma nowy PIN", () => {
  const box = configIn({ "config.json": savedConfig("Dom") });
  try {
    const cfg = box.store.load();
    const next = { ...cfg, settings: { ...cfg.settings, name: "Nowy", pinHash: "cc" } };
    box.store.write(next);
    assert.equal(box.read("config.bak.json").settings.pinHash, "cc");
    box.store.write({ ...next, settings: { ...next.settings, name: "Inny" } });
    assert.equal(box.read("config.bak.json").settings.name, "Nowy");
  } finally {
    box.remove();
  }
});

test("bez dobrej kopii ustawienia zaczynają się od nowa, a oba uszkodzone pliki zostają", () => {
  const box = configIn({ "config.json": "{", "config.bak.json": "null" });
  try {
    assert.ok(box.store.load().pages.length);
    assert.equal(box.store.recovery().from, "defaults");
    assert.equal(box.names().filter((n) => n.includes("uszkodzony")).length, 2);
  } finally {
    box.remove();
  }
});

test("gdy plik ustawień i jego kopia są uszkodzone, wracają strony z kopii z datą, ale bez PIN-u", () => {
  const box = configIn({ "config.json": savedConfig("Salon") });
  try {
    box.store.backups.save(box.store.load(), "manual");
    const fs = require("fs");
    fs.writeFileSync(box.store.CONFIG_PATH, "{");
    fs.writeFileSync(box.store.CONFIG_PATH.replace(".json", ".bak.json"), "null");
    const cfg = box.store.load();
    assert.equal(cfg.settings.name, "Salon");
    assert.equal(cfg.pages[0].name, "Dom");
    assert.equal(cfg.settings.pinHash, undefined);
    assert.equal(box.store.recovery().from, "dated");
    assert.equal(box.read("config.json").pages[0].name, "Dom");
  } finally {
    box.remove();
  }
});

test("kopie z datą: jedna dziennie, bez PIN-u, bez powtórek, najstarsze znikają", () => {
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const { Backups, KEEP } = require("../lib/backups");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-kopie-"));
  let clock = new Date(2026, 11, 1, 12).getTime();
  const copies = new Backups({ dir: path.join(root, "kopie"), write: (file, text) => fs.writeFileSync(file, text), now: () => clock });
  const cfg = (name, extra = {}) => ({ settings: { name, pinHash: "aa", pinSalt: "bb", guest: { pinHash: "cc" }, port: 1 }, pages: [{ id: "p", name: "P", buttons: [{ id: "b" }] }], schedules: [{ id: "s", ...extra }] });
  try {
    assert.deepEqual(copies.list(), []);
    assert.equal(copies.daily(cfg("A")).created, true);
    assert.equal(copies.daily(cfg("B")), null, "druga zmiana tego samego dnia");
    const [only] = copies.list();
    assert.deepEqual([only.kind, only.pages, only.buttons, only.schedules], ["day", 1, 1, 1]);
    assert.doesNotMatch(fs.readFileSync(path.join(copies.dir, `${only.id}.json`), "utf8"), /pin|"port"|guest/i);
    clock += 864e5;
    assert.equal(copies.daily(cfg("A", { lastRun: 5 })), null, "sam czas uruchomienia to nie zmiana");
    assert.equal(copies.save(cfg("A"), "manual").created, true);
    assert.equal(copies.save(cfg("A"), "manual").created, false);
    assert.equal(copies.save(cfg("C"), "manual").created, true, "ta sama milisekunda");
    for (let i = 0; i < KEEP.day + 5; i++) {
      clock += 864e5;
      assert.equal(copies.daily(cfg(`dzień ${i}`)).created, true);
    }
    const days = copies.list().filter((c) => c.kind === "day");
    assert.equal(days.length, KEEP.day);
    assert.equal(copies.read(days[0].id).data.settings.name, `dzień ${KEEP.day + 4}`);
    assert.equal(copies.list().filter((c) => c.kind === "manual").length, 2);
    fs.writeFileSync(path.join(copies.dir, `${clock + 1}-day.json`), "{ urwane");
    fs.writeFileSync(path.join(copies.dir, "obcy.json"), "{}");
    assert.equal(copies.list().length, KEEP.day + 2);
    assert.equal(copies.latest("day").id, days[0].id);
    for (const id of ["../config", "obcy", "", `${clock + 1}-day`]) assert.equal(copies.read(id), null, id);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("zapis nie nadpisuje dobrej kopii uszkodzonym plikiem, a brak pliku i znacznik BOM to nie uszkodzenie", () => {
  const fs = require("fs");
  const box = configIn({ "config.json": `\uFEFF${savedConfig("Notatnik")}` });
  try {
    const cfg = box.store.load();
    assert.equal(cfg.settings.name, "Notatnik");
    assert.equal(box.store.recovery(), null);
    box.store.write(cfg);
    fs.writeFileSync(box.store.CONFIG_PATH, "{ urwane");
    box.store.write(cfg);
    assert.equal(box.read("config.bak.json").settings.name, "Notatnik");
    assert.deepEqual(box.names(), ["config.bak.json", "config.json"]);
    fs.rmSync(box.store.CONFIG_PATH);
    box.store.load();
    assert.equal(box.store.recovery(), null);
  } finally {
    box.remove();
  }
});

test("dziwne wpisy w ustawieniach nie zatrzymują startu", () => {
  const cfg = { version: 2, settings: [], pages: [null, 7, { id: "p", name: "P", buttons: [null, { id: "b" }, "x"] }, { id: "q", name: "Q" }], schedules: ["x", { id: "s", buttons: ["b", null] }] };
  assert.equal(migrate(cfg), true);
  assert.deepEqual(cfg.pages, [{ id: "p", name: "P", buttons: [{ id: "b" }] }, { id: "q", name: "Q", buttons: [] }]);
  assert.deepEqual(cfg.schedules, [{ id: "s", buttons: ["b"] }]);
  assert.equal(migrate(cfg), false);
});

test("nazwa panelu może mieć tyle znaków, ile przyjmuje pole w Ustawieniach", () => {
  const { LIMITS } = require("../lib/validate");
  const cfg = { ...structuredClone(defaults), settings: {} };
  cfg.settings.name = "x".repeat(LIMITS.panelName);
  assert.equal(validateConfig(cfg, cfg).settings.name.length, LIMITS.panelName);
  cfg.settings.name += "x";
  assert.throws(() => validateConfig(cfg, cfg));
});

test("szukanie nieznanych nazw widzi brak importu, a nie myli się na zasięgach", () => {
  const { spawnSync } = require("child_process");
  const path = require("path");
  const code = `
    const { undefinedNames } = require(${JSON.stringify(path.join(__dirname, "..", "scripts", "undefined-names.js"))});
    const names = (source) => undefinedNames(source, { panel: true }).map((x) => x.name);
    console.log(JSON.stringify([
      names('import { a } from "./a.js"; export const f = (d) => a(d) + isoDay(d);'),
      names('const { x: y, ...rest } = window; for (const [k, v] of Object.entries(rest)) { let z = k; y(z, v); } label: for (;;) break label;'),
      names('export function g({ q = 1 } = {}) { try { var late = q; } catch { } return typeof missing === "undefined" ? late : arguments.length; }'),
      names('{ const inner = 1; } export const out = inner;'),
      names('import { a as b } from "./a.js"; export { b as c }; class K { #p = 1; m() { return { key: this.#p }.key; } } new K();'),
    ]));
  `;
  const run = spawnSync(process.execPath, ["--expose-internals", "--no-warnings", "-e", code], { encoding: "utf8", windowsHide: true });
  assert.deepEqual(JSON.parse(run.stdout || "null"), [["isoDay"], [], [], ["inner"], []], run.stderr);
});

test("limity configu w panelu zgadzają się z serwerem", () => {
  const { LIMITS } = require("../lib/validate");
  const src = require("fs").readFileSync(require("path").join(__dirname, "..", "public", "js", "action-types.js"), "utf8");
  const m = src.match(/export const LIMITS = (\{[^}]*\});/);
  assert.ok(m, "LIMITS w action-types.js");
  const front = Function(`return (${m[1]})`)();
  const shared = Object.keys(front).filter((k) => k in LIMITS);
  assert.ok(shared.length >= 5);
  for (const k of shared) assert.equal(front[k], LIMITS[k], k);
});

test("ikony z ruchem pojedynczych części nie są scalane w jedną ścieżkę", () => {
  const fs = require("fs");
  const path = require("path");
  const root = path.join(__dirname, "..", "public");
  const utils = fs.readFileSync(path.join(root, "js", "utils.js"), "utf8");
  const m = utils.match(/export const KEEP_PARTS = new Set\((\[[^\]]*\])\)/);
  assert.ok(m, "KEEP_PARTS w utils.js");
  const keep = new Set(JSON.parse(m[1]));
  const css = fs.readFileSync(path.join(root, "css", "fx.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const animated = new Set();
  for (const rule of css.matchAll(/([^{}]+)\{/g)) {
    for (const sel of rule[1].split(/,(?![^(]*\))/)) {
      if (!/[\])]\s*>/.test(sel)) continue;
      for (const n of sel.matchAll(/data-i="([^"]+)"/g)) animated.add(n[1]);
    }
  }
  assert.ok(animated.size >= 10, "selektory części w fx.css");
  for (const n of animated) assert.ok(keep.has(n), `${n}: fx.css porusza części, dopisz do KEEP_PARTS`);
});

test("animowane cyfry licznika stoją obok siebie także w siatce", () => {
  const css = require("fs").readFileSync(require("path").join(__dirname, "..", "public", "css", "components.css"), "utf8");
  const rule = css.match(/^\.roll \{([^}]*)\}/m);
  assert.ok(rule, ".roll w components.css");
  assert.match(rule[1], /grid-auto-flow:\s*column/);
});

test("nieudany zapis ustawień w harmonogramie i po kliknięciu w menu ikony nie wyłącza serwera", (t) => {
  const { createScheduler } = require("../lib/scheduler");
  const { Host } = require("../lib/host");
  t.mock.timers.enable({ apis: ["setInterval"] });
  const minuteAgo = new Date(Date.now() - 60_000);
  const p2 = (n) => String(n).padStart(2, "0");
  const at = `${minuteAgo.getFullYear()}-${p2(minuteAgo.getMonth() + 1)}-${p2(minuteAgo.getDate())}T${p2(minuteAgo.getHours())}:${p2(minuteAgo.getMinutes())}`;
  const config = { schedules: [{ id: "s1", name: "Raz", enabled: true, when: { mode: "once", at }, buttons: [] }] };
  const ran = [];
  const logs = [];
  const sched = createScheduler({
    getConfig: () => config,
    onUpdate: () => {
      throw new Error("brak miejsca na dysku");
    },
    runSchedule: (s) => ran.push(s.id),
    log: (m) => logs.push(m),
  });
  sched.start();
  assert.doesNotThrow(() => t.mock.timers.tick(5000));
  sched.stop();
  assert.deepEqual(ran, ["s1"], "automatyzacja i tak się wykonuje");
  assert.match(logs.join("\n"), /brak miejsca na dysku/);

  const host = new Host({ pipe: "\\\\.\\pipe\\deck-test", token: "0123456789abcdef" });
  const clicks = [];
  host.on("click", ({ id }) => {
    clicks.push(id);
    throw new Error("brak miejsca na dysku");
  });
  const quiet = t.mock.method(console, "error", () => {});
  assert.doesNotThrow(() => host.handle(JSON.stringify({ t: "click", id: "tbpeek" })));
  assert.doesNotThrow(() => host.handle(JSON.stringify({ t: "click", id: "tbclaude" })));
  assert.deepEqual(clicks, ["tbpeek", "tbclaude"], "kolejne kliknięcia dalej działają");
  assert.equal(quiet.mock.callCount(), 2, "błąd trafia do logu");
});

test("touchpad: ruchy sklejane przy zajętym workerze, zakresy, klawisze przez execute", async () => {
  const { createTouchpad } = require("../lib/touchpad");
  const { mouseOn } = require("../lib/platform/windows");
  const scripts = [];
  let release;
  const input = { run: (script) => (scripts.push(script), new Promise((r) => (release = r))) };
  const acts = [];
  const handle = createTouchpad({ mouse: mouseOn(input), execute: (a) => (acts.push(a), Promise.resolve()) });
  const ws = { inputLimiter: { take: () => true } };
  handle(ws, { k: "move", dx: 10, dy: -5 });
  handle(ws, { k: "move", dx: 3, dy: 4 });
  handle(ws, { k: "move", dx: 99999, dy: 2 });
  handle(ws, { k: "click", b: 7, n: 5 });
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0], "[Deck.Mouse]::Move(10,-5)");
  release();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(scripts[1], "[Deck.Mouse]::Move(1503,6);[Deck.Mouse]::Click(0,1)");
  handle(ws, { k: "key", combo: ["ctrl", "c", "a", "b", "d", "e", "f"] });
  handle(ws, { k: "text", text: "x".repeat(501) });
  handle(ws, { k: "text", text: "zażółć" });
  assert.deepEqual(acts, [{ type: "hotkey", combo: ["ctrl", "c", "a", "b", "d"] }, { type: "text", text: "zażółć" }]);
  const before = scripts.length;
  createTouchpad({ mouse: mouseOn(input), execute: () => Promise.resolve() })({ inputLimiter: { take: () => false } }, { k: "move", dx: 1, dy: 1 });
  assert.equal(scripts.length, before);
});

test("touchpad: wciśnięty przycisk myszy puszcza się po zerwaniu połączenia i mimo limitu", async () => {
  const { createTouchpad } = require("../lib/touchpad");
  const runs = [];
  const handle = createTouchpad({ mouse: { run: (ops) => (runs.push(...ops), Promise.resolve()), warm: () => Promise.resolve() }, execute: () => Promise.resolve() });
  const tick = async () => {
    for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
  };
  let open = true;
  const ws = { inputLimiter: { take: () => open } };
  handle(ws, { k: "down", b: 0 });
  handle(ws, { k: "down", b: 2 });
  await tick();
  open = false;
  handle(ws, { k: "move", dx: 5, dy: 5 });
  handle(ws, { k: "up", b: 2 });
  handle(ws, { k: "up", b: 1 });
  await tick();
  assert.deepEqual(runs, [{ k: "btn", b: 0, down: true }, { k: "btn", b: 2, down: true }, { k: "btn", b: 2, down: false }], "puszczenie wciśniętego przechodzi przez limit, reszta nie");
  handle.release(ws);
  await tick();
  assert.deepEqual(runs.slice(3), [{ k: "btn", b: 0, down: false }], "zamknięte połączenie puszcza to, co zostało wciśnięte");
  handle.release(ws);
  handle.release({ inputLimiter: { take: () => true } });
  await tick();
  assert.equal(runs.length, 4, "drugi raz i obce połączenie nic nie robią");
});

test("gość widzi tylko swoje przyciski, bez wyników i danych administratora", () => {
  let asked = 0;
  const mine = () => (asked++, new Set(["g1"]));
  assert.equal(sec.guestMessage({ type: "executed", entry: { buttonId: "a1", ok: true } }, mine), null);
  assert.deepEqual(sec.guestMessage({ type: "executed", entry: { buttonId: "g1", ok: false, error: "C:\\tajne", result: "wyjście" } }, mine), { type: "executed", entry: { buttonId: "g1", ok: false } });
  assert.deepEqual(sec.guestMessage({ type: "running", ids: ["a1", "g1"] }, mine), { type: "running", ids: ["g1"] });
  assert.equal(sec.guestMessage({ type: "progress", buttonId: "a1", step: 1 }, mine), null);
  for (const type of ["config", "clients", "focus", "presets", "services", "notify", "claude", "bar-agent", "history-cleared"]) assert.equal(sec.guestMessage({ type }, mine), null, type);
  const before = asked;
  assert.deepEqual(sec.guestMessage({ type: "volume", level: 30 }, mine), { type: "volume", level: 30 });
  assert.equal(asked, before, "lista przycisków liczona tylko, gdy potrzebna");
});

test("adresy w sieci: domowe Wi-Fi najpierw, wirtualne karty na końcu albo wcale", () => {
  const { lanAddresses } = require("../lib/sysinfo");
  const nets = {
    "vEthernet (WSL)": [{ family: "IPv4", address: "172.20.0.1", internal: false }],
    "Połączenie lokalne": [{ family: "IPv4", address: "10.8.0.2", internal: false }],
    "Wi-Fi": [{ family: "IPv4", address: "192.168.1.20", internal: false }, { family: "IPv6", address: "fe80::1", internal: false }],
    Loopback: [{ family: "IPv4", address: "127.0.0.1", internal: true }],
    APIPA: [{ family: "IPv4", address: "169.254.3.4", internal: false }],
  };
  assert.deepEqual(lanAddresses({ nets }), ["192.168.1.20", "10.8.0.2", "172.20.0.1"]);
  assert.deepEqual(lanAddresses({ nets, withVirtual: false }), ["192.168.1.20", "10.8.0.2"]);
  assert.deepEqual(lanAddresses({ nets: { "vEthernet (WSL)": nets["vEthernet (WSL)"] }, withVirtual: false }), ["172.20.0.1"]);
});

test("bezpieczny adres: adresy tylko prywatne, nazwa komputera jako .local", () => {
  const { SecureServer } = require("../lib/secure-server");
  const s = new SecureServer({ dir: "x", port: 7789, app: null, wss: { clients: new Set() }, hostname: "PC Suri_1", addresses: () => ["192.168.1.20", "8.8.8.8", "10.0.0.5"] });
  assert.deepEqual(s.urls(), ["https://pcsuri1.local:7789", "https://192.168.1.20:7789", "https://10.0.0.5:7789"]);
  assert.equal(s.listening, false);
  assert.equal(s.fingerprint, "");
  s.stop();
});

test("Claude: limity z konta tylko za zgodą (settings.claude.account), bez niej token nie jest czytany", async () => {
  const { ClaudeAgents } = require("../lib/claude");
  let calls = 0;
  const account = {
    state: "ok",
    refresh: async () => (calls++, false),
    view: () => ({ plan: "Max", five: { pct: 10, resets: 0 }, week: { pct: 20, resets: 0 }, at: 1 }),
  };
  let on = false;
  const ca = new ClaudeAgents({ exe: "claude.exe", run: async () => "[]", account, tokens: null, bg: null, accountOn: () => on });
  ca.extras();
  await new Promise((r) => setImmediate(r));
  assert.equal(calls, 0, "bez zgody nie ma odczytu z konta");
  assert.equal(ca.snapshot().account, "off");
  assert.equal(ca.snapshot().usage, null);
  on = true;
  ca.extras();
  await new Promise((r) => setImmediate(r));
  assert.equal(calls, 1);
  assert.equal(ca.snapshot().account, "ok");
  assert.equal(ca.snapshot().usage.source, "account");

  const base = { pages: [{ id: "p1", name: "A", buttons: [] }] };
  assert.deepEqual(validateConfig({ ...base, settings: { claude: { notify: false, account: true } } }, {}).settings.claude, { notify: false, account: true });
  assert.equal(validateConfig({ ...base, settings: { claude: { account: "tak" } } }, {}).settings.claude.account, false);
});

test("profile urządzeń: identyfikator z protokołu, nazwy, zapis i walidacja", () => {
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const { DeviceStore, parseHello } = require("../lib/devices");
  assert.deepEqual(parseHello("deck.v2, pin.MTIz, dev.dabcdefghij12.phone.app"), { id: "dabcdefghij12", kind: "phone", mode: "app" });
  assert.deepEqual(parseHello("deck.v2, dev.dabcdefghij12.toster.x"), { id: "dabcdefghij12", kind: "desktop", mode: "browser" });
  assert.equal(parseHello("deck.v2, dev.../../etc.phone"), null);
  assert.equal(parseHello("deck.v2, dev.dABC.phone"), null);
  assert.equal(parseHello("deck.v2"), null);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-dev-"));
  let now = 1000;
  const store = new DeviceStore({ dir, now: () => now });
  const ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
  const a = store.touch({ id: "daaaaaaaaaa1", kind: "phone", mode: "browser" }, { ua });
  assert.equal(a.created, true);
  assert.equal(a.device.name, "iPhone");
  assert.equal(store.touch({ id: "daaaaaaaaaa2", kind: "phone", mode: "browser" }, { ua }).device.name, "iPhone 2");
  assert.equal(store.touch({ id: "daaaaaaaaaa3", kind: "tablet", mode: "app" }, { ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" }).device.name, "iPad (aplikacja)");
  assert.equal(store.touch({ id: "daaaaaaaaaa4", kind: "desktop", mode: "window" }, { ua: "Windows", local: true }).device.name, "Okno Deckly");
  assert.equal(store.touch({ id: "daaaaaaaaaa1", kind: "phone", mode: "browser" }, { ua }).created, false);

  const ids = { pageIds: new Set(["p1", "p2"]), buttonIds: new Set(["b1", "b2"]) };
  const d = store.update("daaaaaaaaaa1", {
    name: "  Telefon <b>Piotra</b>  ",
    prefs: { theme: "light", cols: 6, labels: false, accent: "neon", density: 5, evil: "x", constructor: "y" },
    pages: { hidden: ["p1", "p1", "../x"], order: ["p2", "p1"], start: "p9" },
    hidden: ["b1", "b1", "b9", "bad id", 5],
  }, ids);
  assert.equal(d.name, "Telefon bPiotra/b");
  assert.deepEqual(d.prefs, { theme: "light", cols: 6, labels: false });
  assert.deepEqual(d.pages, { hidden: ["p1"], order: ["p2", "p1"], start: "" });
  assert.deepEqual(d.hidden, ["b1"]);
  assert.deepEqual(store.update("daaaaaaaaaa1", { pages: { hidden: ["p1", "p2"] } }, ids).pages.hidden, ["p1"]);
  assert.deepEqual(store.update("daaaaaaaaaa1", { prefs: { theme: null, cols: 7 } }, ids).prefs, { cols: 6, labels: false });
  assert.equal(store.update("daaaaaaaaaa1", { pages: { order: [] } }, ids).pages.order, null);
  assert.equal(store.update("dnieznane0000", { name: "x" }, ids), null);

  const fresh = new DeviceStore({ dir, now: () => now });
  assert.equal(fresh.get("daaaaaaaaaa1").name, "Telefon bPiotra/b");
  assert.deepEqual(fresh.get("daaaaaaaaaa1").hidden, ["b1"]);
  const reset = fresh.update("daaaaaaaaaa1", { reset: true, prefs: { theme: "dark" } }, ids);
  assert.deepEqual([reset.prefs, reset.pages, reset.hidden], [{ theme: "dark" }, { hidden: [], order: null, start: "" }, []]);
  assert.equal(fresh.remove("daaaaaaaaaa2"), true);
  assert.equal(fresh.remove("daaaaaaaaaa2"), false);
  const v = fresh.view(fresh.get("daaaaaaaaaa1"), true);
  v.hidden.push("b2");
  assert.deepEqual(fresh.get("daaaaaaaaaa1").hidden, []);

  for (let i = 0; i < 45; i++) {
    now += 10;
    fresh.touch({ id: `dzz${String(i).padStart(9, "0")}`, kind: "phone", mode: "browser" }, { ua, ip: `10.0.0.${i}` });
  }
  assert.equal(fresh.list.length, 40);
  assert.equal(fresh.get("dzz000000044").kind, "phone");
  fresh.flush();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("profile urządzeń: jeden telefon to jeden wpis, także z innego adresu i z aplikacji", () => {
  const { DeviceStore, parseHello } = require("../lib/devices");
  let now = 1000;
  const store = new DeviceStore({ now: () => (now += 1000) });
  const ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
  const connect = (id, { ip = "192.168.1.30", screen = "390x844", mode = "browser", ...rest } = {}) => store.touch(parseHello(`deck.v2, dev.${id}.phone.${mode}${screen && `.${screen}`}`), { ua, ip, ...rest }).device;
  const names = () => store.list.map((d) => store.view(d).name);
  const look = { theme: "dark", cols: 0 };

  for (const id of ["dold00000001", "dold00000002", "dold00000003"]) connect(id, { screen: "", ip: "" });
  for (const d of store.list) store.update(d.id, { prefs: look });
  store.update("dold00000002", { prefs: { theme: "light" } });
  assert.deepEqual(names(), ["iPhone", "iPhone 2", "iPhone 3"]);

  connect("dold00000003");
  assert.equal(store.tidy("dold00000003", new Set(["dold00000001"])), false);
  assert.equal(store.tidy("dold00000003"), true);
  assert.deepEqual(store.list.map((d) => d.id), ["dold00000002", "dold00000003"]);
  assert.deepEqual(names(), ["iPhone 2", "iPhone"]);

  const app = connect("dnew00000001", { mode: "app" });
  assert.deepEqual([app.id, app.name, store.list.length], ["dold00000003", "iPhone", 2]);
  assert.equal(Object.hasOwn(store.view(app), "ip"), false);

  assert.equal(connect("dnew00000002", { screen: "430x932" }).id, "dnew00000002");
  assert.equal(connect("dnew00000003", { ip: "192.168.1.31" }).id, "dnew00000003");
  assert.equal(connect("dnew00000004", { guest: true }).id, "dnew00000004");
  store.update("dold00000003", { name: "Telefon Ani" });
  assert.equal(connect("dnew00000005").name, "Telefon Ani");
  assert.equal(parseHello("deck.v2, dev.dabcdefghij12.phone.app.<b>").screen, undefined);
});

test("profile urządzeń: gość nie zapełni listy ani nie wypchnie profili administratora", () => {
  const { DeviceStore } = require("../lib/devices");
  let now = 1000;
  const store = new DeviceStore({ now: () => now });
  const ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
  const hello = (n) => ({ id: `dg${String(n).padStart(10, "0")}`, kind: "phone", mode: "browser" });
  const ids = { pageIds: new Set(["p1", "p2"]), buttonIds: new Set(["b1"]) };

  for (let i = 0; i < 6; i++) assert.ok(store.touch(hello(i), { ua, ip: "10.0.0.9" }));
  assert.equal(store.touch(hello(6), { ua, ip: "10.0.0.9" }), null);
  now += 11 * 60e3;
  assert.ok(store.touch(hello(6), { ua, ip: "10.0.0.9" }));

  const admin = new DeviceStore({ now: () => now });
  for (let i = 0; i < 40; i++) {
    now += 1;
    admin.touch({ id: `da${String(i).padStart(10, "0")}`, kind: "desktop", mode: "browser" }, { ua: "Windows", ip: `10.1.0.${i}` });
    admin.update(`da${String(i).padStart(10, "0")}`, { hidden: ["b1"] }, ids);
  }
  assert.equal(admin.touch(hello(100), { ua, guest: true, ip: "10.2.0.1" }), null);
  assert.equal(admin.list.length, 40);
  assert.ok(admin.list.every((d) => d.id.startsWith("da")));

  const g = new DeviceStore({ now: () => now });
  for (let i = 0; i < 8; i++) assert.ok(g.touch(hello(200 + i), { ua, guest: true, ip: `10.3.0.${i}` }));
  const online = new Set(g.list.map((d) => d.id));
  assert.equal(g.touch(hello(300), { ua, guest: true, online, ip: "10.3.1.1" }), null);
  online.delete(hello(203).id);
  const made = g.touch(hello(301), { ua, guest: true, online, ip: "10.3.1.2" });
  assert.equal(made.device.guest, true);
  assert.equal(g.get(hello(203).id), null);
  assert.equal(g.list.filter((d) => d.guest).length, 8);

  g.touch({ id: "dadmin0000001", kind: "desktop", mode: "window" }, { ua: "Windows", ip: "10.4.0.1" });
  g.touch({ id: "dadmin0000001", kind: "phone", mode: "app" }, { ua, guest: true });
  assert.equal(g.get("dadmin0000001").kind, "desktop");
  assert.equal(g.view(g.get("dadmin0000001")).guest, false);
});

test("profile urządzeń: panel synchronizuje te same ustawienia, które serwer przyjmuje", () => {
  const fs = require("fs");
  const path = require("path");
  const { PREFS } = require("../lib/devices");
  const src = fs.readFileSync(path.join(__dirname, "..", "public", "js", "state.js"), "utf8");
  const keys = JSON.parse(src.match(/export const SYNC_KEYS = (\[[^\]]+\])/)[1]);
  assert.deepEqual([...keys].sort(), Object.keys(PREFS).sort());
  const settings = fs.readFileSync(path.join(__dirname, "..", "public", "js", "settings.js"), "utf8");
  const accents = [...settings.matchAll(/\{ value: "(\w+)", label: tr\("[^"]+"\), c1:/g)].map((m) => m[1]);
  assert.deepEqual(accents.sort(), [...PREFS.accent].sort());
  const look = settings.slice(settings.indexOf("export function lookSections("), settings.indexOf("async function unifyIcons("));
  assert.equal(look.split("state.prefs").length - 1, 1, "wygląd innego urządzenia czyta tylko przez get()");
});

test("wszystkie pliki JS mają poprawną składnię, znane nazwy, a importy panelu prowadzą do istniejących eksportów", () => {
  const path = require("path");
  const { spawnSync } = require("child_process");
  const script = path.join(__dirname, "..", "scripts", "check-modules.js");
  const run = spawnSync(process.execPath, ["--experimental-vm-modules", "--expose-internals", "--no-warnings", script], { encoding: "utf8", windowsHide: true });
  assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
});

test("zapis ze starej wersji układu nie kasuje zmian z innego urządzenia", async () => {
  const path = require("path");
  const { withServer } = require("../scripts/smoke");
  await withServer({ dir: path.join(__dirname, "..") }, async ({ base }) => {
    const call = async (method, body, rev) => {
      const r = await fetch(`${base}/api/config`, { method, headers: { "content-type": "application/json", ...(rev ? { "x-config-rev": rev } : {}) }, body: body && JSON.stringify(body) });
      return { status: r.status, ...(await r.json()) };
    };
    const first = await call("GET");
    assert.match(first.rev, /^[0-9a-f]{16}$/);
    const renamed = (name) => ({ ...first.config, pages: first.config.pages.map((p, i) => (i ? p : { ...p, name })) });
    const pc = await call("PUT", renamed("Z komputera"), first.rev);
    assert.equal(pc.status, 200);
    assert.notEqual(pc.rev, first.rev);
    const phone = await call("PUT", renamed("Z telefonu"), first.rev);
    assert.equal(phone.status, 409);
    assert.equal(phone.config.pages[0].name, "Z komputera");
    assert.equal(phone.rev, pc.rev);
    const again = await call("PUT", renamed("Z komputera"), first.rev);
    assert.equal(again.status, 200, "powtórka tego samego zapisu po zerwanej odpowiedzi");
    assert.equal((await call("PUT", renamed("Bez numeru"))).status, 409);
    const now = await call("GET");
    assert.equal(now.config.pages[0].name, "Z komputera");
    assert.equal(now.rev, pc.rev);
  });
});

test("przywrócenie kopii wraca strony, zostawia PIN i najpierw zapisuje obecny panel", async () => {
  const path = require("path");
  const { withServer } = require("../scripts/smoke");
  await withServer({ dir: path.join(__dirname, "..") }, async ({ base }) => {
    let pin = "";
    const call = async (method, url, body, rev) => {
      const r = await fetch(`${base}/api${url}`, { method, headers: { "content-type": "application/json", ...(pin && { "x-pin": pin }), ...(rev && { "x-config-rev": rev }) }, body: body && JSON.stringify(body) });
      return { status: r.status, ...(await r.json()) };
    };
    const names = (res) => res.config.pages.map((p) => p.name);
    const first = await call("GET", "/config");
    assert.deepEqual((await call("GET", "/backups")).backups, []);
    const file = await call("GET", "/export");
    const only = { ...first.config, pages: [{ ...first.config.pages[0], name: "Tylko ta" }], schedules: [] };
    const cut = await call("PUT", "/config", only, first.rev);
    assert.deepEqual(names(cut), ["Tylko ta"]);
    const [day] = (await call("GET", "/backups")).backups;
    assert.deepEqual([day.kind, day.pages], ["day", first.config.pages.length]);
    assert.deepEqual(Object.keys(day).sort(), ["at", "buttons", "id", "kind", "pages", "schedules"]);

    await call("POST", "/pin", { pin: "4321" });
    pin = "4321";
    assert.equal((await call("POST", "/backups/restore", { id: day.id }, first.rev)).status, 409, "stara wersja układu");
    assert.equal((await call("POST", "/backups/restore", { id: "../config" }, cut.rev)).status, 404);
    assert.equal((await call("POST", "/backups/restore", {}, cut.rev)).status, 404);
    assert.equal((await call("POST", "/backups/restore", { data: { pages: [] } }, cut.rev)).status, 400);
    assert.deepEqual(names(await call("GET", "/config")), ["Tylko ta"]);

    const back = await call("POST", "/backups/restore", { id: day.id }, cut.rev);
    assert.equal(back.status, 200);
    assert.deepEqual(names(back), names(first));
    assert.equal(back.config.schedules.length, first.config.schedules.length);
    assert.equal(back.config.settings.pinSet, true);
    const list = (await call("GET", "/backups")).backups;
    assert.deepEqual(list.map((b) => b.kind), ["before", "day"]);
    const undone = await call("POST", "/backups/restore", { id: list[0].id }, back.rev);
    assert.deepEqual(names(undone), ["Tylko ta"]);
    const imported = await call("POST", "/backups/restore", { data: { settings: file.settings, pages: file.pages, schedules: file.schedules } }, undone.rev);
    assert.deepEqual(names(imported), names(first));

    const made = await call("POST", "/backups", {});
    assert.deepEqual([made.created, made.backups[0].kind], [true, "manual"]);
    assert.equal((await call("POST", "/backups", {})).created, false);
    await call("POST", "/guest", { pin: "5555", pages: [first.config.pages[0].id] });
    pin = "5555";
    assert.equal((await call("GET", "/backups")).status, 403);
    assert.equal((await call("POST", "/backups/restore", { id: day.id }, imported.rev)).status, 403);
    pin = "";
    assert.equal((await call("GET", "/backups")).status, 401);
  });
});

test("gość nie widzi programów na komputerze ani wyników akcji", async () => {
  const path = require("path");
  const { withServer } = require("../scripts/smoke");
  await withServer({ dir: path.join(__dirname, "..") }, async ({ base }) => {
    const call = async (method, url, { body, pin, rev } = {}) => {
      const r = await fetch(`${base}${url}`, { method, headers: { "content-type": "application/json", ...(pin ? { "x-pin": pin } : {}), ...(rev ? { "x-config-rev": rev } : {}) }, body: body && JSON.stringify(body) });
      return { status: r.status, ...(await r.json()) };
    };
    assert.equal((await call("POST", "/api/pin", { body: { pin: "1234" } })).status, 200);
    const cur = await call("GET", "/api/config", { pin: "1234" });
    const page = cur.config.pages[0];
    const button = { id: "gtimer", label: "Herbata", action: { type: "timer", minutes: 1, label: "Herbata" } };
    const pages = [{ ...page, buttons: [...page.buttons, button] }, ...cur.config.pages.slice(1)];
    const saved = await call("PUT", "/api/config", { pin: "1234", rev: cur.rev, body: { ...cur.config, pages } });
    assert.equal(saved.status, 200, saved.error);
    assert.equal((await call("POST", "/api/guest", { pin: "1234", body: { pin: "5555", pages: [page.id] } })).status, 200);
    const admin = await call("GET", "/api/live", { pin: "1234" });
    assert.ok("focus" in admin && "recentApps" in admin, "administrator widzi program na wierzchu");
    const guest = await call("GET", "/api/live", { pin: "5555" });
    assert.equal(guest.status, 200);
    assert.ok(!("focus" in guest) && !("recentApps" in guest), "gość nie widzi programów");
    assert.ok(Array.isArray(guest.running));
    const asAdmin = await call("POST", "/api/action", { pin: "1234", body: { buttonId: "gtimer", action: button.action, label: button.label } });
    assert.match(String(asAdmin.result), /1 min/);
    const asGuest = await call("POST", "/api/action", { pin: "5555", body: { buttonId: "gtimer" } });
    assert.equal(asGuest.ok, true, asGuest.error);
    assert.ok(!("result" in asGuest), "gość bez wyniku akcji");
  });
});

test("bez PIN-u rozmawiamy tylko z tym samym komputerem", () => {
  const req = (remoteAddress, localAddress, headers = {}) => ({ headers, socket: { remoteAddress, localAddress } });
  const same = [["127.0.0.1", "127.0.0.1"], ["::1", "::1"], ["::ffff:127.0.0.1", "::ffff:127.0.0.1"], ["::ffff:192.168.1.5", "::ffff:192.168.1.5"], ["192.168.1.5", "::ffff:192.168.1.5"]];
  for (const [from, to] of same) assert.equal(sec.sameComputer(req(from, to)), true, `${from} -> ${to}`);
  for (const [from, to] of [["192.168.1.7", "192.168.1.5"], ["::ffff:192.168.1.7", "::ffff:192.168.1.5"], ["127.0.0.2", "127.0.0.1"], ["", ""], [undefined, undefined]]) assert.equal(sec.sameComputer(req(from, to)), false, `${from} -> ${to}`);
  assert.equal(sec.sameComputer(req("127.0.0.1", "127.0.0.1", { "x-forwarded-for": "192.168.1.7" })), false);
  assert.equal(sec.sameComputer(req("127.0.0.1", "127.0.0.1", { forwarded: "for=192.168.1.7" })), false);
  assert.equal(sec.waitsForPin(req("192.168.1.7", "192.168.1.5"), {}), true);
  assert.equal(sec.waitsForPin(req("192.168.1.5", "192.168.1.5"), {}), false);
  assert.equal(sec.waitsForPin(req("192.168.1.7", "192.168.1.5"), { pinHash: "x" }), false);
});

test("inne urządzenie wchodzi dopiero po ustawieniu PIN-u na komputerze", { skip: process.platform === "darwin" && "macOS nie ma adresu 127.0.0.2" }, async () => {
  const path = require("path");
  const http = require("http");
  const WebSocket = require("ws");
  const { withServer } = require("../scripts/smoke");
  await withServer({ dir: path.join(__dirname, "..") }, async ({ port }) => {
    const ask = (localAddress, method, url, { body, pin, headers } = {}) =>
      new Promise((resolve, reject) => {
        const data = body === undefined ? "" : JSON.stringify(body);
        const req = http.request({ host: "127.0.0.1", port, localAddress, method, path: url, headers: { "content-type": "application/json", "content-length": Buffer.byteLength(data), ...(pin ? { "x-pin": pin } : {}), ...headers } }, (res) => {
          let text = "";
          res.on("data", (chunk) => (text += chunk));
          res.on("end", () => resolve({ status: res.statusCode, ...(text.startsWith("{") ? JSON.parse(text) : {}) }));
        });
        req.on("error", reject);
        req.end(data);
      });
    const live = (localAddress, protocols = ["deck.v2"]) =>
      new Promise((resolve, reject) => {
        const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, protocols, { localAddress });
        socket.on("error", reject);
        socket.on("close", (code) => resolve(code));
        socket.on("message", (raw) => {
          const msg = JSON.parse(raw.toString());
          resolve(msg.type);
          socket.terminate();
        });
      });
    const PC = "127.0.0.1";
    const PHONE = "127.0.0.2";

    assert.equal((await ask(PC, "GET", "/api/info")).locked, false);
    assert.equal((await ask(PC, "GET", "/api/config")).status, 200);
    assert.equal(await live(PC), "hello");
    const info = await ask(PHONE, "GET", "/api/info");
    assert.deepEqual([info.status, info.locked, info.pinRequired], [200, true, false]);
    const tries = [["GET", "/api/config"], ["GET", "/api/export"], ["GET", "/api/notifications"], ["POST", "/api/action", { action: { type: "media", cmd: "playpause" } }], ["POST", "/api/auth", { pin: "1234" }], ["POST", "/api/pin", { pin: "9999" }], ["POST", "/api/guest", { pin: "5555", pages: [] }]];
    for (const [method, url, body] of tries) {
      const res = await ask(PHONE, method, url, { body });
      assert.deepEqual([res.status, res.setup], [403, true], url);
      assert.match(res.error, /PIN/);
    }
    assert.equal(await live(PHONE), 4003);
    assert.equal((await ask(PC, "GET", "/api/info")).pinRequired, false, "obce urządzenie nie ustawiło PIN-u");

    await ask(PHONE, "GET", "/api/info", { headers: { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" } });
    await ask(PHONE, "GET", "/api/info", { headers: { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" } });
    const notes = (await ask(PC, "GET", "/api/notifications")).list.filter((n) => n.kind === "pin");
    assert.equal(notes.length, 1, "jedno powiadomienie na pół godziny");
    assert.match(notes[0].text, /iPhone/);

    assert.equal((await ask(PC, "POST", "/api/pin", { body: { pin: "4821" } })).status, 200);
    assert.equal((await ask(PHONE, "GET", "/api/info")).locked, false);
    assert.equal((await ask(PHONE, "GET", "/api/config")).status, 401);
    assert.equal((await ask(PHONE, "GET", "/api/config", { pin: "4821" })).status, 200);
    assert.equal(await live(PHONE, ["deck.v2", `pin.${Buffer.from("4821").toString("base64url")}`]), "hello");
  });
});

test("wersja układu nie zależy od czasu ostatniego uruchomienia automatyzacji ani ustawień serwera", () => {
  const { revision } = require("../lib/config");
  const cfg = { settings: { name: "A" }, pages: [{ id: "p", name: "P", buttons: [] }], schedules: [{ id: "s", enabled: true, buttons: [], notify: "x" }] };
  const same = { settings: { name: "A", taskbar: { on: true }, pinHash: "x" }, pages: cfg.pages, schedules: [{ id: "s", enabled: true, buttons: [], notify: "x", lastRun: 5, lastKey: "k", since: 1 }] };
  assert.equal(revision(cfg), revision(same));
  assert.notEqual(revision(cfg), revision({ ...cfg, schedules: [{ ...cfg.schedules[0], enabled: false }] }));
  assert.notEqual(revision(cfg), revision({ ...cfg, settings: { name: "B" } }));
});

test("dawny skrót przenosimy tylko wtedy, gdy należy do Deckly", () => {
  const { isOurShortcut } = require("../lib/autostart");
  const exe = "D:\\Programy\\Deckly\\Deckly.exe";
  assert.equal(isOurShortcut({ target: "C:\\Program Files\\Elgato\\StreamDeck\\StreamDeck.exe", description: "Elgato Stream Deck" }, exe), false);
  assert.equal(isOurShortcut({ target: "D:\\Programy\\Deckly\\Vega.exe" }, exe), true);
  assert.equal(isOurShortcut({ target: "wscript.exe", args: "D:\\stare\\start-hidden.vbs" }, exe), true);
  assert.equal(isOurShortcut({}, exe), false);
});

test("pliki tekstowe panelu idą spakowane, ze znacznikiem wersji i bez wychodzenia z folderu", async () => {
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const zlib = require("zlib");
  const express = require("express");
  const { staticText } = require("../lib/static-text");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-gzip-"));
  const root = path.join(dir, "public");
  fs.mkdirSync(root);
  const body = "const a = 1;\n".repeat(400);
  fs.writeFileSync(path.join(root, "a.js"), body);
  fs.writeFileSync(path.join(root, "maly.js"), "1");
  fs.writeFileSync(path.join(dir, "tajne.json"), body);
  const app = express();
  app.use(staticText(root));
  app.use((req, res) => res.status(404).send("dalej"));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const get = (url, headers = {}) =>
    new Promise((resolve, reject) => {
      require("http")
        .get({ port: server.address().port, host: "127.0.0.1", path: url, headers: { "accept-encoding": "gzip", ...headers } }, (res) => {
          const parts = [];
          res.on("data", (c) => parts.push(c));
          res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
        })
        .on("error", reject);
    });
  try {
    const first = await get("/a.js");
    assert.equal(first.headers["content-encoding"], "gzip");
    assert.match(first.headers["content-type"], /javascript/);
    assert.equal(zlib.gunzipSync(first.body).toString(), body);
    assert.equal((await get("/a.js", { "if-none-match": first.headers.etag })).status, 304);
    assert.equal((await get("/a.js", { "accept-encoding": "identity" })).status, 404, "bez gzip obsługuje zwykła droga");
    assert.equal((await get("/maly.js")).status, 404);
    for (const url of ["/../tajne.json", "/%2e%2e/tajne.json", "/..%2ftajne.json", "/..%5ctajne.json", "/%"]) assert.equal((await get(url)).status, 404, url);
    fs.writeFileSync(path.join(root, "duzy.js"), body);
    const readFile = fs.promises.readFile;
    let reads = 0;
    fs.promises.readFile = (...args) => (reads++, readFile(...args));
    try {
      await Promise.all(["/duzy.js", "/DUZY.js", "/Duzy.js", "/dUzY.js", "/duzy.js"].map((url) => get(url)));
    } finally {
      fs.promises.readFile = readFile;
    }
    assert.equal(reads, 1, "jeden plik zajmuje jedno miejsce, także przy innej wielkości liter");
    fs.writeFileSync(path.join(root, "a.js"), `${body}zmiana`);
    assert.match(zlib.gunzipSync((await get("/a.js")).body).toString(), /zmiana$/);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("panel: okno nie przewija się samo, wygląd zapisuje się w profilu, a rzadkie okna wczytują się dopiero przy użyciu", () => {
  const fs = require("fs");
  const path = require("path");
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", "public", f), "utf8").replace(/\r\n/g, "\n");
  assert.match(read("css/components.css"), /dialog\.dlg \{[^}]*overflow: clip/, "WebKit przewija okno do fokusu i zabiera animację wjazdu");
  assert.match(read("js/device.js"), /on\("prefs", [\s\S]{0,160}dirty\.add\(key\)/);
  const lazy = [...read("js/lazy.js").matchAll(/import\("(\.\/[\w-]+\.js)"\)/g)].map((m) => m[1]);
  assert.ok(lazy.length >= 8);
  for (const file of ["js/main.js", "js/deck.js"]) for (const m of lazy) assert.ok(!read(file).includes(`from "${m}"`), `${file} wczytuje ${m} od razu`);
});

test("serwer startuje na czystych danych, podaje panel i powitanie na żywo, zamyka się sam", async () => {
  const path = require("path");
  const { smoke } = require("../scripts/smoke");
  assert.equal(await smoke({ dir: path.join(__dirname, "..") }), require("../package.json").version);
});

test("aktualizacja: tylko nowsza wersja, start na życzenie, błąd zostawia przycisk", async () => {
  const path = require("path");
  const { AppUpdate, runUpdateCommand } = require("../lib/app-update");
  const seen = [];
  let outcome = () => new Promise(() => {});
  const update = new AppUpdate({ version: "2.4.0", install: (v) => outcome(v), onChange: (item) => seen.push(item?.state || null) });
  assert.equal(update.run(), false, "bez nowej wersji nie ma czego instalować");
  for (const wrong of ["2.4.0", "2.3.9", "", "x", "2.5.0; rm", undefined]) assert.equal(update.offer(wrong), false, String(wrong));
  assert.equal(update.snapshot(), null);
  assert.equal(update.offer("2.5.0"), true);
  assert.equal(update.offer("2.5.0"), false, "ta sama wersja nie budzi panelu drugi raz");
  assert.deepEqual(seen, ["ready"], "samo pojawienie się wersji niczego nie instaluje");
  outcome = () => Promise.reject(new Error("Brak miejsca"));
  assert.equal(update.run(), true);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(update.snapshot(), { version: "2.5.0", state: "failed", error: "Brak miejsca" });
  outcome = () => new Promise(() => {});
  update.run();
  update.run();
  assert.equal(update.offer("2.6.0"), false, "w trakcie instalacji nic się nie podmienia");
  assert.deepEqual(seen, ["ready", "installing", "failed", "installing"]);

  const asked = [];
  const finder = new AppUpdate({ version: "2.4.0", install: () => {}, firstMs: 1, find: async () => (asked.push(1), asked.length === 1 ? { version: "2.5.0", newer: true } : { version: "2.5.0", newer: true, unix: {} }) });
  await finder.check();
  assert.equal(finder.snapshot(), null, "wydanie bez paczki dla systemu się nie pokazuje");
  await finder.check();
  assert.equal(finder.snapshot().version, "2.5.0");
  finder.find = async () => { throw new Error("brak sieci"); };
  await finder.check();
  assert.equal(finder.snapshot().version, "2.5.0", "chwilowy brak sieci nie chowa przycisku");
  finder.stop();

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-update-"));
  try {
    const run = (code) => runUpdateCommand({ dir, node: process.execPath, command: ["-e", code] });
    await run("process.exit(process.env.DECKLY_SERVICE ? 1 : 0)");
    await assert.rejects(run('console.log("Pobieram"); console.error("Podpis się nie zgadza"); process.exit(1)'), /^Error: Podpis się nie zgadza$/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test("aktualizacja od programu startowego czeka na przycisk, a gość jej nie widzi", { skip: process.platform !== "win32" }, async () => {
  const net = require("net");
  const path = require("path");
  const WebSocket = require("ws");
  const { withServer } = require("../scripts/smoke");
  const name = `\\\\.\\pipe\\deckly-test-${process.pid}-${Date.now()}`;
  const got = [];
  let host = null;
  const pipe = net.createServer((sock) => {
    host = sock;
    let buf = "";
    sock.setEncoding("utf8");
    sock.on("error", () => {});
    sock.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) > -1) {
        got.push(JSON.parse(buf.slice(0, i)).t);
        buf = buf.slice(i + 1);
      }
    });
  });
  await new Promise((r) => pipe.listen(name, r));
  const until = async (fn, what) => {
    for (let i = 0; i < 250 && !fn(); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(fn(), what);
  };
  try {
    await withServer({ dir: path.join(__dirname, ".."), env: { APP_HOST_PIPE: name, APP_HOST_TOKEN: "abcdef0123456789" } }, async ({ base, port, state, closed }) => {
      const post = async (url, body, pin) => {
        const r = await fetch(`${base}/api${url}`, { method: "POST", headers: { "content-type": "application/json", ...(pin && { "x-pin": pin }) }, body: JSON.stringify(body || {}) });
        return { status: r.status, ...(await r.json()) };
      };
      const listen = (pin) => {
        const messages = [];
        const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, ["deck.v2", ...(pin ? [`pin.${Buffer.from(pin).toString("base64url")}`] : [])]);
        socket.on("message", (data) => messages.push(JSON.parse(String(data))));
        socket.on("error", () => {});
        return messages;
      };
      await until(() => got.includes("ready"), "serwer zgłosił się programowi startowemu");
      assert.equal((await post("/app/update")).status, 404);
      assert.equal((await post("/pin", { pin: "4321" })).status, 200);
      const pages = (await (await fetch(`${base}/api/config`, { headers: { "x-pin": "4321" } })).json()).config.pages;
      assert.equal((await post("/guest", { on: true, pin: "5678", pages: [pages[0].id] }, "4321")).status, 200);
      const admin = listen("4321");
      const guest = listen("5678");
      await until(() => admin.length && guest.length, "powitania");
      host.write('{"t":"update","version":"99.0.0"}\n');
      await until(() => admin.some((m) => m.type === "update"), "wiadomość o wersji");
      assert.deepEqual(admin.find((m) => m.type === "update").update, { version: "99.0.0", state: "ready" });
      const late = [listen("4321"), listen("5678")];
      await until(() => late.every((l) => l.length), "drugie powitania");
      assert.equal(late[0][0].update.version, "99.0.0");
      assert.equal("update" in late[1][0], false);
      assert.equal(guest.some((m) => m.type === "update"), false);
      assert.equal((await post("/app/update", {}, "5678")).status, 403);
      await new Promise((r) => setTimeout(r, 700));
      assert.equal(got.includes("restart"), false, "bez kliknięcia Deckly działa dalej");
      const started = await post("/app/update", {}, "4321");
      assert.deepEqual([started.status, started.update.state], [200, "installing"]);
      await until(() => got.includes("restart"), "prośba o restart");
      await closed;
      assert.equal(state.code, 0);
    });
  } finally {
    host?.destroy();
    pipe.close();
  }
});

test("pytanie o wartość: nazwy z nawiasów, bezpieczne znaki, tylko w panelu", () => {
  const { askNames, fillAction } = require("../lib/ask");
  assert.deepEqual(askNames("git switch {gałąź} {gałąź} {nr 2} ${env} { $_.x }"), ["gałąź", "nr 2"]);
  const action = validateAction({ type: "terminal", command: "git switch {gałąź}", ask: true });
  assert.equal(action.ask, true);
  assert.equal("ask" in validateAction({ type: "terminal", command: "git status", ask: true }), false, "bez miejsca na wartość nie ma pytania");
  assert.equal(fillAction(action, { "gałąź": " feat/żółw " }).command, "git switch feat/żółw");
  assert.throws(() => fillAction(action, null), { status: 409 });
  for (const bad of ["", "x; calc", "x | y", "$(calc)", "`calc`", 'a"b', "a’b", "x\ny", "a%PATH%", "a^b"]) assert.throws(() => fillAction(action, { "gałąź": bad }), { status: 400 }, bad);
  assert.throws(() => fillAction(action, Object.create({ "gałąź": "main" })), { status: 400 });
  const text = validateAction({ type: "text", text: "Cześć {imię}!", ask: true });
  assert.equal(fillAction(text, { "imię": "Ola; \"x\"" }).text, "Cześć Ola; \"x\"!", "tekst to nie polecenie");
  assert.equal(fillAction(validateAction({ type: "ps", command: "& {Get-Date}" }), null).command, "& {Get-Date}");
  const macro = validateAction({ type: "macro", steps: [{ action: { type: "ps", command: "echo {x}", ask: true }, delay: 0 }] });
  assert.equal("ask" in macro.steps[0].action, false);
});

test("polecenie z wynikiem i układ okna: walidacja, przytrzymanie, gość", () => {
  assert.deepEqual(validateAction({ type: "task", command: "npm test\n", dir: "D:\\app", notify: true, x: 1 }), { type: "task", command: "npm test", dir: "D:\\app", notify: true });
  assert.throws(() => validateAction({ type: "task", command: "  " }));
  assert.throws(() => validateAction({ type: "task", command: "x", dir: "D:\\a|b" }));
  assert.throws(() => validateAction({ type: "macro", steps: [{ action: { type: "task", command: "x" }, delay: 0 }] }));
  assert.deepEqual(validateAction({ type: "layout", place: "left", app: "Code.exe", name: "VS Code" }), { type: "layout", place: "left", app: "code", name: "VS Code" });
  assert.throws(() => validateAction({ type: "layout", place: "obok" }));
  assert.throws(() => validateAction({ type: "layout", place: "left", app: "x'; calc" }));
  const button = (id, action, extra = {}) => ({ id, label: id, action, ...extra });
  const pages = validateConfig({
    pages: [{
      id: "p", name: "P",
      buttons: [
        button("a", { type: "task", command: "deploy --token x", dir: "D:\\tajne" }, { hold: { type: "open", target: "code" } }),
        button("b", { type: "terminal", command: "git switch {x}", ask: true }),
        button("c", { type: "widget", widget: "clock" }, { hold: { type: "open", target: "code" } }),
        button("d", { type: "timer", minutes: 5, then: "none", ask: true }),
      ],
    }],
  }).pages;
  assert.deepEqual(pages[0].buttons[0].hold.type, "open");
  assert.equal("hold" in pages[0].buttons[2], false);
  assert.throws(() => validateConfig({ pages: [{ id: "p", name: "P", buttons: [button("a", { type: "media", key: "next" }, { hold: { type: "zła" } })] }] }), /przytrzymanie/);
  const seen = store.guestConfig({ version: 2, settings: {}, pages }).pages[0].buttons;
  assert.deepEqual(seen.map((b) => b.id), ["a", "c", "d"]);
  assert.equal("hold" in seen[0], false);
  assert.doesNotMatch(JSON.stringify(seen), /token|tajne/);
});

test("polecenia z wynikiem: wiersze bez kolorów, kod błędu, zatrzymanie, limit naraz", async () => {
  const { EventEmitter } = require("node:events");
  const { Tasks } = require("../lib/tasks");
  const jobs = [];
  const launch = async () => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), pid: 1 });
    const job = { child, killed: 0, kill: () => { job.killed += 1; child.emit("close", null); } };
    jobs.push(job);
    return job;
  };
  const changes = [];
  const done = [];
  const tasks = new Tasks({ launch, onChange: (t) => changes.push(t), onDone: (t) => done.push(t) });
  const start = (id) => tasks.start({ id, action: { type: "task", command: "x" }, label: id, meta: {} });
  await start("a");
  jobs[0].child.stdout.emit("data", Buffer.from("\u001b[32mok\u001b[0m 1\r\n10%\r20%\r100%\n"));
  jobs[0].child.stdout.emit("data", Buffer.from("koniec"));
  await assert.rejects(start("a"), { status: 409 });
  jobs[0].child.emit("close", 3);
  assert.deepEqual([tasks.output("a").state, tasks.output("a").code, tasks.output("a").lines], ["fail", 3, ["ok 1", "100%", "koniec"]]);
  assert.equal("command" in changes[0], false);
  assert.equal("lines" in changes.at(-1), false, "treść wyniku nie idzie do wszystkich paneli");
  await start("b");
  assert.equal(tasks.stop("b"), true);
  assert.deepEqual([tasks.output("b").state, jobs[1].killed], ["stop", 1]);
  for (const id of ["1", "2", "3", "4", "5", "6"]) await start(id);
  await assert.rejects(start("7"), { status: 429 });
  tasks.stopAll();
  assert.equal(tasks.running().length, 0);
  assert.equal(tasks.stop("a"), false);
  assert.equal(done[0].last, "koniec");
});

test("historia schowka: tylko po włączeniu, bez powtórek, znika po wyłączeniu", async () => {
  const { ClipLog } = require("../lib/cliplog");
  let on = false;
  let seq = 1;
  let text = "sprzed włączenia";
  let reads = 0;
  const log = new ClipLog({ peek: async (seen) => ((reads += 1), seen === seq ? { seq, text: null } : { seq, text }), on: () => on, pollMs: 2 });
  const settle = async () => {
    const from = reads;
    while (reads < from + 3) await new Promise((r) => setTimeout(r, 2));
  };
  const copy = async (value) => {
    text = value;
    seq += 1;
    await settle();
  };
  log.apply();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(reads, 0, "wyłączona historia w ogóle nie czyta schowka");
  on = true;
  log.apply();
  await settle();
  assert.deepEqual(log.list(), [], "tego, co było w schowku wcześniej, nie zapisujemy");
  await copy("jeden");
  await copy("dwa\n  trzy");
  await copy("jeden");
  assert.deepEqual(log.list().map((i) => i.preview), ["jeden", "dwa trzy"]);
  assert.equal(log.text(log.list()[1].id), "dwa\n  trzy");
  assert.equal(log.remove(log.list()[0].id), true);
  assert.equal(log.remove("nie-ma"), false);
  assert.equal(log.text("nie-ma"), null);
  assert.equal(log.list().length, 1);
  on = false;
  log.apply();
  assert.deepEqual(log.list(), []);
  log.stop();
});

test("gałęzie git: lokalne przed zdalnymi, bez powtórek i bez nazw udających przełączniki", () => {
  const { parseBranches } = require("../lib/projects");
  const out = parseBranches("refs/heads/main\t*\nrefs/remotes/origin/HEAD\t \nrefs/remotes/origin/main\t \nrefs/remotes/origin/feat/x\t \nrefs/remotes/origin/--upload-pack=x\t \nrefs/heads/fix\t \n");
  assert.deepEqual(out, [{ name: "main", here: true, remote: false }, { name: "fix", here: false, remote: false }, { name: "feat/x", here: false, remote: true }]);
});
