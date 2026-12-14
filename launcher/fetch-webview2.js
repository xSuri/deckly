#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const VERSION = "1.0.4370.26";
const SHA512 = "6y+vmgBDP/1YeSZiQt9JRSj3w5ffdiL/uu/SwIQ3hSgyvqcnRGunhOvwGGG5WOrDp150G6MP8JjRG8AtW5FZ5w==";
const URL = `https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${VERSION}/microsoft.web.webview2.${VERSION}.nupkg`;
const DEST = path.join(__dirname, "webview2");

const FILES = {
  "lib/net462/Microsoft.Web.WebView2.Core.dll": "Microsoft.Web.WebView2.Core.dll",
  "lib/net462/Microsoft.Web.WebView2.WinForms.dll": "Microsoft.Web.WebView2.WinForms.dll",
  "runtimes/win-x64/native/WebView2Loader.dll": "x64/WebView2Loader.dll",
  "runtimes/win-x86/native/WebView2Loader.dll": "x86/WebView2Loader.dll",
  "runtimes/win-arm64/native/WebView2Loader.dll": "arm64/WebView2Loader.dll",
  "LICENSE.txt": "LICENSE.txt",
};

function present() {
  try {
    return fs.readFileSync(path.join(DEST, "VERSION"), "utf8").trim() === VERSION && Object.values(FILES).every((f) => fs.existsSync(path.join(DEST, f)));
  } catch {
    return false;
  }
}

function signedByMicrosoft(files) {
  const list = files.map((f) => `'${f.replace(/'/g, "''")}'`).join(",");
  const script = `$ok = $true; foreach ($f in @(${list})) { $s = Get-AuthenticodeSignature -LiteralPath $f; if ($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch '^CN=Microsoft Corporation,') { Write-Output ("BAD " + $f); $ok = $false } }; if ($ok) { Write-Output 'OK' }`;
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { encoding: "utf8", windowsHide: true, timeout: 60000 });
  return { ok: (r.stdout || "").trim().endsWith("OK"), out: `${r.stdout || ""}${r.stderr || ""}`.trim() };
}

async function fetchWebView2({ quiet = false } = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "webview2-"));
  try {
    if (!quiet) console.log(`Pobieram WebView2 SDK ${VERSION} z NuGet…`);
    const res = await fetch(URL, { redirect: "follow" });
    if (!res.ok) throw new Error(`NuGet odpowiedział ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const hash = crypto.createHash("sha512").update(buf).digest("base64");
    if (hash !== SHA512) throw new Error("Skrót paczki się nie zgadza (inna paczka niż przypięta)");
    const pkg = path.join(work, "pkg.zip");
    fs.writeFileSync(pkg, buf);
    const out = path.join(work, "x");
    fs.mkdirSync(out);
    const tar = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
    const t = spawnSync(tar, ["-xf", pkg, "-C", out, ...Object.keys(FILES)], { encoding: "utf8", windowsHide: true });
    if (t.status !== 0) throw new Error(`Nie udało się rozpakować paczki: ${(t.stderr || "").trim()}`);
    const dlls = Object.keys(FILES).filter((f) => f.endsWith(".dll")).map((f) => path.join(out, f));
    const sig = signedByMicrosoft(dlls);
    if (!sig.ok) throw new Error(`Biblioteki bez ważnego podpisu Microsoftu:\n${sig.out}`);
    fs.rmSync(DEST, { recursive: true, force: true });
    for (const [from, to] of Object.entries(FILES)) {
      const dst = path.join(DEST, to);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(path.join(out, from), dst);
    }
    fs.writeFileSync(path.join(DEST, "VERSION"), `${VERSION}\n`);
    if (!quiet) console.log(`Gotowe: ${DEST}`);
    return DEST;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const quiet = argv.includes("--quiet");
  if (argv.includes("--if-missing") && present()) process.exit(0);
  fetchWebView2({ quiet }).catch((err) => {
    console.warn(`WebView2 nie zostało pobrane: ${err.message}`);
    process.exit(quiet ? 0 : 1);
  });
}

module.exports = { fetchWebView2, present, VERSION, DEST, FILES };
