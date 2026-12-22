"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { psq } = require("../lib/powershell");

const DAY = 86400e3;

test("stary profil okna: znika tylko nieużywany, z działającym następcą", { skip: process.platform !== "win32" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deckly-profil-"));
  try {
    const next = path.join(dir, "nowy");
    fs.mkdirSync(next);
    const make = (name, days, { state = true } = {}) => {
      const profile = path.join(dir, name);
      fs.mkdirSync(path.join(profile, "Default"), { recursive: true });
      fs.writeFileSync(path.join(profile, "Default", "Preferences"), "{}");
      if (state) fs.writeFileSync(path.join(profile, "Local State"), "{}");
      const at = new Date(Date.now() - days * DAY);
      for (const f of ["Local State", "Default", ""]) if (fs.existsSync(path.join(profile, f))) fs.utimesSync(path.join(profile, f), at, at);
      return profile;
    };
    const cases = {
      stary: [make("stary", 15), next],
      swiezy: [make("swiezy", 13), next],
      beznastepcy: [make("beznastepcy", 40), path.join(dir, "brak")],
      nieprzegladarka: [make("nieprzegladarka", 40, { state: false }), next],
      zajety: [make("zajety", 40), next],
      przerwany: [path.join(dir, "przerwany"), next],
    };
    fs.renameSync(make("przerwany", 40), path.join(dir, "przerwany.del"));
    const target = make("cel", 40);
    fs.symlinkSync(target, path.join(dir, "skrot"), "junction");
    cases.skrot = [path.join(dir, "skrot"), next];
    const script = [
      `Add-Type -Path '${psq(path.join(__dirname, "..", "launcher", "OldProfile.cs"))}'`,
      `$open = [IO.File]::Open('${psq(path.join(dir, "zajety", "Default", "Preferences"))}', 'Open', 'Read', 'None')`,
      ...Object.entries(cases).map(([name, [profile, replacement]]) => `"${name}=" + [AppHost.OldProfile]::Remove('${psq(profile)}', '${psq(replacement)}', [DateTime]::Now)`),
      "$open.Close()",
    ].join("\n");
    const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { encoding: "utf8", windowsHide: true, timeout: 60000 });
    assert.deepEqual(Object.fromEntries(out.trim().split(/\r?\n/).map((l) => l.split("="))), {
      stary: "True", swiezy: "False", beznastepcy: "False", nieprzegladarka: "False", zajety: "False", przerwany: "True", skrot: "False",
    });
    assert.deepEqual(fs.readdirSync(dir).sort(), ["beznastepcy", "cel", "nieprzegladarka", "nowy", "skrot", "swiezy", "zajety"]);
    assert.ok(fs.existsSync(path.join(target, "Local State")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
