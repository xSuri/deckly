"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { undefinedNames } = require("./undefined-names");

const root = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const publicDir = path.join(root, "public");
const NODE_SOURCES = ["server.js", "actions.js", "bin", "lib", "scripts", "launcher", "admin", "audio"];
const CJS_PARAMS = ["exports", "require", "module", "__filename", "__dirname"];
const SCRIPTABLE = ["Color", "DrawContext", "FileManager", "Font", "ListWidget", "Path", "Point", "Rect", "Script", "Size", "args", "config"];
const KNOWN_NAMES = { "lib/widget.js": SCRIPTABLE };
const DYNAMIC_IMPORT = /\bimport\(\s*["']([^"']+)["']\s*\)/g;

const errors = [];
const modules = new Map();
const relative = (file) => path.relative(root, file).replaceAll("\\", "/");

function jsFiles(target) {
  if (!fs.existsSync(target)) return [];
  if (fs.statSync(target).isFile()) return target.endsWith(".js") ? [target] : [];
  return fs.readdirSync(target, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : jsFiles(path.join(target, entry.name));
    return entry.name.endsWith(".js") ? [path.join(target, entry.name)] : [];
  });
}

function resolveImport(specifier, fromFile) {
  if (specifier.startsWith("/")) return path.join(publicDir, specifier);
  if (specifier.startsWith(".")) return path.resolve(path.dirname(fromFile), specifier);
  throw new Error(`nieznany import ${specifier}`);
}

function loadModule(file) {
  if (modules.has(file)) return modules.get(file);
  if (!fs.existsSync(file)) throw new Error(`brak pliku ${relative(file)}`);
  const loaded = new vm.SourceTextModule(fs.readFileSync(file, "utf8"), { identifier: file });
  modules.set(file, loaded);
  return loaded;
}

function checkNames(file, panel) {
  const missing = undefinedNames(fs.readFileSync(file, "utf8"), { panel, known: KNOWN_NAMES[relative(file)] });
  if (missing.length) throw new Error(`nieznana nazwa ${missing.map(({ name, line }) => `${name} (wiersz ${line})`).join(", ")}`);
}

function checkNodeSource(file) {
  const source = fs.readFileSync(file, "utf8").replace(/^#!.*/, "");
  vm.compileFunction(source, CJS_PARAMS, { filename: file });
  checkNames(file, false);
}

async function checkPanelModule(file) {
  const loaded = loadModule(file);
  if (loaded.status === "unlinked") {
    await loaded.link((specifier, parent) => loadModule(resolveImport(specifier, parent.identifier)));
  }
  for (const [, specifier] of fs.readFileSync(file, "utf8").matchAll(DYNAMIC_IMPORT)) {
    if (!fs.existsSync(resolveImport(specifier, file))) throw new Error(`brak pliku dla import("${specifier}")`);
  }
  checkNames(file, true);
}

async function collect(files, check) {
  for (const file of files) {
    try {
      await check(file);
    } catch (err) {
      errors.push(`${relative(file)}: ${err.message}`);
    }
  }
}

async function main() {
  const nodeFiles = NODE_SOURCES.flatMap((entry) => jsFiles(path.join(root, entry)));
  const panelFiles = jsFiles(publicDir);
  await collect(nodeFiles, checkNodeSource);
  await collect(panelFiles, checkPanelModule);
  for (const line of errors) console.error(line);
  console.log(`Sprawdzone pliki: ${nodeFiles.length + panelFiles.length}, błędy: ${errors.length}`);
  process.exitCode = errors.length ? 1 : 0;
}

main();
