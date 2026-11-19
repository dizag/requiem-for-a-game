// lockstep-dispatch.test.mjs — SOLID split Task 10, fix round 1: the
// relay's table of round messages (start/resume/leave/X/I/N/F/H/p) takes
// only a string t. The old `m.t === "X"` chain matched nothing for
// {t:["X"]} or {t:["I"]}: such a message is dropped silently, never
// archived or forwarded. In-process relay (startServer) on port 8897.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { WebSocket } = require("ws");
const { startServer } = require("../net-server.js");
const Core = await import("./fixtures/core.mjs");

const PORT = 8897;
const URL = "ws://127.0.0.1:" + PORT + "/room";
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let srv = null;
const socks = [];
before(async () => { srv = await startServer(PORT); });
after(async () => {
  for (const c of socks) { try { c.ws.terminate(); } catch (e) {} }
  if (srv) await new Promise((res) => { srv.close(() => res()); srv.closeAllConnections?.(); });
});

function client(id) {
  return new Promise((res, rej) => {
    const c = { msgs: [], ws: new WebSocket(URL) };
    socks.push(c);
    c.ws.on("error", rej);
    c.ws.on("message", (b) => { try { c.msgs.push(JSON.parse(b.toString())); } catch (e) {} });
    c.send = (m) => c.ws.send(JSON.stringify({ id, ...m }));
    c.ws.on("open", () => res(c));
  });
}
async function waitT(c, t, ms = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const m = c.msgs.find((q) => q.t === t);
    if (m) return m;
    await sleep(15);
  }
  return null;
}

test("a message whose t is not a string is dropped, not dispatched", async () => {
  const a = await client("cid-dsp-a"), b = await client("cid-dsp-b");
  a.send({ t: "create", room: "DSPROOM", N: 2, proto: 1, rules: RULES_HEX });
  await sleep(100);
  b.send({ t: "join", room: "DSPROOM", proto: 1, rules: RULES_HEX });
  assert.ok(await waitT(a, "welcome")); assert.ok(await waitT(b, "welcome"));
  a.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });   // a's top 9
  b.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  assert.ok(await waitT(b, "I"), "the string I is forwarded");
  await sleep(100);
  b.msgs.length = 0;
  a.send({ t: ["X"], tick: 10, c: { k: "own" } });
  a.send({ t: ["I"], tick: 10, codes: new Array(10).fill(0) });
  a.send({ t: ["F"], tick: 10, code: 0 });
  await sleep(250);
  assert.deepEqual(b.msgs, [], "a non-string t reached the peer");
  // the same X with a string t still goes through
  a.send({ t: "X", tick: 10, c: { k: "own" } });
  assert.deepEqual(await waitT(b, "X"), { t: "X", tick: 10, seat: 0, c: { k: "own" } });
});
