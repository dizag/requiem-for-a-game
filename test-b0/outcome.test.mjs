// outcome.test.mjs — siege Task 8: results as {t:"O"} (net §6.5) and the
// commander's command carried by a seat (net §6.2), end to end.
//  1. core: w.out is cleared at the start of every tick, the conquest win
//     pushes {k:"conquered"}, and w.out is in neither serialize nor the hashes;
//  2. relay: the win is {t:"O", tick, r:{k:"conquered"}, h} — the old
//     {t:"conquered"} is gone (named contract change); a room born from
//     conquest has ownerSeat 0;
//  3. relay: O from every live seat must agree (r and h) — a forged O
//     closes the room as a desync (outcome.mismatch); a seat silent for
//     O_WAIT is not counted; a malformed O is ignored;
//  4. app: the loop sends O from w.out, and again after a bundle that
//     replayed the win; a carry request goes to net.sendCmdAs;
//  5. end to end: two seats and the watching owner (createLoop + the relay
//     adapter + replayBundle); the owner's tpl goes out as XC, a seat
//     carries it, the command lands on the same tick everywhere and the
//     wireHash agrees on every common tick.
// Own relay on PORT 8836, killed by PID.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLoop } from "../src/app/loop.js";
import { createRelayNet } from "../src/adapters/net-relay/relay-net.js";
import { replayBundle } from "../src/adapters/net-relay/catchup.js";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = require("ws");
const Core = await import("../src/core/index.js");

const PORT = 8836;
const URL = "ws://127.0.0.1:" + PORT + "/room";
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CQ = { mode: "conquest" };
const OWN_OPTS = { mode: "conquest", owned: true };

let relay = null;
const socks = [], nets = [];
before(async () => {
  relay = spawn(process.execPath, ["net-server.js"], {
    cwd: ROOT, env: { ...process.env, PAC_PORT: String(PORT), PAC_LOBBY: "30000" },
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
const debugRoom = async (code) => {
  const d = await (await fetch("http://127.0.0.1:" + PORT + "/debug?room=" + code + "&n=0")).json();
  return d.стаи[0];
};
async function until(pred, ms, what) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error("timeout: " + what);
    await sleep(5);
  }
}
// a hot rules room of n seats (seat order = ids order), all seats welcomed
async function hotRoom(code, ids, worldOpts) {
  const cs = [];
  for (const id of ids) cs.push(await client(id));
  cs[0].send({ t: "create", room: code, N: ids.length, proto: 1, rules: RULES_HEX,
               ...(worldOpts ? { worldOpts } : {}) });
  await sleep(100);
  for (const c of cs.slice(1)) c.send({ t: "join", room: code, proto: 1, rules: RULES_HEX });
  for (const c of cs) assert.ok(await waitT(c, "welcome"), "no welcome");
  return cs;
}

// ---- 1. core ----
function win(w){
  w.dots.clear();
  for (const t of w.layerState.towers.list){ w.energ.delete(t.key); t.taken = true; }
}

test("core: w.out is cleared every tick, the win pushes conquered, and it is not state", () => {
  const w = Core.createWorld({ seed: 11, mode: "conquest" });
  assert.deepEqual(w.out, []);
  w.start();
  win(w);                       // (the win is checked right after start)
  w.stepTick([0]);
  assert.equal(w.state, "win");
  assert.deepEqual(w.out, [{ k: "conquered" }]);
  const h0 = w.wireHash(), s0 = w.serialize(), t0 = w.tickHash();
  w.out.push({ k: "owner", seat: 2 });
  assert.equal(w.wireHash(), h0, "w.out is in the wireHash");
  assert.equal(w.tickHash(), t0, "w.out is in the tickHash");
  assert.equal(w.serialize(), s0, "w.out is serialized");
  w.stepTick([0]);
  assert.deepEqual(w.out, [], "w.out survived a tick");
  // a classic world never reports conquered
  const c = Core.createWorld({ seed: 11 });
  c.start(); c.dots.clear(); c.energ.clear();
  for (let i = 0; i < 5; i++) { c.stepTick([0]); assert.deepEqual(c.out, []); }
});

// ---- 2./3. relay ----
test("conquered via O", async () => {
  const CID = "cid-o-own";
  const o = await client(CID);
  o.send({ t: "create", room: "OCQ", conquest: true, proto: 1, rules: RULES_HEX, worldOpts: CQ });
  assert.ok(await waitT(o, "welcome"));
  let d = await debugRoom("OCQ");
  assert.equal(d.ownerSeat, 0, "a room born from conquest has the owner seat 0");
  assert.ok(!d.owner, "not owned before the win");
  // the old message is gone (named contract change)
  o.send({ t: "conquered", tick: 100, hash: 7 });
  await sleep(300);
  assert.equal(o.msgs.some((m) => m.t === "owned"), false, "{t:\"conquered\"} still owns a room");
  assert.ok(!(await debugRoom("OCQ")).owner);
  // the win as an outcome: the only live seat reports, the relay accepts it
  o.send({ t: "O", tick: 100, r: { k: "conquered" }, h: 7 });
  const own = await waitT(o, "owned");
  assert.deepEqual(own, { t: "owned", tick: 100 });
  d = await debugRoom("OCQ");
  assert.ok(d.owner, "no owner after O");
  assert.equal(d.ownerSeat, 0);
  // a repeat (the page re-sends after a resume) is answered again, not a desync
  o.msgs.length = 0;
  o.send({ t: "O", tick: 100, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"));
  assert.equal(o.msgs.some((m) => m.t === "desync"), false);
  // the owner record is kept: home says owned
  const h = await client(CID);
  h.send({ t: "home" });
  const home = await waitT(h, "home");
  assert.equal(home.owned, true);
});

async function forged(code, ids, oa, ob) {
  const [a, b] = await hotRoom(code, ids);
  a.send({ t: "O", tick: 5, ...oa });
  b.send({ t: "O", tick: 5, ...ob });
  for (const c of [a, b]) {
    const m = await waitT(c, "desync");
    assert.deepEqual(m, { t: "desync", key: "outcome.mismatch" });
    assert.ok(await waitT(c, "roomGone"), "the room was not closed");
    assert.equal(c.msgs.some((x) => x.t === "owned"), false, "a forged outcome was accepted");
  }
  assert.equal(await debugRoom(code), undefined, "the room is still there");
}
test("forged O → desync", async () => {
  // a different result
  await forged("OFR", ["cid-of-a", "cid-of-b"],
               { r: { k: "owner", seat: 0 }, h: 1 }, { r: { k: "owner", seat: 1 }, h: 1 });
  // the same result, a different hash
  await forged("OFH", ["cid-oh-a", "cid-oh-b"],
               { r: { k: "owner", seat: 1 }, h: 1 }, { r: { k: "owner", seat: 1 }, h: 2 });
});

test("O: a seat silent for O_WAIT is not counted; agreeing seats are accepted at once", async () => {
  const [a, b] = await hotRoom("OSIL", ["cid-os-a", "cid-os-b"]);
  const t0 = Date.now();
  a.send({ t: "O", tick: 4, r: { k: "owner", seat: 1 }, h: 5 });
  const own = await waitT(b, "owned", 4000);
  const dt = Date.now() - t0;
  assert.ok(own, "the lone report was never accepted");
  assert.ok(dt >= 1800 && dt < 3500, "O_WAIT is 2 s, took " + dt);
  assert.equal((await debugRoom("OSIL")).ownerSeat, 1);
  assert.equal(a.msgs.some((m) => m.t === "owned"), false, "the owned went to the wrong seat");
  // both agree: no wait
  const t1 = Date.now();
  b.msgs.length = 0;
  a.send({ t: "O", tick: 9, r: { k: "owner", seat: 0 }, h: 6 });
  b.send({ t: "O", tick: 9, r: { k: "owner", seat: 0 }, h: 6 });
  assert.ok(await waitT(a, "owned"));
  assert.ok(Date.now() - t1 < 1000, "agreeing seats waited for O_WAIT");
  assert.equal((await debugRoom("OSIL")).ownerSeat, 0);
});

test("O: a malformed outcome is ignored", async () => {
  const [a, b] = await hotRoom("OBAD", ["cid-ob-a", "cid-ob-b"]);
  const bad = [
    { tick: -1, r: { k: "owner", seat: 0 }, h: 1 },
    { tick: 1.5, r: { k: "owner", seat: 0 }, h: 1 },
    { tick: 2, r: { k: "owner", seat: 2 }, h: 1 },         // N = 2
    { tick: 2, r: { k: "owner", seat: "0" }, h: 1 },
    { tick: 2, r: { k: "nope" }, h: 1 },
    { tick: 2, r: { k: "conquered" }, h: 1 },             // not a conquest room
    { tick: 2, r: null, h: 1 },
    { tick: 2, r: { k: "owner", seat: 0 }, h: "1" },
    { tick: 2, r: { k: "owner", seat: 0 }, h: 1, pad: "x".repeat(2000) },
  ];
  for (const m of bad) a.send({ t: "O", ...m });
  b.send({ t: "O", tick: 2, r: { k: "owner", seat: 1 }, h: 1 });   // a lone, valid one
  await sleep(2600);
  for (const c of [a, b])
    assert.equal(c.msgs.some((m) => m.t === "desync" || m.t === "roomGone"), false,
                 "a malformed O counted");
  assert.equal((await debugRoom("OBAD")).ownerSeat, 1, "the valid lone O was not accepted");
  // a watcher's O is not a seat's (the archive needs both seats' codes for
  // a watcher bundle)
  for (const c of [a, b]) c.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(100);
  const w = await client("cid-ob-w");
  w.send({ t: "join", room: "OBAD", proto: 1, rules: RULES_HEX, watch: true });
  const bun = await waitFor(w, (m) => m.t === "C" && (m.snap || m.refused));
  assert.ok(bun && bun.snap, "no watcher bundle: " + JSON.stringify(bun));
  w.send({ t: "O", tick: 3, r: { k: "owner", seat: 0 }, h: 1 });
  await sleep(2600);
  assert.equal((await debugRoom("OBAD")).ownerSeat, 1, "a watcher decided an outcome");
});

// ---- 4. app (fake net) ----
const fakeRender = () => ({ mount() {}, dispose() {}, frame() {} });
const fakeHud = () => ({ update() {}, dispose() {} });
function fakeNet(opened) {
  const N = { cb: null, resume: null, carry: null, outs: [], as: [], exec: 0, owned: false };
  N.net = {
    onTick(f){ N.cb = f; }, onResume(f){ N.resume = f; }, onCarry(f){ N.carry = f; },
    open: async () => opened,
    advance(){ return 0; }, startNow() {}, sendCode(){ return true; },
    sendCmd(){ return false; },
    sendCmdAs(seat, c, ref){ N.as.push([seat, c, ref]); return N.exec + 4; },
    sendOutcome(tick, r, h){ N.outs.push({ tick, r, h }); return true; },
    setHidden() {}, sendOwnedSnap(){ return true; },
    status: () => ({ msg: "", dead: false, watch: false, owned: N.owned, seat: 0, exec: N.exec }),
    close: async () => {},
  };
  N.tick = () => { const r = N.cb(N.exec, [0], [], [], false); N.exec++; return r; };
  return N;
}

test("app: the loop sends O from w.out with the tick and the wireHash", async () => {
  const N = fakeNet({ seat: 0, N: 1, seed: 5, mode: "conquest", worldOpts: CQ });
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud: fakeHud(),
    room: { code: "MAZE-O", opts: { create: true, mode: "conquest" } } });
  await loop.start({ frames: false });
  const w = loop.world();
  win(w);
  N.tick();
  assert.equal(w.state, "win");
  assert.equal(N.outs.length, 1, "the win was not reported once");
  assert.deepEqual(N.outs[0], { tick: 0, r: { k: "conquered" }, h: w.wireHash() });
  N.tick();
  assert.equal(N.outs.length, 1, "the win was reported twice");
  loop.stop();
});

test("app: a bundle that replayed the win reports it again until the relay says owned", async () => {
  const N = fakeNet({ seat: 0, N: 1, seed: 6, mode: "conquest", worldOpts: CQ });
  const replay = (w) => {
    w.start(); win(w);
    for (let i = 0; i < 5 && w.state === "play"; i++) w.stepTick([0]);
    return { ok: true };
  };
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud: fakeHud(), replay,
    room: { code: "MAZE-O", opts: { create: true, mode: "conquest" } } });
  await loop.start({ frames: false });
  N.resume({ seed: 6, N: 1, worldOpts: CQ });
  const w = loop.world();
  assert.equal(w.state, "win");
  assert.deepEqual(N.outs, [{ tick: w.tick - 1, r: { k: "conquered" }, h: w.wireHash() }]);
  N.owned = true;
  N.resume({ seed: 6, N: 1, worldOpts: CQ });
  assert.equal(N.outs.length, 1, "an owned room got the win again");
  loop.stop();
});

test("app: a carry request goes to sendCmdAs and holds the pump until its tick", async () => {
  const N = fakeNet({ seat: 1, N: 2, seed: 5, worldOpts: OWN_OPTS });
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud: fakeHud(),
    room: { code: "XC", opts: {} } });
  await loop.start({ frames: false });
  assert.equal(typeof N.carry, "function", "the loop registered no carrier");
  const c = { k: "tplClear", ghost: 0 };
  assert.equal(N.carry({ id: 7, seat: 0, c }), 4);
  assert.deepEqual(N.as, [[0, c, 7]]);
  loop.stop();
});

// ---- 5. end to end ----
function seatLoop(id, code, opts) {
  const net = createRelayNet({ url: URL, id, rulesHex: RULES_HEX, WebSocket, wireMax: 100000 });
  nets.push(net);
  const rec = { net, hs: new Map(), loop: null, tplAt: -1 };
  // the loop owns net.onTick; record its world's wireHash after each tick
  const spy = { ...net, onTick(cb) {
    net.onTick((tick, codes, cmds, stage, needHash) => {
      const r = cb(tick, codes, cmds, stage, needHash);
      rec.hs.set(tick, rec.loop.world().wireHash());
      if (rec.tplAt < 0 && rec.loop.world().tpl[0]) rec.tplAt = tick;   // the tick it ran
      return r;
    });
  } };
  rec.loop = createLoop({ core: Core, net: spy, render: fakeRender(), hud: fakeHud(),
                          replay: replayBundle, room: { code, opts } });
  return rec;
}
test("XC carried lands on same tick everywhere", async () => {
  const CODE = "XCE2E";
  const A = seatLoop("cid-e2e-a", CODE, { create: true, worldOpts: OWN_OPTS });
  const B = seatLoop("cid-e2e-b", CODE, {});
  const Cc = seatLoop("cid-e2e-c", CODE, {});
  const live = [A, B, Cc];
  const iv = setInterval(() => { for (const r of live) r.loop.frame(50); }, 20);
  try {
    const opA = A.loop.start({ frames: false });
    await sleep(100);
    const ops = await Promise.all([opA, B.loop.start({ frames: false }), Cc.loop.start({ frames: false })]);
    assert.deepEqual(ops.map((o) => o.seat), [0, 1, 2]);
    await until(() => live.every((r) => r.loop.world().tick > 10), 8000, "the round runs");
    // every seat reports: seat 0 owns the room
    for (const r of live) assert.equal(r.net.sendOutcome(3, { k: "owner", seat: 0 }, 99), true);
    await until(() => A.net.status().owned, 4000, "owned");
    assert.equal((await debugRoom(CODE)).ownerSeat, 0);
    // the owner leaves its seat and watches (the commander)
    live.splice(0, 1);
    A.loop.stop(); await A.net.close();
    const W = seatLoop("cid-e2e-a", CODE, { watch: true });
    live.push(W);
    const opW = await W.loop.start({ frames: false });
    assert.equal(opW.seat, -1);
    await until(() => W.loop.world().tick > B.loop.world().tick - 30, 8000, "the watcher caught up");
    assert.equal(W.loop.world().tpl[0] ?? null, null);
    // the commander's tpl: XC -> the carrier (seat 1) -> X at one tick
    const w0 = W.loop.world();
    const [gx, gy] = [Math.round(w0.ghosts[0].x / 1000), Math.round(w0.ghosts[0].y / 1000)];
    const tpl = { k: "tpl", ghost: 0, kind: "ghost.patrol",
                  region: [Math.max(0, gx - 3), Math.max(0, gy - 3),
                           Math.min(w0.COLS - 1, gx + 3), Math.min(w0.ROWS - 1, gy + 3)],
                  onDetect: "aggressive", range: 4 };
    assert.equal(W.loop.cmd(tpl), true, "the watcher's cmd did not go out as XC");
    await until(() => live.every((r) => r.loop.world().tpl[0]), 6000, "the tpl everywhere");
    // the config is the same everywhere (tgt is the patrol's per-tick state)
    const cfg = (r) => { const { tgt, ...c } = r.loop.world().tpl[0]; return JSON.stringify(c); };
    assert.equal(new Set(live.map(cfg)).size, 1, "the tpl differs: " + live.map(cfg).join(" | "));
    // the same tick everywhere
    assert.ok(live.every((r) => r.tplAt >= 0));
    assert.equal(new Set(live.map((r) => r.tplAt)).size, 1,
                 "the tpl landed on different ticks: " + live.map((r) => r.tplAt));
    const tTop = Math.min(...live.map((r) => r.loop.world().tick));
    await until(() => W.loop.world().tick > tTop + 20, 6000, "the watcher passes the tpl");
    // the wireHash agrees on every tick the three ran
    let common = 0;
    for (const [t, h] of W.hs) {
      for (const r of [B, Cc]) {
        if (!r.hs.has(t)) continue;
        assert.equal(r.hs.get(t), h, "wireHash differs at tick " + t);
        common++;
      }
    }
    assert.ok(common > 40, "too few common ticks: " + common);
    for (const r of live) assert.equal(r.net.status().dead, false, r.net.status().msg);
  } finally {
    clearInterval(iv);
    for (const r of live) r.loop.stop();
  }
});
