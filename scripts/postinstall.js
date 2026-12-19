"use strict";

const path = require("path");
const { spawnSync } = require("child_process");

const STEPS = ["launcher/fetch-webview2.js", "launcher/build.js", "admin/build.js", "audio/build.js"];

if (process.platform === "win32") {
  const failed = STEPS.find((step) => spawnSync(process.execPath, [path.join(__dirname, "..", step), "--if-missing", "--quiet"], { stdio: "inherit" }).status !== 0);
  if (failed) process.exitCode = 1;
}
