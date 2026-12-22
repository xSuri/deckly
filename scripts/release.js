#!/usr/bin/env node
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
const { tarGz } = require("./tar");
const { VERSION_RE, verifyRelease, compareVersions } = require("../lib/release-info");

const PROJECT = path.join(__dirname, "..");
const NEVER = [/^config\.json$/i, /\.smarthome\.json$/i, /^config\.bak\.json$/i, /^config-backups$/i, /\.tmp$/i, /\.log$/i, /^\.env/i, /\.pem$/i, /\.uszkodzony-/i];

function signRelease(bytes, privateKeyPem) {
  return crypto.sign("sha384", bytes, { key: privateKeyPem, padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64");
}

function releaseJson({ id, name, version, file, size, sha256, unix, date = new Date().toISOString() }) {
  return Buffer.from(`${JSON.stringify({ id, name, version, file, size, sha256, date, unix }, null, 2)}\n`, "utf8");
}

const defaultKey = (id, env = process.env) => path.join(env.APPDATA || os.homedir(), "AppHost", "keys", `${id}.pem`);

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, data) {
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

const blocked = (name) => NEVER.some((re) => re.test(name));

function copyTree(src, dest) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) {
      if (blocked(name)) continue;
      copyTree(path.join(src, name), path.join(dest, name));
    }
  } else if (st.isFile()) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function sha256File(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function copyEntries(root, dest, list) {
  if (!Array.isArray(list) || !list.length) throw new Error("app.json nie ma listy plików, które wchodzą do paczki");
  for (const entry of list) {
    if (typeof entry !== "string" || entry.includes("..") || path.isAbsolute(entry) || blocked(path.basename(entry))) {
      throw new Error(`Niedozwolony wpis na liście plików paczki: ${entry}`);
    }
    const src = path.join(root, entry);
    if (!fs.existsSync(src)) throw new Error(`Brak pliku z listy plików paczki: ${entry}`);
    copyTree(src, path.join(dest, entry));
  }
}

function unixPackage({ root, manifest, version, stage }) {
  if (!manifest.unixPackage) return null;
  const dir = path.join(stage, "unix");
  copyEntries(root, dir, manifest.unixPackage);
  fs.rmSync(path.join(dir, "node_modules", ".bin"), { recursive: true, force: true });
  writeJson(path.join(dir, "app.json"), { ...manifest, version });
  const file = `${manifest.id.toLowerCase()}-${version}-unix.tar.gz`;
  const bytes = tarGz(dir, (name) => name.startsWith("bin/"));
  fs.writeFileSync(path.join(stage, file), bytes);
  return { file, size: bytes.length, sha256: crypto.createHash("sha256").update(bytes).digest("hex") };
}

function findIscc(env = process.env) {
  const bases = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs")].filter(Boolean);
  for (const b of bases) {
    const p = path.join(b, "Inno Setup 6", "ISCC.exe");
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function keygen({ root, key, force }) {
  const manifestFile = path.join(root, "app.json");
  const manifest = readJson(manifestFile);
  const file = key || defaultKey(manifest.id);
  if (fs.existsSync(file) && !force) {
    throw new Error(`Klucz już istnieje: ${file}\nNowy klucz unieważni aktualizacje dla obecnych instalacji. Jeśli na pewno, dodaj --force.`);
  }
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 3072 });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  const jwk = publicKey.export({ format: "jwk" });
  manifest.update = { ...(manifest.update || {}), publicKey: { kty: "RSA", n: jwk.n, e: jwk.e } };
  writeJson(manifestFile, manifest);
  console.log(`Klucz prywatny: ${file}`);
  console.log("Zrób jego kopię w bezpiecznym miejscu (bez niego nie wydasz aktualizacji). Klucz publiczny jest w app.json.");
}

function release({ root, channel, key, withNode, setup }) {
  const manifest = readJson(path.join(root, "app.json"));
  const pkg = readJson(path.join(root, "package.json"));
  const version = String(pkg.version || "");
  if (!VERSION_RE.test(version)) throw new Error(`Wersja w package.json musi wyglądać jak 1.2.3 (jest "${version}")`);
  const pub = manifest.update?.publicKey;
  if (!pub?.n) throw new Error("Brak klucza publicznego w app.json. Najpierw: node scripts/release.js keygen");
  const keyFile = key || defaultKey(manifest.id);
  if (!fs.existsSync(keyFile)) throw new Error(`Brak klucza prywatnego: ${keyFile}`);
  const privatePem = fs.readFileSync(keyFile, "utf8");

  const relFile = path.join(channel, "release.json");
  if (fs.existsSync(relFile)) {
    const prev = readJson(relFile);
    if (prev.id === manifest.id && VERSION_RE.test(prev.version) && compareVersions(version, prev.version) <= 0) {
      throw new Error(`W kanale jest już wersja ${prev.version}. Podnieś wersję w package.json.`);
    }
  }

  const dist = path.join(root, "dist");
  const stage = path.join(dist, "stage", version);
  const appDir = path.join(stage, "app");
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(appDir, { recursive: true });

  for (const dir of ["admin", "audio"]) {
    const helperBuild = path.join(root, dir, "build.js");
    if (!fs.existsSync(helperBuild)) continue;
    const helper = require(helperBuild);
    if (helper.stale()) helper.build();
  }

  copyEntries(root, appDir, manifest.package);
  writeJson(path.join(appDir, "app.json"), { ...manifest, version });
  if (withNode) {
    fs.mkdirSync(path.join(appDir, "runtime"), { recursive: true });
    fs.copyFileSync(process.execPath, path.join(appDir, "runtime", "node.exe"));
  }

  const { build } = require(path.join(PROJECT, "launcher", "build.js"));
  const exeName = `${manifest.exe || manifest.name || manifest.id}.exe`;
  build({ root: appDir, out: path.join(appDir, exeName) });
  fs.mkdirSync(path.join(stage, "host"), { recursive: true });
  fs.copyFileSync(path.join(appDir, exeName), path.join(stage, "host", exeName));
  writeJson(path.join(stage, "current.json"), { version, previous: null, trial: null, bad: [] });

  const file = `${manifest.id.toLowerCase()}-${version}.zip`;
  const zip = path.join(stage, file);
  const entries = fs.readdirSync(appDir);
  const tarExe = path.join(process.env.SystemRoot || process.env.WINDIR || "C:\\Windows", "System32", "tar.exe");
  const tar = spawnSync(tarExe, ["--format", "zip", "-cf", zip, "-C", appDir, ...entries], { encoding: "utf8", windowsHide: true });
  if (tar.status !== 0) throw new Error(`Nie udało się spakować: ${tar.stderr || tar.error?.message}`);

  const size = fs.statSync(zip).size;
  const unix = unixPackage({ root, manifest, version, stage });
  const rel = releaseJson({ id: manifest.id, name: manifest.name, version, file, size, sha256: sha256File(zip), unix: unix || undefined });
  const sig = signRelease(rel, privatePem);
  if (!verifyRelease(rel, sig, pub)) throw new Error("Klucz prywatny nie pasuje do klucza publicznego w app.json");

  fs.mkdirSync(channel, { recursive: true });
  fs.copyFileSync(zip, path.join(channel, file));
  if (unix) {
    fs.copyFileSync(path.join(stage, unix.file), path.join(channel, unix.file));
    fs.writeFileSync(path.join(channel, "install.sh"), fs.readFileSync(path.join(root, "installer", "install.sh"), "utf8").replace(/\r\n/g, "\n"));
  }
  fs.writeFileSync(path.join(channel, "release.json.sig"), `${sig}\n`);
  fs.writeFileSync(relFile, rel);
  console.log(`Wydanie ${version}: ${path.join(channel, file)} (${(size / 1048576).toFixed(1)} MB)`);
  if (unix) console.log(`Linux i macOS: ${path.join(channel, unix.file)} (${(unix.size / 1048576).toFixed(1)} MB)`);

  if (setup) {
    const iscc = findIscc();
    if (!iscc) console.log("Inno Setup 6 nie jest zainstalowany, pomijam instalator.");
    else {
      const icon = manifest.icon ? path.join(root, manifest.icon) : "";
      const args = [
        "/Q",
        `/DAppId=${manifest.id}`,
        `/DAppName=${manifest.name || manifest.id}`,
        `/DAppVersion=${version}`,
        `/DExeName=${exeName}`,
        `/DStageDir=${stage}`,
        `/DOutputDir=${dist}`,
        ...(icon && fs.existsSync(icon) ? [`/DIconFile=${icon}`] : []),
        path.join(PROJECT, "installer", "setup.iss"),
      ];
      const r = spawnSync(iscc, args, { encoding: "utf8", windowsHide: true });
      if (r.status !== 0) throw new Error(`Instalator się nie zbudował:\n${r.stdout}${r.stderr}`);
      console.log(`Instalator: ${path.join(dist, `${manifest.id}-${version}-setup.exe`)}`);
    }
  }
  return { version, zip: path.join(channel, file), stage };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const opt = (name) => {
    const i = argv.indexOf(name);
    return i > -1 ? argv[i + 1] : null;
  };
  const root = path.resolve(opt("--root") || PROJECT);
  const key = opt("--key") ? path.resolve(opt("--key")) : null;
  try {
    if (argv[0] === "keygen") keygen({ root, key, force: argv.includes("--force") });
    else
      release({
        root,
        channel: path.resolve(opt("--channel") || path.join(root, "dist", "channel")),
        key,
        withNode: argv.includes("--node"),
        setup: !argv.includes("--no-setup"),
      });
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = { signRelease, verifyRelease, compareVersions, releaseJson, defaultKey, blocked, release, sha256File, unixPackage };
