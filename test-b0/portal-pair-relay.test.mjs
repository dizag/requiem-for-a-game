// portal-pair-relay.test.mjs — the portals in pairs through a real relay
// (port 8975, this file's own child): two players in two mazes side by side.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = require("ws");
const Core = await import("./fixtures/core.mjs");
const RULES = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0).toString(16).padStart(8, "0");
const PORT = 8975;
const relay = spawn(process.execPath, ["net-server.js"], {
  cwd: ROOT, env: { ...process.env, PAC_PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
const socks = [];
after(() => { for (const c of socks) c.ws.terminate(); relay.kill("SIGKILL"); });

const up = new Promise((res, rej) => {
  const to = setTimeout(() => rej(new Error("relay did not start")), 8000);
  relay.stdout.on("data", (b) => { if (String(b).includes("HOST SERVER")) { clearTimeout(to); res(); } });
});
function client(id) {
  return new Promise((res, rej) => {
    const c = { msgs: [], ws: new WebSocket("ws://127.0.0.1:" + PORT + "/room") };
    socks.push(c);
    c.ws.on("error", rej).on("message", (b) => c.msgs.push(JSON.parse(String(b)))).on("open", () => res(c));
    c.send = (m) => c.ws.send(JSON.stringify({ id, ...m }));
  });
}
async function heard(c, pred, ms = 3000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 15))) {
    const m = c.msgs.find(pred);
    if (m) return m;
  }
  return null;
}
// this player seated in its own maze
async function atHome(id) {
  const c = await client(id);
  c.send({ t: "home" });
  const home = await heard(c, (m) => m.t === "home");
  c.send({ t: "create", room: home.code, conquest: true, map: home.map, proto: 1, rules: RULES, worldOpts: { mode: "conquest" } });
  assert.ok(await heard(c, (m) => m.t === "welcome"), "the maze of " + id + " did not open");
  return { c, home };
}

test("two mazes side by side: a ship near the E portal lights the neighbour's W one, and it goes off when the ship is gone", async () => {
  await up;
  const a = await atHome("pair-a"), b = await atHome("pair-b");
  assert.deepEqual([b.home.x - a.home.x, b.home.y - a.home.y], [1, 0], "b is not a's E neighbour");
  a.c.send({ t: "near", sides: ["E"] });
  const on = await heard(b.c, (m) => m.t === "gateNear");
  assert.deepEqual(on, { t: "gateNear", sides: ["W"] });
  a.c.ws.terminate();                                     // no goodbye: the relay forgets it by itself
  assert.ok(await heard(b.c, (m) => m.t === "gateNear" && m.sides.length === 0, 5000), "it stayed lit");
  assert.equal(b.c.msgs.filter((m) => m.t === "gateNear").length, 2);
});
