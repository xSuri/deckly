"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { redactor, pickLines, readLog, readTail, report } = require("../lib/diagnostics");
const { withServer } = require("../scripts/smoke");

const win = redactor({ root: "D:\\Praca\\Tajny projekt\\deckly", home: "C:\\Users\\Jan Kowalski", names: ["Jan Kowalski", "KOMPUTER-JANA"] });
const unix = redactor({ root: "/home/jan/.local/share/deckly/app/2.3.1", home: "/home/jan", names: ["jan", "laptop"] });

test("diagnostyka: znikają ścieżki, adresy, nazwy i klucze", () => {
  const cases = [
    [win, "ENOENT: C:\\Users\\Jan Kowalski\\Documents\\Umowa Nowak\\plik.txt", "ENOENT: <path>"],
    [win, "open 'E:\\Klienci\\Firma X\\a.json'", "open '<path>'"],
    [win, "at x (D:\\Praca\\Tajny projekt\\deckly\\lib\\config.js:12:3)", "at x (lib\\config.js:12:3)"],
    [win, "at file:///D:/Praca/Tajny projekt/deckly/lib/a.js:1:2", "at lib/a.js:1:2"],
    [win, "\\\\serwer\\wspolny\\plik.txt nie działa", "<path> nie działa"],
    [win, "http://192.168.1.20:7788/?pin=1 oraz 10.0.0.5:80", "<address> oraz <address>"],
    [win, "fe80::1c2b:3a4d%eth0 i aa:bb:cc:dd:ee:ff", "<address> i <address>"],
    [win, "Host komputer-jana, Jan Kowalski, komputer-jana.local", "Host <name>, <name>, <name>"],
    [win, "jan@firma.pl, PIN: 123456", "<email>, PIN: <hidden>"],
    [win, "Nie ma strony „Klient Nowak” ani \"Faktury\"", 'Nie ma strony "…" ani "…"'],
    [win, "token deckly-example-a1B2c3D4e5F6g7H8", "token <key>"],
    [unix, "EACCES /home/jan/Moje dokumenty/a b/plik.txt", "EACCES <path>"],
    [unix, "/home/jan/.local/share/deckly/app/2.3.1/lib/cli.js:4:5", "lib/cli.js:4:5"],
    [unix, "/media/pendrive/x jan@laptop laptop", "<path> <name>@<name> <name>"],
  ];
  for (const [redact, from, to] of cases) assert.equal(redact(from), to);
});

test("diagnostyka: zostaje to, co potrzebne do znalezienia błędu", () => {
  for (const s of ["Panel window: WebView2 143.0.3650.96", "at listOnTimeout (node:internal/timers:605:17)", "2026-12-22 12:34:56", "Error: spawn EPERM", "The app exited (code 75)"]) assert.equal(win(s), s);
});

test("diagnostyka: z dziennika biorą się tylko błędy i wpisy programu startowego, powtórki raz", () => {
  const log = [
    "2026-12-22 10:00:00    DECKLY 2.3.1, panel sterowania",
    "2026-12-22 10:00:00    Z tabletu albo telefonu: http://192.168.1.20:7788",
    "2026-12-22 10:00:01 [program] App ready (http://localhost:7788/)",
    "2026-12-22 10:00:02 Error: Przekroczono limit czasu (4 s)",
    "2026-12-22 10:05:02 Error: Przekroczono limit czasu (4 s)",
    "2026-12-22 10:06:00    Could not save the backup: disk full",
  ].join("\r\n");
  assert.deepEqual(pickLines(log, win), [
    "2026-12-22 10:00:01 [program] App ready (<address>)",
    "2026-12-22 10:05:02 Error: Przekroczono limit czasu (4 s) (x2)",
    "2026-12-22 10:06:00 Could not save the backup: disk full",
  ]);
  assert.equal(pickLines(Array.from({ length: 500 }, (_, i) => `Error: ${i} x`).join("\n"), win).length, 40);
});

test("diagnostyka: czyta nowszy dziennik i tylko jego koniec", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-diag-"));
  try {
    fs.mkdirSync(path.join(dir, "logs"));
    const old = path.join(dir, "logs", "app.log");
    fs.writeFileSync(old, "stary\n");
    fs.utimesSync(old, 1, 1);
    fs.writeFileSync(path.join(dir, "logs", "deckly.log"), "pierwszy ąę\ndrugi\ntrzeci\n");
    assert.match(await readLog({ dir }), /^pierwszy/);
    assert.equal(readTail(path.join(dir, "logs", "deckly.log"), 12), "trzeci\n");
    assert.equal(await readLog({ dir: path.join(dir, "brak") }), "");
    assert.equal(await readLog({ dir, login: { journal: async () => ["journalctl", "-x"] }, run: async (cmd) => cmd }), "journalctl");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("diagnostyka: raport mówi, czego brakuje i dlaczego", () => {
  const text = report({
    version: "2.4.0", mode: "installed", system: "Fedora", lang: "pl",
    counts: { pages: 1, buttons: 2, schedules: 0, clients: 1 }, pin: false,
    can: { keys: false, apps: true, id: "x" }, features: { worker: true, media: false, gpu: false },
    needs: { session: "Wayland", items: [{ id: "keys", ok: false, why: "old" }, { id: "media", ok: true }] },
    log: "", redact: (s) => s,
  });
  assert.match(text, /^Deckly 2\.4\.0, installed\nSystem: Fedora/);
  assert.match(text, /Session: Wayland/);
  assert.match(text, /Works here: apps\nNot available: keys\nMissing tools: keys \(old\)/);
  assert.match(text, /Recent errors:\nnone$/);
});

test("diagnostyka: trasa działa dla administratora, gość jej nie dostaje", async () => {
  await withServer({ dir: path.join(__dirname, "..") }, async ({ base }) => {
    const call = async (method, url, pin, body) => {
      const r = await fetch(`${base}/api${url}`, { method, headers: { "content-type": "application/json", ...(pin ? { "x-pin": pin } : {}) }, body: body && JSON.stringify(body) });
      return { status: r.status, ...(await r.json()) };
    };
    assert.equal((await call("POST", "/pin", "", { pin: "4821" })).status, 200);
    const { config } = await call("GET", "/config", "4821");
    assert.equal((await call("POST", "/guest", "4821", { pin: "5555", pages: [config.pages[0].id] })).status, 200);
    assert.equal((await call("GET", "/diagnostics", "5555")).status, 403);
    assert.equal((await call("GET", "/diagnostics")).status, 401);
    const { status, text } = await call("GET", "/diagnostics", "4821");
    assert.equal(status, 200);
    assert.ok(text.startsWith(`Deckly ${require("../package.json").version}, `), text.slice(0, 40));
    for (const secret of ["4821", "5555", os.hostname(), os.userInfo().username]) if (secret.length > 3) assert.ok(!text.toLowerCase().includes(secret.toLowerCase()), "wyciekła prywatna wartość");
    const many = await Promise.all(Array.from({ length: 80 }, () => call("GET", "/diagnostics", "4821")));
    assert.ok(many.some((r) => r.status === 429));
  });
});
