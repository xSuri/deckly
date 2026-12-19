"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { release, verifyRelease, compareVersions, sha256File, blocked } = require("./release");
const { smoke } = require("./smoke");

const root = path.join(__dirname, "..");
const dist = path.join(root, "dist");
const channel = path.join(dist, "publish");
const tar = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

function run(command, args, { allowFail = false, inherit = false } = {}) {
  const result = spawnSync(command, args, { cwd: root, encoding: "utf8", windowsHide: true, stdio: inherit ? "inherit" : "pipe" });
  if (result.status !== 0 && !allowFail) {
    throw new Error(`${command} ${args.slice(0, 3).join(" ")}: ${(result.stderr || result.error?.message || `kod ${result.status}`).trim()}`);
  }
  return { ok: result.status === 0, out: (result.stdout || "").trim() };
}

const git = (...args) => run("git", args).out;

function preflight(version, notesFile) {
  if (!notesFile || !fs.existsSync(notesFile)) throw new Error("Podaj opis wydania: npm run publish:release -- --notes <plik.md>");
  if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") throw new Error("Wydanie robimy z gałęzi main.");
  if (git("status", "--porcelain")) throw new Error("Są niezapisane zmiany. Paczka powstaje z plików na dysku, więc najpierw je zapisz albo cofnij.");
  git("fetch", "--quiet", "origin", "main");
  const head = git("rev-parse", "HEAD");
  if (head !== git("rev-parse", "origin/main")) throw new Error("Lokalny main różni się od main na GitHubie.");
  if (git("ls-remote", "--tags", "origin", `refs/tags/v${version}`)) throw new Error(`Wydanie v${version} już istnieje. Podnieś wersję w package.json.`);
  const latest = run("gh", ["release", "view", "--json", "tagName", "--jq", ".tagName"]).out.replace(/^v/, "");
  if (compareVersions(version, latest) <= 0) throw new Error(`Na GitHubie jest już ${latest}, a w package.json ${version}. Podnieś wersję.`);
  checkModules();
  return head;
}

function checkModules() {
  const wanted = readJson(path.join(root, "package-lock.json")).packages;
  const installed = readJson(path.join(root, "node_modules", ".package-lock.json")).packages;
  const names = new Set([...Object.keys(wanted), ...Object.keys(installed)].filter(Boolean));
  const different = [...names].filter((name) => wanted[name]?.version !== installed[name]?.version || wanted[name]?.integrity !== installed[name]?.integrity);
  if (different.length) throw new Error(`node_modules różni się od package-lock.json (${different.slice(0, 5).join(", ")}). Uruchom npm ci.`);
}

async function startPackage(archive, node) {
  const dir = path.join(channel, "smoke");
  fs.mkdirSync(dir, { recursive: true });
  try {
    run(tar, ["-xf", archive, "-C", dir]);
    await smoke({ dir, node: node ? path.join(dir, ...node) : process.execPath });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

function checkPackage(zip) {
  const names = run(tar, ["-tf", zip]).out.split(/\r?\n/);
  const forbidden = names.filter((name) => !name.startsWith("node_modules/") && blocked(path.posix.basename(name)));
  if (forbidden.length) throw new Error(`W paczce są pliki, których nie wolno wydać: ${forbidden.join(", ")}`);
}

function releaseFiles(manifest, version) {
  const files = [
    path.join(channel, "release.json"),
    path.join(channel, "release.json.sig"),
    path.join(channel, `${manifest.id.toLowerCase()}-${version}.zip`),
    path.join(dist, `${manifest.id}-${version}-setup.exe`),
    path.join(channel, `${manifest.id.toLowerCase()}-${version}-unix.tar.gz`),
    path.join(channel, "install.sh"),
  ];
  const missing = files.filter((file) => !fs.existsSync(file));
  if (missing.length) throw new Error(`Brakuje plików wydania: ${missing.map((file) => path.basename(file)).join(", ")}`);
  const [json, signature, zip, , unix] = files;
  const bytes = fs.readFileSync(json);
  if (!verifyRelease(bytes, fs.readFileSync(signature, "utf8").trim(), manifest.update.publicKey)) throw new Error("Podpis wydania się nie zgadza.");
  const info = JSON.parse(bytes.toString("utf8"));
  if (info.version !== version || info.sha256 !== sha256File(zip) || info.unix?.sha256 !== sha256File(unix)) throw new Error("release.json nie pasuje do paczki.");
  checkPackage(zip);
  checkPackage(unix);
  return files;
}

async function checkChannel(url, version) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetch(`${url}/release.json`, { cache: "no-store" }).catch(() => null);
    const info = response?.ok ? await response.json().catch(() => null) : null;
    if (info?.version === version) return;
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  throw new Error("Wydanie jest na GitHubie, ale kanał aktualizacji nie podaje jeszcze nowej wersji. Sprawdź go za kilka minut.");
}

async function main() {
  const argv = process.argv.slice(2);
  const at = argv.indexOf("--notes");
  const notesFile = at > -1 && argv[at + 1] ? path.resolve(argv[at + 1]) : "";
  const manifest = readJson(path.join(root, "app.json"));
  const { version } = readJson(path.join(root, "package.json"));

  const head = preflight(version, notesFile);
  run(process.execPath, ["--test"], { inherit: true });
  fs.rmSync(channel, { recursive: true, force: true });
  release({ root, channel, key: null, withNode: true, setup: true });
  const files = releaseFiles(manifest, version);
  await startPackage(files[2], ["runtime", "node.exe"]);
  await startPackage(files[4]);
  if (argv.includes("--dry-run")) {
    console.log(`Próba udana: ${files.map((file) => path.basename(file)).join(", ")}. Nic nie zostało opublikowane.`);
    return;
  }

  const notes = fs.readFileSync(notesFile, "utf8").replaceAll("{{version}}", version).replaceAll("{{sha256}}", sha256File(files[3]));
  const ready = path.join(os.tmpdir(), `${manifest.id}-${version}-notes.md`);
  fs.writeFileSync(ready, notes);
  try {
    run("gh", ["release", "create", `v${version}`, ...files, "--target", head, "--title", `${manifest.name} ${version}`, "--notes-file", ready]);
  } finally {
    fs.rmSync(ready, { force: true });
  }
  await checkChannel(manifest.update.channel, version);
  console.log(`Wydano ${manifest.name} ${version}: ${manifest.update.channel.replace(/\/latest\/download$/, `/tag/v${version}`)}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
