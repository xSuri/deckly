"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { HomeAssistant, homeUrl, isHomeId, readDevice } = require("../lib/homeassistant");
const { SmartHome } = require("../lib/smarthome");
const { validateAction } = require("../lib/validate");

const TOKEN = "eyJhbGciOiJIUzI1NiJ9.dGVzdA.abcdefghijk";
const LAMP = { entity_id: "light.salon", state: "on", attributes: { friendly_name: "Salon", supported_color_modes: ["color_temp", "hs"], color_mode: "hs", brightness: 128, rgb_color: [255, 0, 0], hs_color: [0, 100] } };
const STATES = [
  { entity_id: "sensor.temperatura", state: "21", attributes: {} },
  { entity_id: "lock.drzwi", state: "locked", attributes: {} },
  { entity_id: "alarm_control_panel.dom", state: "armed_away", attributes: {} },
  { entity_id: "scene.film", state: "2026", attributes: { friendly_name: "Film" } },
  { entity_id: "cover.brama", state: "closed", attributes: { friendly_name: "Brama" } },
  { entity_id: "switch.gniazdko", state: "unavailable", attributes: {} },
  LAMP,
];

async function house(t) {
  const calls = [];
  const box = { calls, states: structuredClone(STATES), status: 0 };
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const json = (status, data) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
    if (box.status) return res.writeHead(box.status, { location: "http://127.0.0.1:1/" }).end();
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(401, {});
    if (req.url === "/api/states") return json(200, box.states);
    if (req.url.startsWith("/api/states/")) {
      const s = box.states.find((x) => x.entity_id === req.url.slice(12));
      return s ? json(200, s) : json(404, {});
    }
    calls.push([req.url.replace("/api/services/", ""), JSON.parse(body)]);
    json(200, []);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-ha-"));
  t.after(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  box.url = `http://127.0.0.1:${server.address().port}`;
  box.file = path.join(dir, "ha.json");
  box.home = new HomeAssistant({ file: box.file });
  return box;
}

test("Home Assistant: adres i identyfikatory", () => {
  assert.equal(homeUrl("homeassistant.local"), "http://homeassistant.local:8123");
  assert.equal(homeUrl("https://dom.example/lovelace/0"), "https://dom.example");
  for (const wrong of ["", "ftp://x", "http://jan:haslo@x"]) assert.throws(() => homeUrl(wrong), { status: 400 });
  assert.ok(isHomeId("ha-light-salon"));
  for (const wrong of ["ha-lock-drzwi", "ha-light-../x", "ha-light-", "light.salon", "ha-alarm_control_panel-dom"]) assert.equal(isHomeId(wrong), false, wrong);
  const long = `ha-switch-${"a".repeat(90)}`;
  assert.equal(validateAction({ type: "smart", device: long, op: "toggle" }).device, long);
  assert.throws(() => validateAction({ type: "smart", device: "a".repeat(90), op: "toggle" }));
});

test("Home Assistant: lista bez zamków i alarmów, z tym, co umie urządzenie", async (t) => {
  const h = await house(t);
  await assert.rejects(h.home.connect({ url: h.url, token: "zly.token.ktory.jest.dlugi" }), /token/i);
  assert.equal(fs.existsSync(h.file), false, "zły token nie zostaje na dysku");
  const list = await h.home.connect({ url: h.url, token: TOKEN });
  assert.deepEqual(list.map((d) => d.id), ["ha-light-salon", "ha-switch-gniazdko", "ha-cover-brama", "ha-scene-film"]);
  const [lamp, plug, gate, scene] = list;
  assert.deepEqual([lamp.caps.colour, lamp.caps.bright, lamp.caps.modes, lamp.state], [true, true, ["white", "colour"], { on: true, level: 50, color: "#ff0000", mode: "colour" }]);
  assert.deepEqual([plug.online, plug.caps.bright, gate.state.on, gate.caps.cover, scene.caps.run, scene.state.on], [false, false, false, true, true, null]);
  assert.equal(JSON.stringify([h.home.status(), list]).includes(TOKEN), false);
  assert.equal(new HomeAssistant({ file: h.file }).configured, true);
  h.home.disconnect();
  assert.equal(fs.existsSync(h.file), false);
  await assert.rejects(h.home.run({ device: "ha-light-salon", op: "on" }), { status: 409 });
});

test("Home Assistant: działania trafiają do właściwej usługi", async (t) => {
  const h = await house(t);
  await h.home.connect({ url: h.url, token: TOKEN });
  const run = async (device, op, extra = {}) => {
    h.calls.length = 0;
    await h.home.run({ device, op, ...extra });
    return h.calls[0];
  };
  const id = { entity_id: "light.salon" };
  assert.deepEqual(await run("ha-light-salon", "toggle"), ["light/turn_off", id]);
  assert.deepEqual(await run("ha-light-salon", "brighter", { step: 20 }), ["light/turn_on", { ...id, brightness_pct: 70 }]);
  assert.deepEqual(await run("ha-light-salon", "color", { color: "#00ff80", level: 40 }), ["light/turn_on", { ...id, rgb_color: [0, 255, 128], brightness_pct: 40 }]);
  assert.deepEqual(await run("ha-light-salon", "cycle"), ["light/turn_on", { ...id, hs_color: [30, 100] }]);
  assert.deepEqual(await run("ha-light-salon", "white"), ["light/turn_on", { ...id, color_temp_kelvin: 3500 }]);
  assert.deepEqual(await run("ha-cover-brama", "open"), ["cover/open_cover", { entity_id: "cover.brama" }]);
  assert.deepEqual(await run("ha-cover-brama", "toggle"), ["cover/toggle", { entity_id: "cover.brama" }]);
  assert.deepEqual(await run("ha-scene-film", "run"), ["scene/turn_on", { entity_id: "scene.film" }]);
  await assert.rejects(h.home.run({ device: "ha-switch-gniazdko", op: "on" }), /offline/);
  await assert.rejects(h.home.run({ device: "ha-scene-film", op: "off" }), { status: 400 });
  await assert.rejects(h.home.run({ device: "ha-light-salon", op: "sleep" }), { status: 400 });
  await assert.rejects(h.home.run({ device: "ha-lock-drzwi", op: "on" }), { status: 400 });
  h.states.find((s) => s.entity_id === "light.salon").state = "off";
  assert.equal(await run("ha-light-salon", "dimmer"), undefined, "zgaszonej lampy nie przyciemnia");
});

test("Home Assistant: przekierowanie nie wynosi tokenu, a brak odpowiedzi ma jasny opis", async (t) => {
  const h = await house(t);
  await h.home.connect({ url: h.url, token: TOKEN });
  h.status = 302;
  await assert.rejects(h.home.devices({ refresh: true }), /302/);
  h.home.creds.url = "http://127.0.0.1:1";
  await assert.rejects(h.home.devices({ refresh: true }), { status: 504 });
});

test("Smarthome: awaria jednego źródła nie chowa drugiego", async () => {
  const lamp = readDevice(LAMP);
  const ran = [];
  const source = (name, devices, configured = true) => ({ configured, status: () => ({ configured }), devices: async () => { if (devices instanceof Error) throw devices; return devices; }, run: async () => ran.push(name) });
  const hub = (tuya, home) => new SmartHome({ tuya, home });
  assert.deepEqual(await hub(source("tuya", new Error("x")), source("ha", [lamp])).devices(), [lamp]);
  assert.equal((await hub(source("tuya", [{ id: "a" }]), source("ha", [lamp])).devices()).length, 2);
  await assert.rejects(hub(source("tuya", new Error("tuya")), source("ha", [], false)).devices(), /tuya/);
  const both = hub(source("tuya", []), source("ha", []));
  await both.run({ device: "bf1234567890" });
  await both.run({ device: "ha-light-salon" });
  assert.deepEqual(ran, ["tuya", "ha"]);
});
