"use strict";

const { isHomeId } = require("./homeassistant");

class SmartHome {
  constructor({ tuya, home }) {
    this.tuya = tuya;
    this.home = home;
  }

  status() {
    return { ...this.tuya.status(), home: this.home.status() };
  }

  async devices(options) {
    const parts = [this.home, this.tuya].filter((p) => p.configured);
    if (!parts.length) return this.tuya.devices(options);
    const got = await Promise.allSettled(parts.map((p) => p.devices(options)));
    if (got.every((g) => g.status === "rejected")) throw got[0].reason;
    return got.flatMap((g) => (g.status === "fulfilled" ? g.value : []));
  }

  run(action) {
    return isHomeId(action.device) ? this.home.run(action) : this.tuya.run(action);
  }
}

module.exports = { SmartHome };
