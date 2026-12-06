// net-adapter.test.mjs — B0 Task 12: the net adapter behind the Net port.
// src/adapters/net-relay/relay-net.js (createRelayNet) talks to a real relay
// (node net-server.js, PAC_PORT=8832, spawned here; only that child is
// killed). Two adapters run in this one process over `ws`, pumped by a
// timer. The adapter never touches a world: the tests record what it
// delivers through onTick(tick, codes, cmds, stage, needHash) and answer
// needHash with a hash of that tick's record, so the H alarm runs too.
//  1. two adapters in one (classic) room see identical (tick, codes, cmds)
//     streams for 300 ticks; their cmds are refused (cap fix: the relay
//     takes X only from the owner of an owned room) and never delivered;
//  2. cmd ordering (owned room, owner + a watcher of it): a cmd is stamped
//     with the tick the next I covers (> every tick the sender already
//     committed), its X reaches the watcher before any I that covers that
//     tick, and both deliver it at that tick;
//  3. a create with the wrong rulesHex rejects with the refused.rules text
//     (the relay sends the key, the adapter translates it);
//  4. the client mirrors the relay's X rule: a 5th cmd for one tick is
//     refused (false), never applied locally;
//  5. a taker's catch-up bundle in a classic room: no cmds, refused before
//     and after BACK, the same stream from C;
//  6. cap fix: the sender applies a cmd iff the relay accepts it (classic,
//     conquest before own, right after O, after owned; the watcher's XC
//     is never applied by the sender — Task 8, net §6.2).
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
const Core = await import("./fixtures/core.mjs");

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
  // a left seat is released after 1.5 s (the resume test). PAC_LOG: the
  // /debug log keeps every X line (the cap-fix tests compare it with what
  // the sender applied).
  relay = spawn(process.execPath, ["net-server.js"], {
    cwd: ROOT, env: { ...process.env, PAC_DEBUG_OPEN: "1", PAC_PORT: String(PORT), PAC_LOBBY: "30000",
                              PAC_RESUME_MS: "1500", PAC_LOG: "100000" },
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
function makeNet(id, rulesHex, extra) {
  const net = createRelayNet({ url: URL, id: id, rulesHex: rulesHex === undefined ? RULES_HEX : rulesHex,
                               WebSocket: WebSocket, wireMax: 100000, ...(extra || {}) });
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
// Task 7 (net §6.8, named contract change): the room kind (mode) and the
// world's options are separate; a conquest create carries its world's mode
// in the opaque worldOpts envelope, as the app does (main.js conquestOpts).
const CQ = { mode: "conquest" };

// deterministic per-seat script: a key now and then, a cmd now and then.
// accept: whether the room takes this seat's cmds (Task 8, net §6.2: any
// seat of a room with rules — a classic room too; one without rules keeps
// no X archive and takes none) — sendCmd must say so exactly
function script(rec, seat, accept) {
  return (tick) => {
    if (tick % 7 === seat) rec.net.sendCode(1 + ((tick + seat) % 4));
    if (tick % 23 === 5 + seat) {
      const T = rec.net.status().tick, top = rec.net.status().relTop;
      const c = { k: "test", from: seat, at: tick };
      const s = rec.net.sendCmd(c);
      if (accept) assert.notEqual(s, false, "a cmd within the window is accepted");
      else assert.equal(s, false, "a cmd in a room without rules is refused");
      rec.sent.push({ T: T, top: top, S: s, c: c });
    }
  };
}
// an owned room through the adapter — a conquest create, then the page's
// result {t:"O", r:{k:"conquered"}} (Task 8, net §6.5; it replaced
// {t:"conquered"}); the lone seat agrees with itself, the relay's
// {t:"owned"} makes this seat the owner
async function ownedNet(id, code) {
  const a = makeNet(id);
  const op = await a.net.open(code, { create: true, mode: "conquest", worldOpts: CQ });
  assert.equal(op.seat, 0);
  assert.equal(a.net.status().owned, false, "a fresh maze is not owned");
  assert.equal(a.net.sendOutcome(0, { k: "conquered" }, 0), true);
  await until(() => a.net.status().owned === true, 5000, "owned");
  return { a, op };
}
async function watchNet(id, code) {
  const w = makeNet(id);
  const op = await w.net.open(code, { watch: true, mode: "conquest" });
  assert.equal(op.seat, -1);
  return { w, op };
}
const relayXs = async (code) => {
  const d = await (await fetch("http://127.0.0.1:" + PORT + "/debug?room=" + code + "&n=2000")).json();
  return { log: d.стаи[0].последниКадри.filter((f) => f.t === "X").map((f) => f.tk),
           ticks: d.стаи[0].cmds.ticks };
};

const A1 = "aaaaaaaa-0000-4000-8000-000000000001";
const B1 = "bbbbbbbb-0000-4000-8000-000000000002";

// Task 8 (net §6.2, named contract change): the relay takes X from any
// seat of a room with rules, so the classic room's cmds — refused under the
// old owner-only gate — are now accepted, delivered on both and archived.
test("two adapters in one classic room see identical (tick, codes, cmds) streams for 300 ticks; cmds accepted from both seats", async () => {
  const a = makeNet(A1), b = makeNet(B1);
  const pa = a.net.open("STREAM@2", { create: true, nick: "ann" });
  await sleep(50);
  const pb = b.net.open("STREAM@2", { nick: "bob" });
  const [ra, rb] = await Promise.all([pa, pb]);
  assert.equal(ra.N, 2); assert.equal(rb.N, 2);
  assert.equal(ra.seed, rb.seed);
  assert.deepEqual([ra.seat, rb.seat].sort(), [0, 1]);
  assert.equal(ra.bundle, undefined, "both seated at tick 0: no catch-up");
  a.script = script(a, ra.seat, true); b.script = script(b, rb.seat, true);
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
  assert.ok(a.sent.length >= 10 && b.sent.length >= 10, "both seats tried cmds");
  const sent = a.sent.concat(b.sent);
  for (const x of sent) if (x.S < 300)
    assert.ok(sa[x.S][2].some((y) => JSON.stringify(y[1]) === JSON.stringify(x.c)),
              "an accepted cmd delivered at its stamp " + x.S);
  assert.equal(sa.flatMap((e) => e[2]).length, sent.filter((x) => x.S < 300).length,
               "only the accepted cmds were delivered");
  assert.ok(sa.some((e) => e[1][0] !== 0) && sa.some((e) => e[1][1] !== 0),
            "codes from both seats in the stream");
  for (const r of [a, b])
    assert.equal(r.net.status().wire.some((w) => w.t === "X"), true, "an X on the wire");
  await sleep(100);
  const rx = await relayXs("STREAM");
  assert.deepEqual(rx.log.slice().sort((p, q) => p - q), sent.map((x) => x.S).sort((p, q) => p - q),
                   "the relay took exactly the accepted cmds");
});

test("cmd ordering (owned room): stamped past the committed frontier, X before the covering I, delivered at that tick on the owner and a watcher", async () => {
  const ID = "a0a0a0a0-0000-4000-8000-00000000000a";
  const { a, op } = await ownedNet(ID, "ORDER");
  const stop = pumpAll([a]);
  let stop2 = null;
  try {
    await until(() => a.stream.length >= 10, 10000, "10 ticks");
    const { w, op: ow } = await watchNet(ID, "ORDER");
    const C = ow.bundle.C;
    a.script = script(a, op.seat, true);
    stop2 = pumpAll([w]);
    await until(() => a.stream.length >= C + 300 && w.stream.length >= 300, 30000, "300 ticks");
    for (const r of [a, w]) assert.equal(r.net.status().dead, false, r.net.status().msg);
    const wire = w.net.status().wire;
    let checked = 0;
    for (const s of a.sent) {
      if (s.S >= C + 300) continue;
      assert.equal(s.S, s.top + 1);
      assert.ok(s.S >= s.T + D - 1, "S " + s.S + " >= T+D-1 " + (s.T + D - 1));
      const xi = wire.findIndex((e) => e.d === "rx" && e.t === "X" && e.src === op.seat && e.tk === s.S);
      assert.ok(xi >= 0, "X for tick " + s.S + " reached the watcher");
      const ii = wire.findIndex((e) => e.d === "rx" && e.t === "I" && e.src === op.seat &&
                                       e.tk <= s.S && e.hi >= s.S);
      assert.ok(ii < 0 || xi < ii, "X (" + xi + ") before the covering I (" + ii + ")");
      const ea = a.stream[s.S], ew = w.stream.find((e) => e[0] === s.S);
      assert.equal(ea[0], s.S);
      assert.ok(ea[2].some((x) => x[0] === op.seat && JSON.stringify(x[1]) === JSON.stringify(s.c)),
                "cmd delivered at its tick on the owner");
      assert.deepEqual(ew, ea, "the watcher's tick equals the owner's");
      checked++;
    }
    assert.ok(checked >= 10, "checked " + checked + " cmds");
    // the sender applied exactly what the relay accepted. Race fix (Task 7):
    // the pumps stop first — a cmd the script sent while /debug was in
    // flight (seen: n=13 before the fetch, 14 after) is not a mismatch.
    stop(); if (stop2) stop2();
    await sleep(200);
    const rx = await relayXs("ORDER");
    assert.deepEqual(rx.log, a.sent.map((s) => s.S));
  } finally { stop(); if (stop2) stop2(); }
});

test("a create with the wrong rulesHex rejects with the refused.rules text", async () => {
  const r = makeNet("cccccccc-0000-4000-8000-000000000003", "deadbeef");
  await assert.rejects(r.net.open("WRONGRULES@2", { create: true }),
    { message: "Entry refused: this page is out of date (different rules) — reload the page" });
  assert.equal(r.net.status().dead, true);
  assert.equal(r.net.status().refused, "refused.rules");
});

test("the X window is mirrored (owned room): a 5th cmd for one tick is refused and never delivered", async () => {
  const { a } = await ownedNet("dddddddd-0000-4000-8000-000000000004", "CAP");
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
  assert.deepEqual((await relayXs("CAP")).log, [S, S, S, S]);
});

// Task 8 (net §6.2, named contract change): a classic room with rules takes
// X from any seat — the early cmd is in the bundle, the taker's after BACK
// and the seat's late one are accepted (a taker before BACK stays refused).
test("taker in a classic room: the early cmd in the bundle, refused before BACK, accepted after; the same stream from C", async () => {
  const a = makeNet("eeeeeeee-0000-4000-8000-000000000005");
  const pa = a.net.open("TAKE@2", { create: true });
  a.net.startNow();
  const ra = await pa;
  assert.equal(ra.seat, 0);
  const stop = pumpAll([a]);
  let b = null;
  try {
    await until(() => a.stream.length >= 30, 10000, "30 ticks alone");
    const sE = a.net.sendCmd({ k: "test", early: 1 });
    assert.notEqual(sE, false, "classic with rules: accepted");
    await until(() => a.stream.length >= 45, 10000, "45 ticks alone");
    a.paused = true;
    await sleep(50);
    b = makeNet("ffffffff-0000-4000-8000-000000000006");
    const rb = await b.net.open("TAKE@2", {});
    assert.equal(rb.seat, 1);
    assert.ok(rb.bundle, "a taker gets the bundle");
    const C = rb.bundle.C;
    assert.ok(sE < C, "the early cmd is below C");
    assert.deepEqual(rb.bundle.cmds, [[sE, 0, { k: "test", early: 1 }]], "the bundle carries the early cmd");
    const w = Core.createWorld({ seed: rb.seed, nHeroes: rb.N });
    const { replayBundle } = await import("../src/adapters/net-relay/catchup.js");
    const rep = replayBundle(w, rb.bundle);
    assert.equal(rep.ok, true, rep.why);
    assert.equal(w.tick, C);
    assert.equal(b.net.sendCmd({ k: "test" }), false, "taker before BACK: refused");
    a.paused = false;
    const stop2 = pumpAll([b]);
    try {
      await until(() => b.stream.length >= 60 && a.stream.length >= C + 60, 15000, "60 ticks together");
      assert.equal(b.stream[0][0], C, "the taker delivers from C");
      const nA = a.stream.length;
      for (const e of b.stream) if (e[0] < nA) assert.deepEqual(a.stream[e[0]], e, "same stream from C");
      await until(() => b.net.status().backPending === false && b.net.status().topSure, 5000, "BACK");
      const sB = b.net.sendCmd({ k: "test", taker: 1 });
      assert.notEqual(sB, false, "after BACK: accepted");
      const sL = a.net.sendCmd({ k: "test", late: 1 });
      assert.notEqual(sL, false, "the seat's late cmd: accepted");
      const last = Math.max(sB, sL);
      await until(() => a.stream.length > last + 1 && b.stream.some((e) => e[0] > last), 10000, "past both");
      const got = (r) => r.stream.flatMap((e) => e[2].map((x) => [e[0], x[0], Object.keys(x[1])[1]]));
      const late = [[sB, 1, "taker"], [sL, 0, "late"]].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      const norm = (l) => l.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      assert.deepEqual(norm(got(a)), norm([[sE, 0, "early"]].concat(late)), "the seat applied all three");
      assert.deepEqual(norm(got(b)), late, "the taker applied the two from C");
      assert.deepEqual((await relayXs("TAKE")).log.slice().sort((p, q) => p - q),
                       [sE, sB, sL].sort((p, q) => p - q), "the relay took the three");
      for (const r of [a, b]) assert.equal(r.net.status().dead, false, r.net.status().msg);
    } finally { stop2(); }
  } finally { stop(); }
});

// Fix round 1, finding 1 (now in an owned room — the only room that takes
// X): after a seat bundle the relay's X frontier is max(T_old, C-1, R-1).
// The adapter refuses cmds until an I/F with hi >= C+D-1 reached the relay
// (topSure). (Task 8: ownership no longer gates X; the wait for owned stays
// as a check that the resumed seat learned it.) The owner's socket drops (no reconnect: isLive false); a new
// adapter of the same tab resumes seat 0 while its preload is dropped:
// sendCmd right after open is refused; once a real I went out and owned
// came, the stamp is > C+D-1 and owner and watcher deliver it at that tick.
test("resume (owned room): no cmd until the frontier is proven and owned is back, then stamped > C+D-1", async () => {
  const ID = "12121212-0000-4000-8000-000000000007";
  const a = makeNet(ID, undefined, { isLive: () => false });
  await a.net.open("RESUME", { create: true, mode: "conquest", worldOpts: CQ });
  assert.equal(a.net.sendOutcome(0, { k: "conquered" }, 0), true);
  await until(() => a.net.status().owned === true, 5000, "owned");
  const stop = pumpAll([a]);
  let c = null, stop2 = null, stop3 = null;
  try {
    await until(() => a.stream.length >= 20, 10000, "20 ticks");
    const { w } = await watchNet(ID, "RESUME");
    stop3 = pumpAll([w]);
    await until(() => a.stream.length >= 40, 10000, "40 ticks");
    a.paused = true;
    a.net.dropSocket();                       // a drop, not a leave: the seat hangs
    await until(() => a.net.status().dead, 5000, "a dies (no reconnect)");
    c = makeNet(ID);
    c.net.setDrop(true);                       // the preload I never leaves
    const rc = await c.net.open("RESUME", { resumeSeat: 0, mode: "conquest" });
    assert.equal(rc.seat, 0);
    assert.ok(rc.bundle && rc.bundle.backPending === undefined, "a resume, not a taker");
    const C = rc.bundle.C;
    assert.ok(c.net.status().wire.some((e) => e.d === "tx-" && e.t === "I" && e.tk === C),
              "the preload was dropped");
    c.net.setDrop(false);
    assert.equal(c.net.status().topSure, false);
    assert.equal(c.net.sendCmd({ k: "test", early: 1 }), false, "refused: frontier unproven");
    stop2 = pumpAll([c]);
    await until(() => c.net.status().topSure && c.net.status().owned, 10000, "frontier proven, owned");
    const s = c.net.sendCmd({ k: "test", back: 1 });
    assert.notEqual(s, false);
    assert.ok(s > C + D - 1, "stamp " + s + " > C+D-1 " + (C + D - 1));
    await until(() => w.stream.some((e) => e[0] > s) && c.stream.some((e) => e[0] > s), 15000, "past the stamp");
    const ew = w.stream.find((e) => e[0] === s);
    assert.ok(ew[2].some((x) => x[0] === 0 && x[1].back === 1), "delivered on the watcher at s");
    assert.deepEqual(c.stream.find((e) => e[0] === s), ew, "same tick on both");
    assert.ok(!w.stream.some((e) => e[2].some((x) => x[1].early === 1)), "the refused cmd never ran");
    for (const r of [w, c]) assert.equal(r.net.status().dead, false, r.net.status().msg);
    assert.deepEqual((await relayXs("RESUME")).log, [s]);
  } finally { stop(); if (stop2) stop2(); if (stop3) stop3(); }
});

// cap fix: the property the old byte-cap test missed — every refusal by
// the relay is one the sender checks first, so the sender applies a cmd
// iff the relay accepted it (and so iff its peers / watchers get it).
// Task 8 (net §6.2, named contract change): X is taken from any seat of a
// room with rules, owned or not — the before-own and in-flight cmds that
// were refused are now accepted. The watcher's sendCmd is the commander's
// XC: it leaves (true) but is never applied by the sender; no seat here
// carries it (no onCarry), so the relay drops it once its holder leaves
// (Task 8 fix round 1, I1: not at XC_TTL while a live carrier holds it).
test("cap fix: the sender applies a cmd iff the relay accepts it (conquest before own, right after O, after owned; the watcher's XC is not applied)", async () => {
  const ID = "c4c4c4c4-0000-4000-8000-00000000000c";
  const a = makeNet(ID);
  await a.net.open("IFF", { create: true, mode: "conquest", worldOpts: CQ });
  const stop = pumpAll([a]);
  let stop2 = null;
  try {
    await until(() => a.stream.length >= 10, 10000, "10 ticks");
    const { w } = await watchNet(ID, "IFF");
    stop2 = pumpAll([w]);
    const tryCmd = (tag) => a.net.sendCmd({ k: "test", tag });
    // not owned yet: accepted (any seat)
    const s0 = tryCmd("before");
    assert.notEqual(s0, false, "before own: accepted");
    // the page's O goes out; the relay's owned has not come back
    assert.equal(a.net.sendOutcome(a.stream.length, { k: "conquered" }, 0), true);
    const sF = tryCmd("in-flight");
    assert.notEqual(sF, false, "before the relay's owned: accepted");
    await until(() => a.net.status().owned, 5000, "owned");
    const s1 = tryCmd("after");
    assert.notEqual(s1, false, "after owned: accepted");
    await until(() => w.stream.some((e) => e[0] > s1) && a.stream.length > s1 + 1, 10000, "past s1");
    const rx = await relayXs("IFF");
    assert.deepEqual(rx.log, [s0, sF, s1], "the relay accepted exactly those");
    // a watcher of the owned room (the owner's tab id, no seat): XC leaves
    assert.equal(w.net.sendCmd({ k: "test", tag: "watcher" }), true, "the watcher's XC left");
    // Task 8 fix round 1 (I1): seat a is the carrier the relay hands the XR
    // to; this test's a never stamps it (no onCarry). A held id is not
    // dropped at XC_TTL — it is dropped when its holder's seat dies (below)
    await until(() => a.net.status().carrying === 1, 5000, "a holds the carry");
    await sleep(2600);
    assert.equal(w.net.status().xcDropped, 0, "a held XC was dropped at XC_TTL");
    const applied = (r) => r.stream.flatMap((e) => e[2].map((x) => [e[0], x[1].tag]));
    const want = [[s0, "before"], [sF, "in-flight"], [s1, "after"]];
    assert.deepEqual(applied(a), want, "the sender applied exactly the accepted cmds");
    assert.deepEqual(applied(w).filter((e) => e[0] >= w.stream[0][0]),
                     want.filter((e) => e[0] >= w.stream[0][0]), "the watcher got exactly those");
    for (const r of [a, w]) assert.equal(r.net.status().dead, false, r.net.status().msg);
    // the holder leaves past the TTL: the relay drops the id, the commander hears it
    await a.net.close();
    await until(() => w.net.status().xcDropped === 1, 5000, "XC dropped when its holder left");
    assert.equal(applied(w).some((e) => e[1] === "watcher"), false, "the dropped XC ran");
  } finally { stop(); if (stop2) stop2(); }
});

// Fix round 1, finding 2: the ported createWatcher is built on
// createRowFeed. Parity with the old UMD net-catchup.js createWatcher: the
// same message stream (tail, I, a gap, F, V with codes, BACK, a late V,
// a wrong H) on the same core gives the same rows, ticks, hashes, scene
// and desync at every step. Net protocol §6.1: the ported watcher applies
// scene events through w.applySys, so the shared core is src/core (the old
// pacman-core.js has none); net-catchup.js uses applySys when present.
test("watcher parity: the ported createWatcher (on createRowFeed) = net-catchup.js", async () => {
  const Old = require("../net-catchup.js");
  const { makeCatchup } = await import("../src/adapters/net-relay/catchup.js");
  const New = makeCatchup(Core);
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
  const mk = (Lib) => Lib.createWatcher({ PacCore: Core, seed, N, T0: 0, C: 10,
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

/* Siege answers В4: a page leaving after its hero died says how long ago —
   close({dead}) sends {t:"leave", dead}; a plain close() has no dead key */
test("close({dead}) puts dead in the leave; close() sends none", async () => {
  const run = async (id, room, opts) => {
    const sent = [];
    const a = createRelayNet({ url: URL, id, rulesHex: RULES_HEX,
                               WebSocket: recordingWS(sent), wireMax: 100000 });
    nets.push(a);
    a.onTick(() => {});
    const po = a.open(room, { create: true });
    a.startNow();
    await po;
    await (opts === undefined ? a.close() : a.close(opts));
    return sent.filter((m) => m.t === "leave");
  };
  const withDead = await run("ffffffff-0000-4000-8000-000000000011", "DEAD@2", { dead: 1234 });
  assert.equal(withDead.length, 1);
  assert.equal(withDead[0].dead, 1234);
  const plain = await run("ffffffff-0000-4000-8000-000000000012", "NODEAD@2");
  assert.equal(plain.length, 1);
  assert.equal("dead" in plain[0], false, "a plain close sent a dead key");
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

// seat states Task 3: a long hide no longer ends the match on its own —
// the client asks the relay (comeBack -> resume) and lives
test("shown after long hide asks the relay", async () => {
  let t = 1000;
  const sent = [];
  const a = createRelayNet({ url: URL, id: "ffffffff-0000-4000-8000-000000000006", rulesHex: RULES_HEX,
                             WebSocket: recordingWS(sent), now: () => t });
  nets.push(a);
  a.onTick(() => {});
  const po = a.open("HIDE2@2", { create: true });
  a.startNow();                       // alone in a 2-seat room: start now
  await po;
  a.setHidden(true);
  t += 11000;
  a.setHidden(false);
  assert.equal(sent.filter((m) => m.t === "resume").length, 1, "the relay was asked");
  assert.equal(a.status().dead, false, a.status().msg);
});

// §6.8 (Task 7, named contract change): the relay no longer clamps coolTicks;
// it stores worldOpts opaque and hands them back unchanged, the core clamps.
test("the welcome carries the room's worldOpts unchanged; the core clamps coolTicks 5 to 20", async () => {
  const id = "abababab-0000-4000-8000-000000000007";
  const a = createRelayNet({ url: URL, id: id, rulesHex: RULES_HEX, WebSocket: WebSocket });
  nets.push(a);
  a.onTick(() => {});
  const code = "MAZE-" + (Core.fnv1a(id) >>> 0).toString(16).padStart(8, "0").toUpperCase();
  const op = await a.open(code, { create: true, mode: "conquest", worldOpts: { mode: "conquest", coolTicks: 5 } });
  assert.equal(op.mode, "conquest");
  assert.deepEqual(op.worldOpts, { mode: "conquest", coolTicks: 5 }, "worldOpts come back unchanged");
  assert.equal(op.coolTicks, undefined, "no named coolTicks on the wire any more");
  assert.equal(Core.createWorld({ seed: 1, ...op.worldOpts }).cq.coolTicks, 20, "the core clamps cool to 20..6000");
});

// ---- seat states Task 2: one way back, R.comeBack() ----
// a WebSocket factory the test can turn bad: while st.fail every new socket
// is a fake that closes at once; st.swallow keeps a real socket's resume
// from leaving (the relay never hears it). st.made counts the sockets made,
// st.last is the newest real one, st.sent what the real ones sent.
function flakyWS(st) {
  return function FlakyWS(url) {
    st.made++;
    if (st.hang) {                    // a dial that never connects (slow link)
      const f = { readyState: 0, send() {}, close() { if (f.readyState < 2) { f.readyState = 3; st.closes++; st.closedHung++; } } };
      st.hung.push(f);
      return f;
    }
    if (st.fail) {
      const f = { readyState: 0, send() {}, close() {} };
      setImmediate(() => { f.readyState = 3; st.closes++; if (f.onclose) f.onclose(); });
      return f;
    }
    const w = new WebSocket(url);
    const send = w.send.bind(w);
    w.send = (d) => {
      let m = null; try { m = JSON.parse(String(d)); } catch (e) {}
      if (m) st.sent.push(m);
      if (m && m.t === "resume" && st.swallow) return;
      if (m && m.t === "ident" && st.swallowIdent) return;   // the relay never answers
      send(d);
    };
    w.on("close", () => { st.closes++; });
    // st.deaf: the socket the test turns half-open (open, nothing comes in);
    // a direct w.onmessage(...) call still reaches the net
    let h = null;
    Object.defineProperty(w, "onmessage", { configurable: true, get: () => h, set: (f) => { h = f; } });
    w.addEventListener("message", (e) => { if (st.deaf !== w && h) h(e); });
    st.last = w;
    return w;
  };
}
// the back timer through a swapped clock: every wait is recorded, none
// runs by itself; fire() runs the one pending wait
function fakeClock() {
  const c = { waits: [], all: [] };
  c.setTimeout = (f, ms) => { const e = { f, ms, off: false }; c.all.push(e); c.waits.push(ms); return c.all.length; };
  c.clearTimeout = (id) => { if (c.all[id - 1]) c.all[id - 1].off = true; };
  c.pending = () => c.all.filter((e) => !e.off && !e.ran);
  c.fire = () => {
    const p = c.pending();
    assert.equal(p.length, 1, "exactly one back timer pending (" + p.length + ")");
    p[0].ran = true; p[0].f();
  };
  return c;
}
// waitPeer: the room waits for its second seat (the caller seats it and
// awaits a.opened); else the lone seat starts now
async function backNet(id, code, extra, waitPeer) {
  const st = { fail: false, hang: false, swallow: false, swallowIdent: false, made: 0, closes: 0,
               closedHung: 0, hung: [], last: null, sent: [] };
  const clk = fakeClock();
  const a = createRelayNet({ url: URL, id: id, rulesHex: RULES_HEX, WebSocket: flakyWS(st),
                             setTimeout: clk.setTimeout, clearTimeout: clk.clearTimeout,
                             ...(extra ? extra(st) : {}) });
  nets.push(a);
  a.onTick(() => {});
  a.onResume(() => {});
  const po = a.open(code + "@2", { create: true });
  if (waitPeer) { a.opened = po; await sleep(50); return { a, st, clk }; }
  a.startNow();                       // alone in a 2-seat room: start now
  await po;
  return { a, st, clk };
}

test("retries forever with growing wait", async () => {
  const { a, st, clk } = await backNet("abcdabcd-0000-4000-8000-000000000021", "BACKF");
  st.fail = true;
  a.dropSocket();
  for (let i = 0; i < 6; i++) {
    await until(() => clk.pending().length === 1 && st.closes > i, 3000, "drop " + i);
    await sleep(20);                  // the fake's close ran: still one timer
    clk.fire();
  }
  await until(() => st.closes >= 7, 3000, "the 6th fake closed");
  assert.equal(a.status().dead, false, a.status().msg);
  assert.deepEqual(clk.waits.slice(0, 6), [600, 1200, 2400, 4800, 5000, 5000]);
});

test("elsewhere stops the return", async () => {
  const { a, st, clk } = await backNet("abcdabcd-0000-4000-8000-000000000022", "BACKE");
  const ws = st.last, made = st.made;
  ws.onmessage({ data: JSON.stringify({ t: "ident", k: "elsewhere" }) });
  ws.close();
  await sleep(150);
  assert.equal(a.status().dead, true);
  assert.equal(st.made, made, "no new socket");
  assert.equal(clk.pending().length, 0, "no back timer");
});

test("back resets the wait", async () => {
  let resumed = 0;
  const { a, st, clk } = await backNet("abcdabcd-0000-4000-8000-000000000023", "BACKR");
  a.onResume(() => { resumed++; });
  st.fail = true;
  a.dropSocket();
  await until(() => clk.pending().length === 1, 3000, "first wait");
  await sleep(20);
  clk.fire();                         // a fake: the wait grows to 1200
  // the real socket and both fakes closed (a fake still connecting is a
  // try in flight: the timer would only re-arm)
  await until(() => st.closes >= 3, 3000, "the fake closed");
  st.fail = false;
  clk.fire();                         // a real socket: the seat comes back
  await until(() => resumed > 0, 5000, "resumed");
  await sleep(50);
  assert.equal(clk.pending().length, 0, "the bundle stopped the timer");
  const n = clk.waits.length;
  assert.deepEqual(clk.waits, [600, 1200, 2400]);
  st.fail = true;
  a.dropSocket();
  await until(() => clk.waits.length > n, 3000, "the next drop's wait");
  assert.equal(clk.waits[n], 600, "back: the wait starts again at 600");
  assert.equal(a.status().dead, false, a.status().msg);
});

// ruling R1: {t:"seat", state} — the asking socket already is the seat's:
// the timer stops, the tries reset, a paused seat says p on:0 and plays on
test("seat answer: stop the timer, reset the tries, unpause", async () => {
  const { a, st, clk } = await backNet("abcdabcd-0000-4000-8000-000000000024", "BACKS");
  st.swallow = true;                  // the relay never hears the resume
  a.dropSocket();
  await until(() => st.last && st.last.readyState === 1 &&
                    st.sent.filter((m) => m.t === "resume").length === 1, 3000, "redialed, resume out");
  assert.equal(clk.pending().length, 1, "a back timer waits");
  const ws = st.last;
  ws.onmessage({ data: JSON.stringify({ t: "seat", state: "paused" }) });
  assert.equal(clk.pending().length, 0, "the seat answer stopped the timer");
  assert.deepEqual(st.sent.filter((m) => m.t === "p").at(-1), { t: "p", on: 0, src: a.status().seat });
  assert.equal(a.status().dead, false, a.status().msg);
  const n = clk.waits.length;
  st.swallow = false;
  a.dropSocket();
  await until(() => clk.waits.length > n, 3000, "the next drop's wait");
  assert.equal(clk.waits[n], 600, "the tries were reset");
});

// fix round 1: the timer fires while the last try is still on its way —
// (a) the dial is still CONNECTING: no second socket, the timer re-arms
test("a try in flight (connecting): the timer re-arms, no second socket", async () => {
  const { a, st, clk } = await backNet("abcdabcd-0000-4000-8000-000000000025", "BACKC");
  st.hang = true;
  a.dropSocket();
  await until(() => st.hung.length === 1 && clk.pending().length === 1, 3000, "the slow dial");
  const made = st.made;
  clk.fire();                         // 600 ms passed, the socket still connects
  assert.equal(st.made, made, "no second socket while the first connects");
  assert.equal(clk.pending().length, 1, "the timer re-armed");
  assert.deepEqual(clk.waits, [600, 1200]);
  st.hang = false;
  st.hung[0].readyState = 3; st.closes++;
  st.hung[0].onclose();               // the slow dial gave up
  assert.equal(st.made, made, "a close while the timer waits does not dial");
  clk.fire();                         // the next try dials a new socket
  assert.equal(st.made, made + 1);
  assert.equal(a.status().dead, false, a.status().msg);
});

// (b) the socket is open but its ident answer is held (an account): the
// timer sends no resume around the hold; one resume leaves after the answer
test("a try in flight (ident held): no resume past the hold, one after it", async () => {
  let hold = false;
  const { a, st, clk } = await backNet("abcdabcd-0000-4000-8000-000000000026", "BACKI", (st) => {
    st.swallowIdent = true;
    return { ident: () => ({ id: "x" }), waitReply: () => hold };
  });
  hold = true;
  st.swallow = true;                  // the relay never hears a resume: count them
  a.dropSocket();
  await until(() => st.last && st.last.readyState === 1 &&
                    st.sent.filter((m) => m.t === "ident").length >= 2, 3000, "redialed, ident out");
  const ws = st.last;
  const resumes = () => st.sent.filter((m) => m.t === "resume").length;
  assert.equal(resumes(), 0, "the resume waits for the ident answer");
  clk.fire();                         // 600 ms: ident still held
  assert.equal(resumes(), 0, "the timer sent no resume around the hold");
  assert.equal(clk.pending().length, 1, "the timer re-armed");
  assert.equal(st.last, ws, "no new socket");
  ws.onmessage({ data: JSON.stringify({ t: "ident", k: "ok" }) });
  assert.equal(resumes(), 1, "one resume after the ident answer");
  assert.equal(a.status().dead, false, a.status().msg);
});

// owner-review minor: {t:"seat"} clears a stale cut so the pump runs on
test("seat answer clears a stale cut", async () => {
  const { a, st } = await backNet("abcdabcd-0000-4000-8000-000000000027", "BACKU");
  st.swallow = true;
  const ws = st.last;
  ws.onmessage({ data: JSON.stringify({ t: "cut", from: a.status().tick + 50 }) });
  assert.equal(a.status().cut, true);
  ws.onmessage({ data: JSON.stringify({ t: "seat", state: "play" }) });
  assert.equal(a.status().cut, false, "the seat plays: no cut left");
  assert.equal(a.status().dead, false, a.status().msg);
});

// ---- seat states Task 3: a long wait asks the relay, a desync still dies ----
test("desync still dies", async () => {
  const { a, st, clk } = await backNet("abcdabcd-0000-4000-8000-000000000031", "DSYNC");
  a.onTick((tick, codes, cmds, stage, needHash) => (needHash ? 7 : undefined));
  const T = a.status().exec + 10 - ((a.status().exec + 10) % 5) + 4;   // a hashed tick ahead
  st.last.onmessage({ data: JSON.stringify({ t: "H", tick: T, h: 8, src: 1 }) });
  for (let i = 0; i < 40 && !a.status().dead; i++) a.pump(8);
  assert.equal(a.status().dead, true, "a different H kills the net");
  assert.equal(st.sent.filter((m) => m.t === "resume").length, 0, "no resume after a desync");
  assert.equal(clk.pending().length, 0, "no back timer");
});

test("lost asks the relay once per fall, and again on the next fall", async () => {
  const clock = { t: 1000 };
  const { a, st, clk } = await backNet("abcdabcd-0000-4000-8000-000000000032", "LOSTW", () => ({ now: () => clock.t }), true);
  const b = makeNet("abcdabcd-0000-4000-8000-000000000033");   // seated, never pumped
  await b.net.open("LOSTW@2", {});
  await a.opened;
  const resumes = () => st.sent.filter((m) => m.t === "resume").length;
  await until(() => { a.pump(8); return a.status().stalled; }, 3000, "a waits for b");
  clock.t += 10001;
  a.pump(8);
  assert.equal(resumes(), 1, "lost: the relay was asked");
  a.pump(8); a.pump(8);
  assert.equal(resumes(), 1, "one comeBack per fall");
  assert.equal(a.status().dead, false, a.status().msg);
  await until(() => clk.pending().length === 0, 3000, "the relay's seat answer");
  a.pump(8);                          // the wait starts again: not lost
  assert.equal(resumes(), 1);
  clock.t += 10001;
  a.pump(8);
  assert.equal(resumes(), 2, "the next fall asks again");
  assert.equal(a.status().dead, false, a.status().msg);
});

// seat states Task 5: the RESUMING line clears once play has flowed 2 s
test("resuming line clears once play flows", async () => {
  const clock = { t: 1000 };
  const { a } = await backNet("abcdabcd-0000-4000-8000-000000000041", "LINEK", () => ({ now: () => clock.t }), true);
  const b = makeNet("abcdabcd-0000-4000-8000-000000000042");
  await b.net.open("LINEK@2", {});
  await a.opened;
  await until(() => { a.pump(8); return a.status().stalled; }, 3000, "a waits for b");
  const stop = pumpAll([b]);
  await until(() => { a.pump(1); return /RESUMING/.test(a.status().msg); }, 3000, "play flows");
  stop();
  clock.t += 2100;
  await until(() => { a.pump(1); return a.status().msg === ""; }, 3000, "the line clears");
  assert.equal(a.status().msg, "", "cleared after 2 s of play");
});

// ---- final review I1: a try that hears nothing is dropped for a new socket ----
// a half-open socket (open, silent): the resume goes out again on it until
// backMax passes with no word since the ask, then a fresh socket comes back
// (the client closes the silent one; the relay gives the seat to the new)
test("a silent socket is replaced after backMax of silence; a message on it keeps it", async () => {
  const clock = { t: 1000 };
  let resumed = 0;
  const { a, st, clk } = await backNet("abcdabcd-0000-4000-8000-000000000051", "HALFO", () => ({ now: () => clock.t }));
  a.onResume(() => { resumed++; });
  const ws = st.last, made = st.made;
  const resumes = () => st.sent.filter((m) => m.t === "resume").length;
  st.deaf = ws;
  a.setHidden(true);
  clock.t += 11000;
  a.setHidden(false);                 // hidden past deadMs: ask on the open socket
  assert.equal(resumes(), 1);
  for (const ms of [600, 1200, 2400]) { clock.t += ms; clk.fire(); }
  assert.equal(st.made, made, "4.2 s of silence: still the same socket");
  assert.equal(resumes(), 4, "the resume went out again on it");
  ws.onmessage({ data: JSON.stringify({ t: "names", names: [] }) });   // the socket spoke
  clock.t += 4800; clk.fire();
  assert.equal(st.made, made, "4.8 s since its last message: kept");
  clock.t += 5000; clk.fire();
  assert.equal(st.made, made + 1, "past backMax of silence: a fresh socket");
  assert.ok(ws.readyState >= 2, "the silent socket is closed");
  await until(() => resumed > 0, 5000, "the seat comes back on the fresh socket");
  assert.equal(a.status().dead, false, a.status().msg);
});

test("a dial stuck connecting past backMax is closed and dialed again", async () => {
  const clock = { t: 1000 };
  const { a, st, clk } = await backNet("abcdabcd-0000-4000-8000-000000000052", "STUCK", () => ({ now: () => clock.t }));
  st.hang = true;
  a.dropSocket();
  await until(() => st.hung.length === 1 && clk.pending().length === 1, 3000, "the slow dial");
  const made = st.made;
  clock.t += 600; clk.fire();
  assert.equal(st.made, made, "still connecting, under backMax: kept");
  clock.t += 4500; clk.fire();
  assert.equal(st.made, made + 1, "past backMax: a new dial");
  assert.equal(st.closedHung, 1, "the stuck dial was closed");
  assert.equal(a.status().dead, false, a.status().msg);
});

test("an ident answer that never comes: the socket is replaced after backMax", async () => {
  const clock = { t: 1000 };
  let hold = false;
  const { a, st, clk } = await backNet("abcdabcd-0000-4000-8000-000000000053", "IDENT", (st) => {
    st.swallowIdent = true;
    return { now: () => clock.t, ident: () => ({ id: "x" }), waitReply: () => hold };
  });
  hold = true;
  st.swallow = true;
  a.dropSocket();
  await until(() => st.last && st.last.readyState === 1 &&
                    st.sent.filter((m) => m.t === "ident").length >= 2, 3000, "redialed, ident out");
  const ws = st.last;
  clock.t += 600; clk.fire();
  assert.equal(st.last, ws, "under backMax: the same socket waits");
  clock.t += 5000; clk.fire();
  assert.notEqual(st.last, ws, "past backMax: a fresh socket");
  await until(() => ws.readyState === 3, 3000, "the held socket closed");
  assert.equal(a.status().dead, false, a.status().msg);
});

// ---- final review I2: a seat answer clears "Coming back…" after play flows ----
test("seat answer: the coming-back line clears once play flows", async () => {
  const clock = { t: 1000 };
  const { a, clk } = await backNet("abcdabcd-0000-4000-8000-000000000054", "LINES", () => ({ now: () => clock.t }));
  for (let i = 0; i < 10; i++) { a.pump(4); await sleep(20); clock.t += 50; }
  a.setHidden(true);
  await sleep(50);
  clock.t += 11000;
  a.setHidden(false);
  assert.match(a.status().msg, /Coming back/);
  await until(() => clk.pending().length === 0, 3000, "the relay's seat answer");
  assert.equal(a.status().stalled, false, "no stall: the RESUMING step never runs");
  for (let i = 0; i < 100 && a.status().msg !== ""; i++) { a.pump(4); await sleep(20); clock.t += 50; }
  assert.equal(a.status().msg, "", "the line went after 2 s of play");
  assert.equal(a.status().dead, false);
});
