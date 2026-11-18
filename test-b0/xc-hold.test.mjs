// xc-hold.test.mjs — siege answers В7: an owner command (XC) a live carrier
// holds XC_HOLD ms without stamping it is dropped; the commander hears
// {t:"XC", id, ok:false}. A stamp after that drop goes nowhere; a timely
// stamp gets no late ok:false. Fix round 1: the XR says the hold, and the
// carrier's adapter (relay-net.js) stamps a carry only within hold/2 of
// receiving it — after that it drops it unstamped, so it never runs a cmd
// the relay threw away.
// The relay is a separate process (node net-server.js, PAC_PORT=8881,
// PAC_XC_HOLD=400 so the 60 s hold shrinks to 400 ms); only that child is
// killed at the end.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRelayNet } from "../src/adapters/net-relay/relay-net.js";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = require("ws");
const Core = await import("./fixtures/core.mjs");

const PORT = 8881;
const HOLD = 400;
const URL = "ws://127.0.0.1:" + PORT + "/room";
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let relay = null;
const socks = [], nets = [];
before(async () => {
  relay = spawn(process.execPath, ["net-server.js"], {
    cwd: ROOT, env: { ...process.env, PAC_DEBUG_OPEN: "1", PAC_PORT: String(PORT), PAC_XC_HOLD: String(HOLD) },
    stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error("relay did not start")), 8000);
    relay.stdout.on("data", (b) => {
      if (String(b).includes("HOST SERVER")) { clearTimeout(to); res(); }
    });
    relay.on("exit", (c) => { clearTimeout(to); rej(new Error("relay exited " + c)); });
  });
});
after(async () => {
  for (const c of socks) { try { c.ws.terminate(); } catch (e) {} }
  for (const n of nets) { try { await n.close(); } catch (e) {} }
  if (relay) { relay.removeAllListeners("exit"); relay.kill("SIGKILL"); }
});

function client(id) {
  return new Promise((res, rej) => {
    const c = { msgs: [], ws: new WebSocket(URL) };
    socks.push(c);
    c.ws.on("error", rej);
    c.ws.on("message", (b) => { try { c.msgs.push(JSON.parse(b.toString())); } catch (e) {} });
    c.send = (m) => c.ws.send(JSON.stringify(id ? { id, ...m } : m));
    c.ws.on("open", () => res(c));
  });
}
async function waitFor(c, pred, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 3000)) {
    const m = c.msgs.find(pred);
    if (m) return m;
    await sleep(15);
  }
  return null;
}
const waitT = (c, t, ms) => waitFor(c, (m) => m.t === t, ms);
const xsOf = (c) => c.msgs.filter((m) => m.t === "X");
const dropsOf = (c) => c.msgs.filter((m) => m.t === "XC" && m.ok === false);
const TPL0 = { k: "tplClear", ghost: 0 };

// a 3-seat owned conquest room (seat 0 the owner, every top at 9); the
// owner then leaves its seat and commands as a watcher -> {b, c, w}
async function commandRoom(code) {
  const ids = ["a", "b", "c"].map((s) => "cid-" + code.toLowerCase() + "-" + s);
  const cs = [];
  for (const id of ids) cs.push(await client(id));
  cs[0].send({ t: "create", room: code, N: 3, proto: 1, rules: RULES_HEX,
               worldOpts: { mode: "conquest", owned: true } });
  await sleep(100);
  for (const c of cs.slice(1)) c.send({ t: "join", room: code, proto: 1, rules: RULES_HEX });
  for (const c of cs) assert.ok(await waitT(c, "welcome"), "no welcome");
  for (const c of cs) c.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });   // tops 9
  for (const c of cs) c.send({ t: "O", tick: 3, r: { k: "owner", seat: 0 }, h: 99 });
  assert.ok(await waitT(cs[0], "owned"), "the owner outcome was not accepted");
  cs[0].send({ t: "leave" });
  await sleep(150);
  const w = await client(ids[0]);
  w.send({ t: "join", room: code, proto: 1, rules: RULES_HEX, watch: true });
  const bun = await waitFor(w, (m) => m.t === "C" && (m.snap || m.refused));
  assert.ok(bun && bun.snap, "no watcher bundle: " + JSON.stringify(bun));
  return { b: cs[1], c: cs[2], w };
}

test("a live carrier that never stamps: the XC drops after XC_HOLD", async () => {
  const { b, c, w } = await commandRoom("XHOLD");
  const t0 = Date.now();
  w.send({ t: "XC", c: TPL0 });
  const xr = await waitT(b, "XR");                  // b (seat 1) carries and ignores it
  assert.ok(xr, "the live carrier got no XR");
  assert.equal(xr.hold, HOLD, "the XR does not say the relay's hold");
  const drop = await waitFor(w, (m) => m.t === "XC", 1500);
  const dt = Date.now() - t0;
  assert.deepEqual(drop, { t: "XC", id: xr.id, ok: false }, "the held XC was not dropped");
  assert.ok(dt >= HOLD - 50 && dt <= 1500, "dropped at " + dt + " ms, not at ~" + HOLD);
  assert.equal(c.msgs.some((m) => m.t === "XR"), false, "a dropped XC was re-handed");
});

test("a stamp after the hold drop is not relayed", async () => {
  const { b, c, w } = await commandRoom("XLATE");
  w.send({ t: "XC", c: TPL0 });
  const xr = await waitT(b, "XR");
  assert.ok(xr, "the live carrier got no XR");
  assert.ok(await waitFor(w, (m) => m.t === "XC" && m.ok === false, 1500), "the held XC was not dropped");
  b.send({ t: "X", tick: 10, ref: xr.id });
  await sleep(300);
  assert.deepEqual(xsOf(w), [], "the commander got a stamp of a dropped XC");
  assert.deepEqual(xsOf(c), [], "a seat got a stamp of a dropped XC");
});

test("a timely stamp gets no late ok:false", async () => {
  const { b, c, w } = await commandRoom("XSTMP");
  w.send({ t: "XC", c: TPL0 });
  const xr = await waitT(b, "XR");
  assert.ok(xr, "the live carrier got no XR");
  b.send({ t: "X", tick: 10, ref: xr.id });
  const x = await waitFor(w, (m) => m.t === "X");
  assert.deepEqual(x, { t: "X", tick: 10, seat: 0, c: TPL0 }, "the stamp was not relayed");
  assert.ok(await waitFor(c, (m) => m.t === "X"), "the other seat got no stamp");
  await sleep(2 * HOLD);
  assert.deepEqual(dropsOf(w), [], "a stamped XC got a late ok:false");
});

// ---- fix round 1: the carrier's adapter checks the hold itself ----
async function until(pred, ms, what) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error("timeout: " + what);
    await sleep(5);
  }
}
// an adapter on a fake clock (clock.t ms) that records what it delivers
function adapter(id, clock) {
  const net = createRelayNet({ url: URL, id: id, rulesHex: RULES_HEX, WebSocket: WebSocket,
                               wireMax: 100000, now: () => clock.t });
  nets.push(net);
  const rec = { net: net, cmds: [], carried: [] };
  net.onTick((tick, codes, cmds) => { for (const e of cmds) rec.cmds.push([tick, e[0], e[1]]); });
  return rec;
}
// a lone-seat owned conquest maze (the carrier, on a fake clock) and its
// owner's watcher tab (the commander); the commander's XC is waiting in
// the carrier's queue (no onCarry yet) -> {a, w, clock, stop}
async function carriedNet(code, id) {
  const clock = { t: 1000 };
  const a = adapter(id, clock);
  await a.net.open(code, { create: true, mode: "conquest", worldOpts: { mode: "conquest" } });
  const iv = setInterval(() => { a.net.pump(4); if (w) w.net.pump(4); }, 4);
  let w = null;
  const stop = () => clearInterval(iv);
  assert.equal(a.net.sendOutcome(0, { k: "conquered" }, 0), true);
  await until(() => a.net.status().owned === true, 5000, "owned");
  w = adapter(id, { t: 0 });
  await w.net.open(code, { watch: true, mode: "conquest" });
  assert.equal(w.net.sendCmd(TPL0), true, "the commander's XC left");
  await until(() => a.net.status().carrying === 1, 3000, "the carrier got the XR");
  return { a, w, clock, stop };
}
const carryTo = (a) => a.net.onCarry((req) => {
  const tk = a.net.sendCmdAs(req.seat, req.c, req.id);
  a.carried.push([req.id, tk]);
  return tk;
});

test("adapter: a carry past half its hold is dropped unstamped", async () => {
  const { a, w, clock, stop } = await carriedNet("XADRP", "cid-xadrp-0000-4000-8000-000000000001");
  try {
    clock.t += HOLD / 2 + 1;                       // past hold/2 on the carrier's clock
    carryTo(a);
    await sleep(2 * HOLD);
    assert.deepEqual(a.carried, [], "a carry past hold/2 was handed to the app");
    assert.equal(a.net.status().carrying, 0, "the stale carry is still queued");
    assert.deepEqual(a.cmds, [], "the carrier ran a cmd the relay dropped");
    assert.equal(w.net.status().xcDropped, 1, "the relay did not drop the held XC");
    assert.equal(a.net.status().dead, false, a.net.status().msg);
  } finally { stop(); }
});

test("adapter: a carry within half its hold is stamped and runs on both", async () => {
  const { a, w, clock, stop } = await carriedNet("XAOK", "cid-xaok-0000-4000-8000-000000000002");
  try {
    clock.t += HOLD / 2 - 1;                       // still within hold/2
    carryTo(a);
    await until(() => a.carried.length === 1, 1000, "the carry was handed to the app");
    const tk = a.carried[0][1];
    assert.equal(typeof tk, "number", "the carry was not stamped");
    await until(() => a.cmds.length === 1 && w.cmds.length === 1, 3000, "the cmd ran on both");
    assert.deepEqual(a.cmds, [[tk, 0, TPL0]]);
    assert.deepEqual(w.cmds, [[tk, 0, TPL0]]);
    await sleep(2 * HOLD);
    assert.equal(w.net.status().xcDropped, 0, "a stamped XC got a late ok:false");
  } finally { stop(); }
});
