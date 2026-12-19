"use strict";

const IDS = { win32: "windows", darwin: "macos", linux: "linux" };
const PLATFORM = IDS[process.platform] || "linux";

const log = (m) => console.log(`   ${m}`);

function createComputer(id = PLATFORM, opts = {}) {
  if (id === "windows") return require("./windows").createWindows({ log, ...opts });
  if (id === "macos") return require("./macos").createMac({ log, ...opts });
  return require("./linux").createLinux({ log, ...opts });
}

const computer = createComputer();

module.exports = { PLATFORM, computer, createComputer };
