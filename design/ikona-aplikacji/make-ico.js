const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const WebSocket = require(path.join(__dirname, "..", "..", "node_modules", "ws"));
const SCR = require("os").tmpdir();
fs.mkdirSync(path.join(SCR, "ico"), { recursive: true });
const OUT = process.argv[2];
const G = [
  [16, 0, 3, 4, 2, 4, 1.2],
  [20, 0, 4, 5, 2, 5, 1.4],
  [24, 0, 5, 6, 2, 6, 1.7],
  [32, 0, 7, 8, 2, 8, 2.2],
  [40, 0, 8, 11, 2, 10, 3],
  [48, 0, 10, 12, 4, 12, 3.4],
  [64, 0, 13, 17, 4, 15, 4.6],
  [256, 0, 52, 68, 16, 58, 18],
];
const svgFor = ([s, m, p, t, g, R, r]) => {
  const a = m + p, b = a + t + g;
  const tile = (x, y, op) => `<rect x="${x}" y="${y}" width="${t}" height="${t}" rx="${r}" fill="#0b0e14" fill-opacity="${op}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" shape-rendering="geometricPrecision">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22d3ee"/><stop offset="1" stop-color="#a78bfa"/></linearGradient>
<linearGradient id="h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.18"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
<rect x="${m}" y="${m}" width="${s - 2 * m}" height="${s - 2 * m}" rx="${R}" fill="url(#g)"/>
<rect x="${m}" y="${m}" width="${s - 2 * m}" height="${s - 2 * m}" rx="${R}" fill="url(#h)"/>
${tile(a, a, 0.92)}${tile(b, a, 0.34)}${tile(a, b, 0.34)}${tile(b, b, 0.92)}
</svg>`;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const PORT = 9343;
  const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(SCR, `chrome-ico2-${Date.now()}`)}`, "--no-first-run", "--hide-scrollbars", "--force-device-scale-factor=1", "about:blank"], { stdio: "ignore" });
  let tabs; for (let i = 0; i < 60 && !tabs; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch { await sleep(250); } }
  const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl, { perMessageDeflate: false }); await new Promise((r) => ws.on("open", r));
  let seq = 0; const pend = new Map(); ws.on("message", (d) => { const m = JSON.parse(d); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const S = (method, params = {}) => new Promise((r) => { const id = ++seq; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  await S("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  const pngs = [];
  for (const geo of G) {
    const s = geo[0];
    const svg = svgFor(geo);
    if (s === 256) fs.writeFileSync(path.join(SCR, "ico", "app-plate.svg"), svg);
    await S("Emulation.setDeviceMetricsOverride", { width: s, height: s, deviceScaleFactor: 1, mobile: false });
    await S("Page.navigate", { url: "data:text/html;base64," + Buffer.from(`<!doctype html><body style="margin:0;background:transparent">${svg}</body>`).toString("base64") });
    await sleep(300);
    const r = await S("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: s, height: s, scale: 1 } });
    const buf = Buffer.from(r.result.data, "base64");
    fs.writeFileSync(path.join(SCR, "ico", `new-${s}.png`), buf);
    pngs.push([s, buf]);
  }
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach(([s, buf], i) => {
    const o = 6 + i * 16;
    head[o] = s >= 256 ? 0 : s; head[o + 1] = s >= 256 ? 0 : s;
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(buf.length, o + 8); head.writeUInt32LE(off, o + 12);
    off += buf.length;
  });
  fs.writeFileSync(OUT, Buffer.concat([head, ...pngs.map((p) => p[1])]));
  console.log("zapisano", OUT, off);
  ws.close(); chrome.kill(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
