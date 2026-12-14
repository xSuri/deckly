"use strict";

const { systemTask } = require("./fans");

async function main() {
  let result;
  try {
    result = await systemTask().remove();
  } catch (err) {
    result = `error ${err?.message || err}`;
  }
  console.log(`Odinstalowanie: tryb administratora ${result}`);
}

main().then(() => process.exit(0));
