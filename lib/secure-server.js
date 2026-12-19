"use strict";

const crypto = require("crypto");
const fs = require("fs");
const https = require("https");
const os = require("os");
const path = require("path");
const x509 = require("./x509");
const { tr } = require("./i18n");

class SecureServer {
  constructor({ dir, port, app, wss, addresses, hostname = os.hostname(), log = (m) => console.log(m) }) {
    Object.assign(this, { dir, port, app, wss, addresses, hostname, log });
    this.srv = null;
    this.timer = null;
    this.info = null;
  }

  get listening() {
    return Boolean(this.srv?.listening);
  }

  get fingerprint() {
    return this.info?.fingerprint || "";
  }

  makeCerts() {
    return x509.ensureCerts(this.dir, { hostname: this.hostname, addresses: this.addresses(), label: this.hostname });
  }

  caDer() {
    if (this.info?.caDer) return this.info.caDer;
    try {
      return new crypto.X509Certificate(fs.readFileSync(path.join(this.dir, "ca.pem"), "utf8")).raw;
    } catch {
      return null;
    }
  }

  urls() {
    const name = this.hostname.toLowerCase().replace(/[^a-z0-9-]/g, "");
    const ips = this.addresses({ withVirtual: false }).filter(x509.privateIp);
    return [...(name ? [`https://${name}.local:${this.port}`] : []), ...ips.map((a) => `https://${a}:${this.port}`)];
  }

  start() {
    if (this.srv) return this.srv.ready || Promise.resolve("");
    let c;
    try {
      c = this.makeCerts();
    } catch (err) {
      console.error(`   ${tr`Bezpieczny adres: nie udało się przygotować certyfikatu (${err.message})`}`);
      return Promise.resolve(tr("Nie udało się przygotować certyfikatu"));
    }
    this.info = { caDer: c.caDer, fingerprint: c.fingerprint };
    const srv = https.createServer({ key: c.key, cert: c.cert, minVersion: "TLSv1.2" }, this.app);
    srv.on("upgrade", (req, socket, head) => this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit("connection", ws, req)));
    srv.on("tlsClientError", () => {});
    srv.ready = new Promise((resolve) => {
      srv.on("error", (err) => {
        const why = err.code === "EADDRINUSE" ? tr`Port ${this.port} zajmuje inny program` : tr("Nie udało się otworzyć bezpiecznego adresu");
        this.log(`   ${tr`Bezpieczny adres nie działa: ${err.code === "EADDRINUSE" ? why : err.message}`}`);
        if (this.srv === srv) {
          this.srv = null;
          clearInterval(this.timer);
        }
        resolve(why);
      });
      srv.listen(this.port, "0.0.0.0", () => {
        this.log(`   ${tr`Bezpieczny adres (telefon, powiadomienia): ${this.urls()[0] || `port ${this.port}`}`}`);
        resolve("");
      });
    });
    this.srv = srv;
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      try {
        const n = this.makeCerts();
        if (n.fresh && this.srv === srv) {
          srv.setSecureContext({ key: n.key, cert: n.cert, minVersion: "TLSv1.2" });
          this.log(`   ${tr("Bezpieczny adres: nowy certyfikat (zmienił się adres komputera)")}`);
        }
      } catch {
      }
    }, 10 * 60e3);
    this.timer.unref?.();
    return srv.ready;
  }

  stop() {
    clearInterval(this.timer);
    this.srv?.close();
    this.srv?.closeAllConnections?.();
    this.srv = null;
    for (const c of this.wss.clients) if (c.viaTls) c.close(1001);
  }
}

module.exports = { SecureServer };
