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
const Core = await import("./fixtures/core.mjs");
// the seats play against a relay: the page's own numbers (spawn shield on)
const LIVE = Object.freeze({ ...Core, createWorld: Core.createWorldLive });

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
    cwd: ROOT, env: { ...process.env, PAC_DEBUG_OPEN: "1", PAC_PORT: String(PORT), PAC_LOBBY: "30000" },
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

// Task 8 fix round 2 (I2): a seat commits its input codes for ticks
// tick..tick+n-1 (the relay's committed frontier for O)
const commit = (cs, tick, n) => {
  for (const c of cs) c.send({ t: "I", tick, codes: new Array(n || 10).fill(0) });
};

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
  // (fix round 2, I2: an O beyond the committed frontier is dropped)
  o.send({ t: "O", tick: 100, r: { k: "conquered" }, h: 7 });
  await sleep(2400);
  assert.equal(o.msgs.some((m) => m.t === "owned"), false, "an O beyond the frontier was accepted");
  assert.ok(!(await debugRoom("OCQ")).owner);
  // the win as an outcome: the only live seat reports, the relay accepts it
  // (fix round 2: within the frontier — the seat committed ticks 0..9; was tick 100)
  commit([o], 0, 10);
  await sleep(50);
  o.send({ t: "O", tick: 5, r: { k: "conquered" }, h: 7 });
  const own = await waitT(o, "owned");
  assert.deepEqual(own, { t: "owned", tick: 5 });
  d = await debugRoom("OCQ");
  assert.ok(d.owner, "no owner after O");
  assert.equal(d.ownerSeat, 0);
  // a repeat (the page re-sends after a resume) is answered again, not a desync
  o.msgs.length = 0;
  o.send({ t: "O", tick: 5, r: { k: "conquered" }, h: 7 });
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
  commit([a, b], 0, 10);          // (fix round 2: O within the committed frontier)
  await sleep(50);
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

// (fix round 1, I2: replaced "a seat silent for O_WAIT is not counted".
// Fix round 2, I2: the dissent is a seat whose committed codes passed
// T + O_LAG (10) without an equal O(T) — no longer the timing of its H)
test("O: a forged O from one tab while the honest tab plays on → desync, no owner change", async () => {
  const [a, b] = await hotRoom("OSIL", ["cid-os-a", "cid-os-b"]);
  commit([a, b], 0, 8);                  // both committed ticks 0..7
  await sleep(50);
  // T = 2: before any seat's first H (tick 4) — the round-1 hole
  a.send({ t: "O", tick: 2, r: { k: "owner", seat: 0 }, h: 5 });   // a forges O(2)
  await sleep(300);
  assert.equal(a.msgs.some((m) => m.t === "desync" || m.t === "owned"), false,
               "decided before b passed T + O_LAG");
  b.send({ t: "H", tick: 4, h: 77, src: 0 });
  commit([b], 8, 8);                      // b plays on: codes to tick 15 > 2 + 10
  for (const c of [a, b]) {
    const m = await waitT(c, "desync", 1500);
    assert.deepEqual(m, { t: "desync", key: "outcome.mismatch" }, "the lone forged O was not a desync");
    assert.ok(await waitT(c, "roomGone"), "the room was not closed");
    assert.equal(c.msgs.some((x) => x.t === "owned"), false, "the forged O was accepted");
  }
  assert.equal(await debugRoom("OSIL"), undefined, "the room is still there");
  // an O that arrives after the honest seat already passed T + O_LAG is a
  // desync at once
  const [c, d] = await hotRoom("OSIM", ["cid-om-a", "cid-om-b"]);
  commit([c], 0, 10);
  commit([d], 0, 20);                     // d at tick 19 > 4 + 10
  await sleep(100);
  const t0 = Date.now();
  c.send({ t: "O", tick: 4, r: { k: "owner", seat: 0 }, h: 5 });
  assert.ok(await waitT(c, "desync", 1500), "an O behind a seat past T + O_LAG waited");
  assert.ok(Date.now() - t0 < 1000, "the dissent waited for O_WAIT");
});

test("O: a forged O far beyond the committed frontier is dropped, no owner change", async () => {
  const [a, b] = await hotRoom("OFAR", ["cid-ofa-a", "cid-ofa-b"]);
  const own0 = (await debugRoom("OFAR")).ownerSeat;
  commit([a, b], 0, 10);
  await sleep(50);
  a.send({ t: "O", tick: 5000, r: { k: "owner", seat: 0 }, h: 5 });   // b never gets there
  for (let t = 10; t < 40; t += 10) { commit([a, b], t, 10); await sleep(30); }   // both play on
  await sleep(2400);                       // past O_WAIT
  for (const c of [a, b])
    assert.equal(c.msgs.some((m) => m.t === "owned" || m.t === "desync" || m.t === "roomGone"), false,
                 "an O beyond the frontier counted");
  const d = await debugRoom("OFAR");
  assert.equal(d.ownerSeat, own0, "the owner seat changed");
  assert.ok(!d.owner, "an owner from a dropped O");
});

test("O: a forged O right after a takeover → desync", async () => {
  const ids = ["cid-otk-a", "cid-otk-b", "cid-otk-c"];
  const [a, b, c] = await hotRoom("OTKO", ids);
  for (let t = 0; t < 30; t += 10) { commit([a, b, c], t, 10); await sleep(20); }
  await sleep(100);
  b.ws.close();                              // b's tab drops ...
  await until(() => b.ws.readyState === 3, 2000, "b closed");
  await sleep(150);
  const b2 = await client(ids[1]);           // ... and takes its seat back
  b2.send({ t: "resume", room: "OTKO", seat: 1, rules: RULES_HEX });
  const bun = await waitFor(b2, (m) => m.t === "C", 3000);
  assert.ok(bun && bun.snap && !bun.refused, "no resume: " + JSON.stringify(bun && bun.key));
  // right after the takeover the new socket forges an outcome; the honest
  // seats play on past it
  b2.send({ t: "O", tick: 25, r: { k: "owner", seat: 1 }, h: 5 });
  commit([a, c], 30, 10);
  for (const x of [a, c, b2]) {
    const m = await waitT(x, "desync", 2500);
    assert.deepEqual(m, { t: "desync", key: "outcome.mismatch" }, "the forged O after a takeover was not a desync");
    assert.equal(x.msgs.some((y) => y.t === "owned"), false);
  }
  assert.equal(await debugRoom("OTKO"), undefined, "the room is still there");
});

// Fix round 3 (I2, controller ruling): a seat is uncounted only when it
// stalled (no new codes for O_WAIT); an O beyond the LOWEST live frontier
// + 40 is dropped — the forger's own I frames do not move that bound.
test("O: a forger that raises its own frontier and sends a lone O ahead → desync, not accepted at O_WAIT", async () => {
  const [a, b] = await hotRoom("OFRG", ["cid-org-a", "cid-org-b"]);
  const own0 = (await debugRoom("OFRG")).ownerSeat;
  commit([a, b], 0, 10);                                   // both at 9
  await sleep(50);
  for (let t = 10; t < 46; t += 10) commit([a], t, 10);     // a alone runs to 45
  await sleep(50);
  a.send({ t: "O", tick: 45, r: { k: "owner", seat: 0 }, h: 5 });   // within 9 + 40
  // b plays on honestly: 6 ticks per 300 ms (a little faster than real time)
  let top = 9, stop = false;
  const play = (async () => {
    while (!stop && top < 80) { await sleep(300); commit([b], top + 1, 6); top += 6; }
  })();
  await sleep(2400);                                          // past O_WAIT
  assert.equal(a.msgs.some((m) => m.t === "owned"), false, "the forged O was accepted at O_WAIT");
  assert.equal((await debugRoom("OFRG")).ownerSeat, own0, "the owner seat changed");
  const m = await waitT(b, "desync", 3000);                  // b passes 45 + 10
  stop = true; await play;
  assert.deepEqual(m, { t: "desync", key: "outcome.mismatch" }, "the forger was not a desync");
  assert.equal(b.msgs.some((x) => x.t === "owned"), false);
  assert.equal(await debugRoom("OFRG"), undefined, "the room is still there");
});

test("O: an O beyond the lowest live frontier + 40 is dropped", async () => {
  const [a, b] = await hotRoom("OLOW", ["cid-olw-a", "cid-olw-b"]);
  const own0 = (await debugRoom("OLOW")).ownerSeat;
  commit([a, b], 0, 10);                                   // both at 9
  await sleep(50);
  for (let t = 10; t < 100; t += 10) commit([a], t, 10);    // a alone runs to 99
  await sleep(50);
  a.send({ t: "O", tick: 50, r: { k: "owner", seat: 0 }, h: 5 });   // 50 > 9 + 40
  await sleep(2600);                    // b stalls: had the O been held, it would win now
  for (const c of [a, b])
    assert.equal(c.msgs.some((m) => m.t === "owned" || m.t === "desync"), false,
                 "an O beyond the lowest frontier + 40 counted");
  const d = await debugRoom("OLOW");
  assert.equal(d.ownerSeat, own0); assert.ok(!d.owner);
});

test("O: a stalled honest seat is not counted; the O is accepted", async () => {
  const [a, b] = await hotRoom("OSTL", ["cid-ost-a", "cid-ost-b"]);
  commit([a, b], 0, 10);
  await sleep(50);
  const t0 = Date.now();
  a.send({ t: "O", tick: 5, r: { k: "owner", seat: 1 }, h: 5 });
  // a plays on; b stops committing (stalled)
  for (let t = 10; t < 30; t += 5) { commit([a], t, 5); await sleep(150); }
  assert.equal(b.msgs.some((m) => m.t === "owned"), false, "accepted before b stalled");
  const own = await waitT(b, "owned", 3000);
  assert.ok(own, "the O was not accepted once b stalled");
  // Task 10 (net §6.7): LAG_CUT (1 s) < O_WAIT (2 s) — the stalled seat is
  // cut first, so the O is accepted at the cut, not at O_WAIT
  assert.ok(Date.now() - t0 >= 900, "accepted before LAG_CUT of b's stall");
  assert.ok(b.msgs.some((m) => m.t === "cut"), "the stalled seat was not cut");
  assert.equal((await debugRoom("OSTL")).ownerSeat, 1);
});

// Task 10: the O_WAIT stall path itself. A hidden tab's pause holds the
// LAG_CUT clock, so b is not cut; its silence still stops holding the O
// back after O_WAIT (stalled = not counted).
test("O: a stalled paused seat is not cut but not counted after O_WAIT; the O is accepted", async () => {
  const [a, b] = await hotRoom("OSTP", ["cid-osp-a", "cid-osp-b"]);
  commit([a, b], 0, 10);
  await sleep(50);
  b.send({ t: "p", on: true, tick: 9 });                 // b's tab is hidden
  const t0 = Date.now();
  a.send({ t: "O", tick: 5, r: { k: "owner", seat: 1 }, h: 5 });
  for (let t = 10; t < 30; t += 5) { commit([a], t, 5); await sleep(150); }
  assert.equal(b.msgs.some((m) => m.t === "owned"), false, "accepted before b stalled");
  const own = await waitT(b, "owned", 3000);
  assert.ok(own, "the O was not accepted once b stalled");
  assert.ok(Date.now() - t0 >= 1900, "accepted before O_WAIT of b's stall");
  assert.equal(b.msgs.some((m) => m.t === "cut"), false, "a paused seat was cut");
  assert.equal((await debugRoom("OSTP")).ownerSeat, 1);
});

// Fix round 4 (I2): the stall clock starts when a seat really becomes its
// own — at round start for lobby seats, at BACK for a taker — and an O
// before the round started is dropped. A seat that waited longer than
// O_WAIT before it could commit is not "stalled" when its play begins.
test("O: a forged O at round start after a lobby wait > O_WAIT → desync, no owner change", async () => {
  const a = await client("cid-olb-a");              // the honest seat waits in the lobby
  a.send({ t: "create", room: "OLBW", N: 2, proto: 1, rules: RULES_HEX });
  await sleep(2200);                                 // longer than O_WAIT
  const b = await client("cid-olb-b");               // the forger joins: the round starts
  b.send({ t: "join", room: "OLBW", proto: 1, rules: RULES_HEX });
  for (const c of [a, b]) assert.ok(await waitT(c, "welcome"), "no welcome");
  const own0 = (await debugRoom("OLBW")).ownerSeat;
  await sleep(100);
  b.send({ t: "O", tick: 0, r: { k: "owner", seat: 1 }, h: 5 });   // before a's first I
  await sleep(100);
  assert.equal(b.msgs.some((m) => m.t === "owned"), false, "the forged O was accepted at round start");
  // both play on; the forger withholds nothing
  for (let t = 0; t < 40; t += 5) {
    if (a.msgs.some((m) => m.t === "desync")) break;
    commit([a, b], t, 5); await sleep(60);
  }
  for (const c of [a, b]) {
    const m = await waitT(c, "desync", 2000);
    assert.deepEqual(m, { t: "desync", key: "outcome.mismatch" }, "the forged O was not a desync");
    assert.equal(c.msgs.some((x) => x.t === "owned"), false, "the forged O was accepted");
  }
  const d = await debugRoom("OLBW");
  assert.ok(d === undefined || (d.ownerSeat === own0 && !d.owner), "the owner moved");
});

test("O: an O sent in the lobby, before the round started, is dropped", async () => {
  const a = await client("cid-olq-a");
  a.send({ t: "create", room: "OLBQ", N: 3, proto: 1, rules: RULES_HEX });
  await sleep(100);
  const b = await client("cid-olq-b");
  b.send({ t: "join", room: "OLBQ", proto: 1, rules: RULES_HEX });
  await sleep(2200);                                 // a has waited longer than O_WAIT
  const own0 = (await debugRoom("OLBQ")).ownerSeat;
  b.send({ t: "O", tick: 0, r: { k: "owner", seat: 1 }, h: 5 });   // in the lobby
  await sleep(300);
  assert.equal(b.msgs.some((m) => m.t === "owned"), false, "an O in the lobby was accepted");
  const c = await client("cid-olq-c");
  c.send({ t: "join", room: "OLBQ", proto: 1, rules: RULES_HEX });
  for (const x of [a, b, c]) assert.ok(await waitT(x, "welcome"), "no welcome");
  for (let t = 0; t < 30; t += 10) { commit([a, b, c], t, 10); await sleep(30); }
  await sleep(300);
  for (const x of [a, b, c])
    assert.equal(x.msgs.some((m) => m.t === "owned" || m.t === "desync"), false,
                 "the lobby O counted after the start");
  const d = await debugRoom("OLBQ");
  assert.equal(d.ownerSeat, own0, "the owner seat changed"); assert.ok(!d.owner);
});

test("O: a taker whose first input came > O_WAIT after its seating is not stalled at BACK", async () => {
  const a = await client("cid-otw-a");               // the forger plays alone
  a.send({ t: "create", room: "OTKW", N: 2, proto: 1, rules: RULES_HEX });
  await sleep(100);
  a.send({ t: "start", now: 1 });                    // seat 1 is a hole from tick 0
  assert.ok(await waitT(a, "welcome"));
  commit([a], 0, 30);
  await sleep(100);
  const own0 = (await debugRoom("OTKW")).ownerSeat;
  const t = await client("cid-otw-t");               // the honest taker
  t.send({ t: "resume", room: "OTKW", seat: 1, rules: RULES_HEX });
  const bun = await waitFor(t, (m) => m.t === "C" && (m.snap || m.refused));
  assert.ok(bun && bun.snap && bun.backPending, "no take: " + JSON.stringify(bun && bun.key));
  await sleep(2200);                                 // a slow page: first input late
  t.send({ t: "I", tick: 0, codes: [0] });           // its first input → BACK
  const back = await waitFor(t, (m) => m.t === "BACK" && m.seat === 1, 2000);
  assert.ok(back, "no BACK");
  const at = back.from;
  for (let x = 30; x < at + 5; x += 10) commit([a], x, 10);   // the forger is ahead of BACK
  await sleep(50);
  a.send({ t: "O", tick: at, r: { k: "owner", seat: 0 }, h: 5 });  // the forger, at once
  await sleep(100);
  assert.equal(a.msgs.some((m) => m.t === "owned"), false, "accepted: the taker counted as stalled");
  // both play on from BACK; the taker passes at + O_LAG without O(at)
  for (let k = 0; k < 6; k++) {
    if (t.msgs.some((m) => m.t === "desync")) break;
    commit([a, t], at + 5 * k, 5); await sleep(60);
  }
  for (const x of [a, t]) {
    const m = await waitT(x, "desync", 2000);
    assert.deepEqual(m, { t: "desync", key: "outcome.mismatch" }, "the forged O was not a desync");
    assert.equal(x.msgs.some((y) => y.t === "owned"), false, "the forged O was accepted");
  }
  const d = await debugRoom("OTKW");
  assert.ok(d === undefined || (d.ownerSeat === own0 && !d.owner), "the owner moved");
});

test("O: a lone live seat's O is accepted after O_WAIT; agreeing seats at once", async () => {
  const [a, b] = await hotRoom("OLON", ["cid-ol-a", "cid-ol-b"]);
  commit([a, b], 0, 10);          // (fix round 2: O within the committed frontier)
  await sleep(50);
  const t0 = Date.now();
  a.send({ t: "O", tick: 4, r: { k: "owner", seat: 1 }, h: 5 });   // b sends nothing
  const own = await waitT(b, "owned", 4000);
  const dt = Date.now() - t0;
  assert.ok(own, "the lone report was never accepted");
  assert.ok(dt >= 1800 && dt < 3500, "O_WAIT is 2 s, took " + dt);
  assert.equal((await debugRoom("OLON")).ownerSeat, 1);
  assert.equal(a.msgs.some((m) => m.t === "owned"), false, "the owned went to the wrong seat");
  const t1 = Date.now();
  b.msgs.length = 0;
  a.send({ t: "O", tick: 9, r: { k: "owner", seat: 0 }, h: 6 });
  b.send({ t: "O", tick: 9, r: { k: "owner", seat: 0 }, h: 6 });
  assert.ok(await waitT(a, "owned"));
  assert.ok(Date.now() - t1 < 1000, "agreeing seats waited for O_WAIT");
  assert.equal((await debugRoom("OLON")).ownerSeat, 0);
});

test("O: a room without rules ignores O", async () => {
  const a = await client("cid-onr-a");
  a.send({ t: "create", room: "ONR", N: 2, conquest: true });   // the classic wire
  a.send({ t: "start" });
  assert.ok(await waitT(a, "welcome"));
  const d0 = await debugRoom("ONR");
  a.send({ t: "O", tick: 4, r: { k: "conquered" }, h: 5 });
  a.send({ t: "O", tick: 5, r: { k: "owner", seat: 1 }, h: 5 });
  await sleep(2600);
  assert.equal(a.msgs.some((m) => m.t === "owned" || m.t === "desync"), false, "O counted without rules");
  const d = await debugRoom("ONR");
  assert.ok(!d.owner, "a room without rules got an owner");
  assert.equal(d.ownerSeat, d0.ownerSeat);
});

// (fix round 1, I3) the owner seat and the owner change together, even when
// the winner's socket is gone
test("O: an owner outcome for a closed seat moves both fields; the reserved seat follows", async () => {
  const ids = ["cid-o3-a", "cid-o3-b", "cid-o3-c"];
  const [a, b, c] = await hotRoom("OSPL", ids, CQ);
  commit([a, b, c], 0, 10);       // (fix round 2: O within the committed frontier)
  await sleep(50);
  for (const x of [a, b, c]) x.send({ t: "O", tick: 3, r: { k: "owner", seat: 0 }, h: 9 });
  assert.ok(await waitT(a, "owned"), "seat 0 was not made owner");
  let d = await debugRoom("OSPL");
  assert.equal(d.ownerSeat, 0);
  const own0 = d.owner;
  for (let t = 0; t < 10; t++)        // an archive for the resume bundles
    for (const x of [a, b, c]) x.send({ t: "I", tick: t, codes: new Array(10).fill(0) });
  await sleep(150);
  b.ws.close();
  await until(() => b.ws.readyState === 3, 2000, "b closed");
  await sleep(200);
  a.msgs.length = 0;
  // (fix round 2: tick 15, within the frontier 18 and not 10 behind it; was 40)
  for (const x of [a, c]) x.send({ t: "O", tick: 15, r: { k: "owner", seat: 1 }, h: 9 });
  await sleep(300);
  d = await debugRoom("OSPL");
  assert.equal(d.ownerSeat, 1, "the owner seat did not move");
  assert.ok(d.owner && d.owner !== own0, "the owner did not move with the seat");
  // the loser cannot command any more
  a.send({ t: "XC", id: 1, c: { k: "x" } });
  const xc = await waitFor(a, (m) => m.t === "XC", 2000);
  assert.ok(xc && xc.ok === false, "the old owner still commands: " + JSON.stringify(xc));
  // the reserved seat 1 is the new owner's: the old owner cannot resume
  // it, the winner (b's id) does
  const a2 = await client(ids[0]);
  a2.send({ t: "resume", room: "OSPL", seat: 1, rules: RULES_HEX });
  const ra = await waitFor(a2, (m) => m.t === "C", 2000);
  assert.ok(ra && ra.refused && ra.key === "refused.seatTaken",
            "the old owner resumed the reserved seat: " + JSON.stringify(ra && { refused: ra.refused, key: ra.key }));
  const b2 = await client(ids[1]);
  b2.send({ t: "resume", room: "OSPL", seat: 1, rules: RULES_HEX });
  const rb = await waitFor(b2, (m) => m.t === "C", 3000);
  assert.ok(rb && rb.snap && !rb.refused, "the new owner could not resume its seat: " +
            JSON.stringify(rb && { refused: rb.refused, key: rb.key }));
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
  commit([a, b], 0, 10);          // (fix round 2: O within the committed frontier;
  await sleep(50);                // the watcher bundle below needs it too)
  for (const m of bad) a.send({ t: "O", ...m });
  b.send({ t: "O", tick: 2, r: { k: "owner", seat: 1 }, h: 1 });   // a lone, valid one
  await sleep(2600);
  for (const c of [a, b])
    assert.equal(c.msgs.some((m) => m.t === "desync" || m.t === "roomGone"), false,
                 "a malformed O counted");
  assert.equal((await debugRoom("OBAD")).ownerSeat, 1, "the valid lone O was not accepted");
  // a watcher's O is not a seat's (the archive needs both seats' codes for
  // a watcher bundle)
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
  const loop = createLoop({ core: LIVE, net: N.net, render: fakeRender(), hud: fakeHud(),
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
  const loop = createLoop({ core: LIVE, net: N.net, render: fakeRender(), hud: fakeHud(), replay,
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
  const loop = createLoop({ core: LIVE, net: N.net, render: fakeRender(), hud: fakeHud(),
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
  // hold: while true, the app does not take a carry (onCarry answers false,
  // the request stays in the adapter's queue, as an app busy elsewhere)
  // oAt: {T, r} — send O(T) while tick T runs, as the app does from w.out
  const rec = { net, hs: new Map(), loop: null, tplAt: -1, tplN: 0, hold: false, carried: [], oAt: null };
  // the loop owns net.onTick; record its world's wireHash after each tick
  const spy = { ...net, onTick(cb) {
    net.onTick((tick, codes, cmds, stage, needHash) => {
      if (rec.oAt && tick === rec.oAt.T) rec.oSent = net.sendOutcome(tick, rec.oAt.r, 99);
      const r = cb(tick, codes, cmds, stage, needHash);
      rec.hs.set(tick, rec.loop.world().wireHash());
      rec.tplN += cmds.filter((e) => e[1] && e[1].k === "tpl").length;
      if (rec.tplAt < 0 && rec.loop.world().tpl[0]) rec.tplAt = tick;   // the tick it ran
      return r;
    });
  }, onCarry(cb) {
    net.onCarry((req) => {
      if (rec.hold) return false;
      const t = cb(req);
      if (typeof t === "number") rec.carried.push([req.id, t]);
      return t;
    });
  } };
  rec.loop = createLoop({ core: LIVE, net: spy, render: fakeRender(), hud: fakeHud(),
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
    // (fix round 2, I2: each seat sends O(T) while it runs T, as the app
    // does — an O beyond the committed frontier is dropped, and a seat past
    // T + O_LAG without O(T) dissents; round 1 sent it for a future tick)
    const oT = Math.max(...live.map((r) => r.loop.world().tick)) + 20;
    for (const r of live) r.oAt = { T: oT, r: { k: "owner", seat: 0 } };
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

// Task 8 fix round 1 (I1, controller ruling): the carrier never expires a
// carry; the relay judges XC_TTL on its clock and hands an id to one
// carrier at a time, re-handing it only after that carrier's seat is dead;
// the adapter's carry queue is cleared on a socket loss.
//  - a stale carry after a reconnect is not applied twice: B holds the XR,
//    its socket drops, it resumes; its queue was cleared, so letting B's
//    app take carries again stamps nothing;
//  - a delayed stamp after a re-hand does not split worlds: C got the id
//    when B's seat died and stamps it only past XC_TTL; the relay accepts
//    it, and every world runs the command once, on one tick.
test("I1: a delayed stamp after a re-hand and a stale carry after a reconnect", async () => {
  const CODE = "XCI1";
  const A = seatLoop("cid-i1-a", CODE, { create: true, worldOpts: OWN_OPTS });
  const B = seatLoop("cid-i1-b", CODE, {});
  const Cc = seatLoop("cid-i1-c", CODE, {});
  const live = [A, B, Cc];
  const iv = setInterval(() => { for (const r of live) r.loop.frame(50); }, 20);
  try {
    const opA = A.loop.start({ frames: false });
    await sleep(100);
    await Promise.all([opA, B.loop.start({ frames: false }), Cc.loop.start({ frames: false })]);
    await until(() => live.every((r) => r.loop.world().tick > 10), 8000, "the round runs");
    const oT = Math.max(...live.map((r) => r.loop.world().tick)) + 20;
    for (const r of live) r.oAt = { T: oT, r: { k: "owner", seat: 0 } };
    await until(() => A.net.status().owned, 4000, "owned");
    live.splice(0, 1);
    A.loop.stop(); await A.net.close();
    const W = seatLoop("cid-i1-a", CODE, { watch: true });
    live.push(W);
    assert.equal((await W.loop.start({ frames: false })).seat, -1);
    await until(() => W.loop.world().tick > B.loop.world().tick - 30, 8000, "the watcher caught up");
    // B (seat 1, the lowest live seat) and C both hold whatever they get
    B.hold = true; Cc.hold = true;
    const w0 = W.loop.world();
    const [gx, gy] = [Math.round(w0.ghosts[0].x / 1000), Math.round(w0.ghosts[0].y / 1000)];
    const tpl = { k: "tpl", ghost: 0, kind: "ghost.patrol",
                  region: [Math.max(0, gx - 3), Math.max(0, gy - 3),
                           Math.min(w0.COLS - 1, gx + 3), Math.min(w0.ROWS - 1, gy + 3)],
                  onDetect: "aggressive", range: 4 };
    assert.equal(W.loop.cmd(tpl), true);
    await until(() => B.net.status().carrying === 1, 3000, "B holds the XR");
    assert.equal(Cc.net.status().carrying, 0, "two carriers at once");
    // B's socket drops (not a leave): its seat dies, the relay re-hands to C
    const t0 = Date.now();
    B.net.dropSocket();
    await until(() => Cc.net.status().carrying === 1, 3000, "C got the re-hand");
    assert.equal(B.net.status().carrying, 0, "B's queue survived the socket loss");
    // B resumes its seat; its app takes carries again — nothing to stamp
    await until(() => !B.net.status().dead && B.net.status().seat === 1 &&
                      B.loop.world().tick > Cc.loop.world().tick - 30, 8000, "B resumed");
    B.hold = false;
    await sleep(300);
    assert.deepEqual(B.carried, [], "B stamped a stale carry");
    // C stamps only past XC_TTL (2 s) on the relay's clock
    await sleep(Math.max(0, 2600 - (Date.now() - t0)));
    assert.equal(W.net.status().xcDropped, 0, "a held XC was dropped at the TTL");
    Cc.hold = false;
    await until(() => Cc.carried.length === 1, 3000, "C stamped the late carry");
    await until(() => live.every((r) => r.loop.world().tpl[0]), 6000, "the tpl everywhere");
    assert.equal(new Set(live.map((r) => r.tplAt)).size, 1,
                 "the tpl landed on different ticks: " + live.map((r) => r.tplAt));
    const tTop = Math.max(...live.map((r) => r.tplAt)) + 20;
    await until(() => live.every((r) => r.loop.world().tick > tTop), 6000, "past the tpl");
    assert.deepEqual(live.map((r) => r.tplN), [1, 1, 1], "the command ran more than once somewhere");
    let common = 0;
    for (const [t, h] of W.hs) for (const r of [B, Cc]) {
      if (!r.hs.has(t)) continue;
      assert.equal(r.hs.get(t), h, "wireHash differs at tick " + t);
      common++;
    }
    assert.ok(common > 40, "too few common ticks: " + common);
    const d = await (await fetch("http://127.0.0.1:" + PORT + "/debug?room=" + CODE + "&n=0")).json();
    assert.equal(d.стаи[0].cmds.ticks, 1, "the relay archived the command more than once");
    for (const r of live) assert.equal(r.net.status().dead, false, r.net.status().msg);
  } finally {
    clearInterval(iv);
    for (const r of live) r.loop.stop();
  }
});
