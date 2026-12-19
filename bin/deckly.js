#!/usr/bin/env node
"use strict";

require("../lib/cli")
  .main(process.argv.slice(2))
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
