// net-adapter.test.mjs — B0 Task 12: the net adapter behind the Net port.
// src/adapters/net-relay/relay-net.js (createRelayNet) talks to a real relay
// (node net-server.js, PAC_PORT=8832, spawned here; only that child is
// killed). Two adapters run in this one process over `ws`, pumped by a
// timer. The adapter never touches a world: the tests record what it
// delivers through onTick(tick, codes, cmds, stage, needHash) and answer
// needHash with a hash of that tick's record, so the H alarm runs too.
//  1. two adapters in one room see identical (tick, codes, cmds) streams
//     for 300 ticks;
//  2. cmd ordering: a cmd is stamped with the tick the next I covers
//     (> every tick the sender already committed), its X reaches the other
//     side before any I that covers that tick, and both deliver it at that
//     tick (before that tick's codes are stepped — cmds come with the tick);
//  3. a create with the wrong rulesHex rejects with RULES MISMATCH;
//  4. the client mirrors the relay's X rule: a 5th cmd for one tick is
//     refused (false), never applied locally;
//  5. a taker's catch-up bundle: cmds below C go to the app's replay,
//     cmds at ticks >= C come through onTick; cmds are refused until the
//     taker's BACK tick is known.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRelayNet } from "../src/adapters/net-relay/relay-net.js";
import { D } from "../src/adapters/net-relay/lockstep.js";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = require("ws");
const Core = await import("../src/core/index.js");

const PORT = 8832;
const URL = "ws://127.0.0.1:" + PORT + "/room";
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let relay = null;
const nets = [];
before(async () => {
  // PAC_LOBBY: a 2-seat room waits for both seats (test 1 starts both at
  // tick 0); startNow() still starts a room alone (test 5). PAC_RESUME_MS:
  // a left seat is released after 1.5 s (the resume test).
  relay = spawn(process.execPath, ["net-server.js"], {
    cwd: ROOT, env: { ...process.env, PAC_PORT: String(PORT), PAC_LOBBY: "30000",
                              PAC_RESUME_MS: "1500" },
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
  for (const n of nets) { try { await n.close(); } catch (e) {} }
  if (relay) { relay.removeAllListeners("exit"); relay.kill("SIGKILL"); }
});

function fnv(s, h) {
  h = (h === undefined ? 0x811c9dc5 : h) >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
// an adapter plus what it delivered; onTick may call `script` to press keys
// and send cmds, as an app would from its tick
function makeNet(id, rulesHex) {
  const net = createRelayNet({ url: URL, id: id, rulesHex: rulesHex === undefined ? RULES_HEX : rulesHex,
                               WebSocket: WebSocket, wireMax: 100000 });
  nets.push(net);
  const rec = { net: net, stream: [], h: 0, script: null, sent: [] };
  net.onTick((tick, codes, cmds, stage, needHash) => {
    rec.stream.push([tick, codes.slice(), cmds.map((e) => [e[0], e[1]])]);
    // per-tick hash (not chained): a taker starts at C, its peers at 0
    rec.h = fnv(JSON.stringify([tick, codes, cmds, stage]));
    if (rec.script) rec.script(tick);
    return needHash ? rec.h : undefined;
  });
  return rec;
}
function pumpAll(recs) {
  const iv = setInterval(() => { for (const r of recs) if (!r.paused) r.net.pump(4); }, 4);
  return () => clearInterval(iv);
}
async function until(pred, ms, what) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error("timeout: " + what);
    await sleep(5);
  }
}
// deterministic per-seat script: a key now and then, a cmd now and then
function script(rec, seat) {
  return (tick) => {
    if (tick % 7 === seat) rec.net.sendCode(1 + ((tick + seat) % 4));
    if (tick % 23 === 5 + seat) {
      const T = rec.net.status().tick, top = rec.net.status().relTop;
      const c = { k: "test", from: seat, at: tick };
      const s = rec.net.sendCmd(c);
      assert.notEqual(s, false, "a cmd within the window is accepted");
      rec.sent.push({ T: T, top: top, S: s, c: c });
    }
  };
}

const A1 = "aaaaaaaa-0000-4000-8000-000000000001";
const B1 = "bbbbbbbb-0000-4000-8000-000000000002";
let pair = null;     // test 1's recordings, reused by test 2

test("two adapters in one room see identical (tick, codes, cmds) streams for 300 ticks", async () => {
  const a = makeNet(A1), b = makeNet(B1);
  const pa = a.net.open("STREAM@2", { create: true, nick: "ann" });
  await sleep(50);
  const pb = b.net.open("STREAM@2", { nick: "bob" });
  const [ra, rb] = await Promise.all([pa, pb]);
  assert.equal(ra.N, 2); assert.equal(rb.N, 2);
  assert.equal(ra.seed, rb.seed);
  assert.deepEqual([ra.seat, rb.seat].sort(), [0, 1]);
  assert.equal(ra.bundle, undefined, "both seated at tick 0: no catch-up");
  a.script = script(a, ra.seat); b.script = script(b, rb.seat);
  const stop = pumpAll([a, b]);
  try {
    await until(() => a.stream.length >= 300 && b.stream.length >= 300, 30000, "300 ticks");
  } finally { stop(); }
  for (const r of [a, b]) {
    const st = r.net.status();
    assert.equal(st.dead, false, "no death: " + st.msg);
    assert.equal(st.desync, false);
  }
  const sa = a.stream.slice(0, 300), sb = b.stream.slice(0, 300);
  assert.equal(sa[0][0], 0);
  for (let i = 0; i < 300; i++) assert.equal(sa[i][0], i, "ticks in order");
  assert.deepEqual(sa, sb);
  const cmds = sa.flatMap((e) => e[2]);
  assert.ok(cmds.some((e) => e[0] === 0) && cmds.some((e) => e[0] === 1),
            "cmds from both seats in the stream");
  assert.ok(sa.some((e) => e[1][0] !== 0) && sa.some((e) => e[1][1] !== 0),
            "codes from both seats in the stream");
  pair = { a, b, ra, rb };
});

test("cmd ordering: stamped past the committed frontier, X before the covering I, delivered at that tick on both", () => {
  assert.ok(pair, "needs test 1");
  const { a, b, ra, rb } = pair;
  let checked = 0;
  for (const [snd, rcv, seat] of [[a, b, ra.seat], [b, a, rb.seat]]) {
    const wire = rcv.net.status().wire;
    for (const s of snd.sent) {
      if (s.S >= 300) continue;
      // the next uncommitted tick: past every I the sender had sent, and
      // at least D past the tick it was stepping
      assert.equal(s.S, s.top + 1);
      assert.ok(s.S >= s.T + D - 1, "S " + s.S + " >= T+D-1 " + (s.T + D - 1));
      // on the receiver's wire: the X came before any I from that seat
      // covering S
      const xi = wire.findIndex((w) => w.d === "rx" && w.t === "X" && w.src === seat && w.tk === s.S);
      assert.ok(xi >= 0, "X for tick " + s.S + " reached the other side");
      const ii = wire.findIndex((w) => w.d === "rx" && w.t === "I" && w.src === seat &&
                                       w.tk <= s.S && w.hi >= s.S);
      assert.ok(ii < 0 || xi < ii, "X (" + xi + ") before the covering I (" + ii + ")");
      // both deliver it AT S, with S's frame
      for (const r of [snd, rcv]) {
        const e = r.stream[s.S];
        assert.equal(e[0], s.S);
        assert.ok(e[2].some((x) => x[0] === seat && JSON.stringify(x[1]) === JSON.stringify(s.c)),
                  "cmd delivered at its tick");
      }
      checked++;
    }
  }
  assert.ok(checked >= 10, "checked " + checked + " cmds");
});

test("a create with the wrong rulesHex rejects with RULES MISMATCH", async () => {
  const r = makeNet("cccccccc-0000-4000-8000-000000000003", "deadbeef");
  await assert.rejects(r.net.open("WRONGRULES@2", { create: true }), /RULES MISMATCH/);
  assert.equal(r.net.status().dead, true);
});

test("the X window is mirrored: a 5th cmd for one tick is refused and never delivered", async () => {
  const a = makeNet("dddddddd-0000-4000-8000-000000000004");
  // startNow() may come before the welcome (the human start key in "ready")
  const pa = a.net.open("CAP@2", { create: true });
  a.net.startNow();
  await pa;
  const stop = pumpAll([a]);
  let S = -1;
  try {
    await until(() => a.stream.length >= 20, 10000, "20 ticks");
    a.paused = true;
    const got = [];
    for (let i = 0; i < 5; i++) got.push(a.net.sendCmd({ k: "test", i: i }));
    S = got[0];
    assert.deepEqual(got, [S, S, S, S, false], "4 per tick, then refused");
    a.paused = false;
    await until(() => a.stream.length > S + 1, 10000, "past S");
    const at = a.stream[S][2];
    assert.deepEqual(at.map((e) => e[1].i), [0, 1, 2, 3], "only the 4 accepted, in order");
  } finally { stop(); }
  // the relay took the same 4 (its log: one "X" line per accepted X)
  const dbg = await (await fetch("http://127.0.0.1:" + PORT + "/debug?room=CAP&n=400")).json();
  const xs = dbg.стаи[0].последниКадри.filter((f) => f.t === "X");
  assert.deepEqual(xs.map((f) => f.tk), [S, S, S, S]);
});

test("taker: bundle cmds below C go to the replay, at/after C through onTick; cmds wait for BACK", async () => {
  const a = makeNet("eeeeeeee-0000-4000-8000-000000000005");
  const pa = a.net.open("TAKE@2", { create: true });
  a.net.startNow();
  const ra = await pa;
  assert.equal(ra.seat, 0);
  const stop = pumpAll([a]);
  let b = null;
  try {
    await until(() => a.stream.length >= 30, 10000, "30 ticks alone");
    const early = a.net.sendCmd({ k: "test", early: 1 });
    assert.notEqual(early, false);
    await until(() => a.stream.length >= 45, 10000, "45 ticks alone");
    a.paused = true;
    await sleep(50);
    const late = a.net.sendCmd({ k: "test", late: 1 });   // stamped at the frontier
    assert.notEqual(late, false);
    await sleep(50);
    b = makeNet("ffffffff-0000-4000-8000-000000000006");
    const rb = await b.net.open("TAKE@2", {});
    assert.equal(rb.seat, 1);
    assert.ok(rb.bundle, "a taker gets the bundle");
    const C = rb.bundle.C;
    assert.ok(early < C, "early cmd below C");
    assert.ok(late >= C, "late cmd at/after C (" + late + " >= " + C + ")");
    assert.ok(rb.bundle.cmds.every((e) => e[0] < C), "bundle keeps cmds below C only");
    if (early >= rb.bundle.T0)
      assert.deepEqual(rb.bundle.cmds.map((e) => e[0]), [early], "the early cmd goes to the replay");
    // the app's replay of the bundle on a real core world
    const w = Core.createWorld({ seed: rb.seed, nHeroes: rb.N });
    const { replayBundle } = await import("../src/adapters/net-relay/catchup.js");
    const rep = replayBundle(w, rb.bundle);
    assert.equal(rep.ok, true, rep.why);
    assert.equal(w.tick, C);
    assert.equal(b.net.sendCmd({ k: "test" }), false, "taker: refused until BACK");
    a.paused = false;
    const stop2 = pumpAll([b]);
    try {
      await until(() => b.stream.length >= 60 && a.stream.length >= C + 60, 15000, "60 ticks together");
      assert.equal(b.stream[0][0], C, "the taker delivers from C");
      const bAt = b.stream.find((e) => e[0] === late);
      assert.ok(bAt && bAt[2].some((x) => x[0] === 0 && x[1].late === 1), "late cmd via onTick on the taker");
      const aAt = a.stream[late];
      assert.ok(aAt[2].some((x) => x[0] === 0 && x[1].late === 1), "and on the sender");
      // on the overlap (the taker can run up to D ticks ahead of the sender)
      const nA = a.stream.length;
      for (const e of b.stream) if (e[0] < nA) assert.deepEqual(a.stream[e[0]], e, "same stream from C");
      await until(() => b.net.status().backPending === false, 5000, "BACK");
      const s = b.net.sendCmd({ k: "test", taker: 1 });
      assert.notEqual(s, false, "after BACK the taker can send");
      await until(() => b.stream.length && b.stream[b.stream.length - 1][0] > s &&
                        a.stream.length > s, 10000, "past taker cmd");
      assert.ok(a.stream[s][2].some((x) => x[0] === 1 && x[1].taker === 1));
      assert.deepEqual(b.stream.find((e) => e[0] === s), a.stream[s]);
      for (const r of [a, b]) assert.equal(r.net.status().dead, false, r.net.status().msg);
    } finally { stop2(); }
  } finally { stop(); }
});

// Fix round 1, finding 1: after a seat bundle the relay's X frontier is
// max(T_old, C-1, R-1). The adapter refuses cmds until an I/F with
// hi >= C+D-1 reached the relay (topSure). A stranger resumes a seat with a
// stream (its holder left, PAC_RESUME_MS ran out) while its preload is
// dropped: sendCmd right after open is refused; once a real I went out the
// stamp is > C+D-1 and both sides deliver it at that tick.
test("resume (seat with a stream): no cmd until the frontier is proven, then stamped > C+D-1", async () => {
  const a = makeNet("12121212-0000-4000-8000-000000000007");
  const b = makeNet("13131313-0000-4000-8000-000000000008");
  const pa = a.net.open("RESUME@2", { create: true });
  await sleep(50);
  const pb = b.net.open("RESUME@2", {});
  const [ra, rb] = await Promise.all([pa, pb]);
  assert.deepEqual([ra.seat, rb.seat], [0, 1]);
  const stop = pumpAll([a, b]);
  let c = null, stop2 = null;
  try {
    await until(() => a.stream.length >= 40, 10000, "40 ticks together");
    b.paused = true;
    await b.net.close();                      // the holder leaves for good
    // the seat pends PAC_RESUME_MS, then the relay opens the hole (V)
    await until(() => a.net.status().wire.some((w) => w.d === "rx" && w.t === "V"),
                10000, "seat 1 released");
    c = makeNet("14141414-0000-4000-8000-000000000009");
    c.net.setDrop(true);                       // the preload I never leaves
    const rc = await c.net.open("RESUME@2", {});
    assert.equal(rc.seat, 1);
    assert.ok(rc.bundle && rc.bundle.backPending === undefined, "a resume, not a taker");
    const C = rc.bundle.C;
    assert.ok(c.net.status().wire.some((w) => w.d === "tx-" && w.t === "I" && w.tk === C),
              "the preload was dropped");
    c.net.setDrop(false);
    assert.equal(c.net.status().topSure, false);
    assert.equal(c.net.sendCmd({ k: "test", early: 1 }), false, "refused: frontier unproven");
    stop2 = pumpAll([c]);
    await until(() => c.net.status().topSure, 10000, "frontier proven");
    const s = c.net.sendCmd({ k: "test", stranger: 1 });
    assert.notEqual(s, false);
    assert.ok(s > C + D - 1, "stamp " + s + " > C+D-1 " + (C + D - 1));
    await until(() => a.stream.length > s && c.stream.some((e) => e[0] > s), 15000, "past the stamp");
    assert.ok(a.stream[s][2].some((x) => x[0] === 1 && x[1].stranger === 1), "delivered on the peer at s");
    assert.deepEqual(c.stream.find((e) => e[0] === s), a.stream[s], "same tick on both");
    assert.ok(!a.stream.some((e) => e[2].some((x) => x[1].early === 1)), "the refused cmd never ran");
    for (const r of [a, c]) assert.equal(r.net.status().dead, false, r.net.status().msg);
  } finally { stop(); if (stop2) stop2(); }
});

// Fix round 1, finding 2: the ported createWatcher is built on
// createRowFeed. Parity with the old UMD net-catchup.js createWatcher: the
// same message stream (tail, I, a gap, F, V with codes, BACK, a late V,
// a wrong H) on the same core gives the same rows, ticks, hashes, scene
// and desync at every step.
test("watcher parity: the ported createWatcher (on createRowFeed) = net-catchup.js", async () => {
  const OldCore = require("../pacman-core.js");
  const Old = require("../net-catchup.js");
  const { makeCatchup } = await import("../src/adapters/net-relay/catchup.js");
  const New = makeCatchup(OldCore);
  const N = 3, seed = 4242;
  let rnd = 7;
  const r = () => (rnd = (Math.imul(rnd, 1103515245) + 12345) >>> 0) % 5;
  const tail = [];
  for (let s = 0; s < N; s++) { const row = []; for (let t = 0; t < 10; t++) row.push(r()); tail.push(row); }
  const I = (src, from, to) => { const codes = []; for (let t = from; t <= to; t++) codes.push(r()); return { t: "I", tick: from, codes, src }; };
  // script: messages and stepReady(k) calls, in order
  const script = [
    ["step", 20],                                   // the tail: 0..9
    I(0, 10, 19), I(1, 10, 19), I(2, 10, 14),       // seat 2 stops at 14: a gap
    ["step", 20],                                   // stops at 15
    { t: "F", tick: 15, code: 3, src: 0 },
    { t: "V", seat: 2, from: 17, codes: [2, 1] },   // seat 2's stream 15..16, out from 17
    ["step", 20],                                   // 15..19
    I(0, 20, 39), I(1, 20, 34),
    { t: "BACK", seat: 2, from: 30 },               // seat 2 back at 30
    ["step", 5],
    { t: "p", src: 0, on: 1 },
    ["step", 20],                                   // stops at 30 (seat 2 rows missing)
    I(2, 30, 39), I(1, 35, 44), I(0, 40, 44), I(2, 40, 44),
    ["step", 3],
    { t: "V", seat: 1, from: 41, codes: [] },       // seat 1 out from 41 (no codes)
    { t: "H", tick: 44, h: 12345, src: 0 },          // a wrong hash, before the tick
    ["step", 50],                                   // runs to 44 and flags it
    { t: "V", seat: 0, from: 3, codes: [] },        // late V: ignored after desync
    ["step", 5],
  ];
  const mk = (Lib) => Lib.createWatcher({ PacCore: OldCore, seed, N, T0: 0, C: 10,
                                          snap: null, tail, out: [], tl: [], hs: [] });
  const run = (wt) => {
    const log = [];
    const snap = () => log.push(JSON.stringify({
      cursor: wt.cursor, steps: wt.steps, desync: wt.desync, cmp: wt.cmp,
      rows: Array.from(wt.rows.entries()).sort((x, y) => x[0] - y[0]),
      out: Array.from(wt.out.entries()), retiring: Array.from(wt.retiring.entries()),
      ownH: Array.from(wt.ownH.entries()), hash: wt.w.tickHash(), tick: wt.w.tick,
      alive: wt.w.heroes.map((h) => !!h.alive) }));
    for (const e of script) {
      if (Array.isArray(e)) wt.stepReady(e[1]); else wt.feed(e);
      snap();
    }
    return log;
  };
  const lo = run(mk(Old)), ln = run(mk(New));
  assert.deepEqual(ln, lo);
  const last = JSON.parse(lo[lo.length - 1]);
  assert.ok(last.steps >= 44, "stepped " + last.steps);
  assert.match(String(last.desync), /hash@tick44/, "the wrong H is flagged the same");
  assert.ok(lo.some((x) => JSON.parse(x).alive[2] === false) &&
            JSON.parse(lo[lo.length - 3]).alive[2] === true, "seat 2 left and came back");
});

// ---- T14 fix round 1 ----
// a WebSocket that records every message it sends (JSON-parsed)
function recordingWS(out) {
  return class extends WebSocket {
    send(d) { try { out.push(JSON.parse(String(d))); } catch (e) {} return super.send(d); }
  };
}

test("close() sends {t:\"leave\"}: the peer sees the seat freed (V) at once, not after the resume hold", async () => {
  const sent = [];
  const a = createRelayNet({ url: URL, id: "cccccccc-0000-4000-8000-000000000003", rulesHex: RULES_HEX,
                             WebSocket: recordingWS(sent), wireMax: 100000 });
  const ra = { net: a, stream: [] };
  a.onTick((t) => { ra.stream.push(t); });
  nets.push(a);
  const b = makeNet("dddddddd-0000-4000-8000-000000000004");
  const pa = a.open("LEAVE@2", { create: true });
  await sleep(50);
  const pb = b.net.open("LEAVE@2", {});
  const [oa] = await Promise.all([pa, pb]);
  const stop = pumpAll([ra, b]);
  try {
    await until(() => ra.stream.length >= 20 && b.stream.length >= 20, 10000, "20 ticks");
    const t0 = Date.now();
    await a.close();
    assert.ok(sent.some((m) => m.t === "leave"), "leave went out before the close");
    await until(() => b.net.status().wire.some((e) => e.d === "rx" && e.t === "V"), 1200, "V for the left seat");
    // PAC_RESUME_MS is 1500 here: a bare close would free the seat only after it
    assert.ok(Date.now() - t0 < 1200, "freed at once (" + (Date.now() - t0) + " ms)");
    assert.equal(oa.seat >= 0, true);
  } finally { stop(); }
});

test("setHidden(true) sends p on:1 every keepMs; setHidden(false) sends p on:0 and the net lives", async () => {
  const sent = [];
  const a = createRelayNet({ url: URL, id: "eeeeeeee-0000-4000-8000-000000000005", rulesHex: RULES_HEX,
                             WebSocket: recordingWS(sent), wireMax: 100000, keepMs: 60 });
  nets.push(a);
  a.onTick(() => {});
  const po = a.open("HIDE@2", { create: true });
  a.startNow();                       // alone in a 2-seat room: start now
  await po;
  a.setHidden(true);
  await sleep(400);
  const on1 = sent.filter((m) => m.t === "p" && m.on === 1);
  assert.ok(on1.length >= 4, "keepalive repeats while hidden (" + on1.length + ")");
  assert.ok(on1.every((m) => m.src === a.status().seat));
  a.setHidden(false);
  const n = sent.length;
  await sleep(200);
  assert.deepEqual(sent.filter((m) => m.t === "p").at(-1), { t: "p", on: 0, src: a.status().seat });
  assert.equal(sent.slice(n).filter((m) => m.t === "p" && m.on === 1).length, 0, "the keepalive stopped");
  assert.equal(a.status().dead, false);
});

test("setHidden(false) after more than deadMs hidden: the net dies (the match is over)", async () => {
  let t = 1000;
  const a = createRelayNet({ url: URL, id: "ffffffff-0000-4000-8000-000000000006", rulesHex: RULES_HEX,
                             WebSocket: WebSocket, now: () => t });
  nets.push(a);
  a.onTick(() => {});
  const po = a.open("HIDE2@2", { create: true });
  a.startNow();                       // alone in a 2-seat room: start now
  await po;
  a.setHidden(true);
  t += 10001;
  a.setHidden(false);
  assert.equal(a.status().dead, true);
  assert.match(a.status().msg, /paused 10 s/);
});

test("the welcome carries the room's rules: a conquest create with coolTicks 5 opens with the relay's 20", async () => {
  const id = "abababab-0000-4000-8000-000000000007";
  const a = createRelayNet({ url: URL, id: id, rulesHex: RULES_HEX, WebSocket: WebSocket });
  nets.push(a);
  a.onTick(() => {});
  const code = "MAZE-" + (Core.fnv1a(id) >>> 0).toString(16).padStart(8, "0").toUpperCase();
  const op = await a.open(code, { create: true, mode: "conquest", coolTicks: 5 });
  assert.equal(op.mode, "conquest");
  assert.equal(op.coolTicks, 20, "the relay clamps cool to 20..6000");
});
