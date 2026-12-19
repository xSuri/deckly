"use strict";

const fs = require("fs");
const path = require("path");
const i18n = require("./i18n");
const { dataDir } = require("./desktop");
const { systemTask } = require("./fans");

function savedLang() {
  try {
    return fs.readFileSync(path.join(dataDir(), "language.txt"), "utf8").trim();
  } catch {
    return "auto";
  }
}

async function main() {
  i18n.setLang(i18n.resolveLang(savedLang()));
  let result;
  try {
    result = await systemTask().remove();
  } catch (err) {
    result = `error ${err?.message || err}`;
  }
  console.log(`Uninstall: administrator mode ${result}`);
}

main().then(() => process.exit(0));
