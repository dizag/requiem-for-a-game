// relay-b0.test.mjs — B0 Task 11: the relay's three additive messages.
//  1. `rules` on create/join: the sessionHash of the STD plugin set as hex.
//     A create whose rules is not the relay's RULES_HEX, or a join whose rules
//     differs from the room's (one side missing counts), gets
//     {t:"C", refused:true, key:"refused.rules"}. Rooms without rules are the
//     old page. Every relay refusal names a lang key (Lang T3), never text.
//     Task 7 (net §6.9): a create/join with rules also says proto:1; a missing
//     proto into a rules room is refused.proto.
//  2. {t:"X", tick, c} from a seated player (ruling R1: X, not C — C is the
//     refusal/bundle message): forwarded as {t:"X", tick, seat, c}, archived
//     in r.cmds and replayed by buildBundle via w.applyCmd before stepTick.
//     Task 8 (net §6.2, named contract change): from ANY seat of a rules
//     room — ownsRoom is gone; the commander's {t:"XC"} is carried by the
//     lowest live seat ({t:"XR"} -> {t:"X", tick, ref}); the owner's seat is
//     reserved (§6.3а); {t:"conquered"} is gone, the win is {t:"O"} (§6.5).
//  3. Task 9 (net §6.6, spec §7: ownedSnap is gone): {t:"snap", tick, h,
//     data} from the room's steward (the world after net tick `tick`). In the
//     owner's own conquest room an accepted owned snap is kept in memory,
//     returned by {t:"home"}, and a later conquest create by that CID starts
//     its world from it (restore + rebase).
// The relay is a separate process (node net-server.js, PAC_PORT=8831); only
// that child is killed at the end.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = require("ws");
const Catchup = require(path.join(ROOT, "net-catchup.js"));
const Core = await import("./fixtures/core.mjs");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");

const PORT = 8831;
const URL = "ws://127.0.0.1:" + PORT + "/room";
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let relay = null;
const socks = [];
before(async () => {
  relay = spawn(process.execPath, ["net-server.js"], {
    cwd: ROOT, env: { ...process.env, PAC_DEBUG_OPEN: "1", PAC_PORT: String(PORT) },
    stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error("relay did not start")), 8000);
    relay.stdout.on("data", (b) => {
      if (String(b).includes("HOST SERVER")) { clearTimeout(to); res(); }
    });
    relay.on("exit", (c) => { clearTimeout(to); rej(new Error("relay exited " + c)); });
  });
});
after(() => {
  for (const c of socks) { try { c.ws.terminate(); } catch (e) {} }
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
const refusedC = (c) => waitFor(c, (m) => m.t === "C" && m.refused !== undefined);
const debugRoom = async (code) => {
  const d = await (await fetch("http://127.0.0.1:" + PORT + "/debug?room=" + code + "&n=0")).json();
  return d.стаи[0];
};
const closeC = (c) => new Promise((res) => { c.ws.once("close", res); c.ws.close(); });

// deterministic test codes (own LCG, never w.rnd)
function codesOf(seed, n) {
  let s = seed >>> 0; const out = [];
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    out.push((s >>> 16) % 7 === 0 ? 1 + ((s >>> 8) % 3) : 0);
  }
  return out;
}
const cellOf = (m) => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
function patrolCmd(w) {
  const [gx, gy] = cellOf(w.ghosts[0]);
  return { k: "tpl", ghost: 0, kind: "ghost.patrol",
           region: [Math.max(0, gx - 3), Math.max(0, gy - 3),
                    Math.min(w.COLS - 1, gx + 3), Math.min(w.ROWS - 1, gy + 3)],
           onDetect: "aggressive", range: 4 };
}
// the owner's own maze after a while, as Task 16's page will snap it
function ownedSnapData(seed) {
  const w = Core.createWorld({ seed, nHeroes: 1, mode: "conquest", owned: true });
  const cs = codesOf(seed ^ 77, 40);
  for (let t = 0; t < 40; t++) {
    if (t === 5) assert.equal(w.applyCmd(0, patrolCmd(w)), true);
    w.stepTick([cs[t]]);
  }
  return { data: JSON.parse(w.serialize()), tick: w.tick, hash: w.wireHash() >>> 0 };
}
// Fix round 1 (I2): a conquest maze before its win, the world after net
// tick 0 — a snap that restores to its own hash (mode "conquest", not
// "owned")
function unownedSnapData(seed) {
  const w = Core.createWorld({ seed, nHeroes: 1, mode: "conquest" });
  w.stepTick([0]);
  assert.notEqual(w.mode, "owned");
  return { data: JSON.parse(w.serialize()), tick: w.tick, hash: w.wireHash() >>> 0 };
}
// the client side: build from base, restore + rebase, then codes and commands
// siege Task 12: n seats (an owned room has SIEGE_SEATS; the others are
// holes, code 0); extra = more world options (the room's ghosts)
function clientReplay(seed, base, codes, cmds, upTo, n = 1, extra = {}) {
  const w = Core.createWorld({ ...extra, seed, nHeroes: n, mode: "conquest" });
  w.restore(base); w.rebase();
  const hashes = [];
  for (let t = 0; t < upTo; t++) {
    for (const [ct, , c] of cmds) if (ct === t) assert.equal(w.applyCmd(0, c), true);
    w.stepTick([codes[t], ...new Array(n - 1).fill(0)]);
    hashes.push(w.wireHash());           // the bundle's hs carry wireHash (net §6.3)
  }
  return { w, hashes };
}
// the joiner side: fresh world + bundle snap, then the bundle's tail + cmds
function bundleReplay(seed, msg) {
  const w = Core.createWorld({ seed, nHeroes: msg.N, mode: msg.mode });
  w.restore(msg.snap);
  const hs = new Map();
  for (let t = msg.T0; t < msg.C; t++) {
    for (const [ct, s, c] of (msg.cmds || [])) if (ct === t) w.applyCmd(s, c);
    w.stepTick(msg.tail.map((row) => row[t - msg.T0]));
    hs.set(t, w.tickHash());
  }
  return { w, hs };
}

// Task 7 (net §6.8, named contract change): the relay no longer turns a
// conquest create into mode:"conquest" for the world — the world's options
// travel as the opaque worldOpts envelope, so a conquest create carries them.
const CQ = { mode: "conquest" };

test("rules mismatch both ways", async () => {
  assert.ok(RULES_HEX.length <= 16);
  // a create with a foreign rules hash
  const a = await client("cid-rm-a");
  a.send({ t: "create", room: "RMBAD", N: 2, proto: 1, rules: "deadbeef" });
  assert.equal((await refusedC(a)).key, "refused.rules");
  assert.equal(await debugRoom("RMBAD"), undefined, "a refused create made a room");
  // new page joins a room made by the old page
  const o1 = await client("cid-rm-o1");
  o1.send({ t: "create", room: "RMOLD", N: 2 });
  await sleep(100);
  const n1 = await client("cid-rm-n1");
  n1.send({ t: "join", room: "RMOLD", proto: 1, rules: RULES_HEX });
  assert.equal((await refusedC(n1)).key, "refused.rules");
  // old page joins a room made by the new page
  const n2 = await client("cid-rm-n2");
  n2.send({ t: "create", room: "RMNEW", N: 2, proto: 1, rules: RULES_HEX });
  await sleep(100);
  const o2 = await client("cid-rm-o2");
  // net §6.9 (Task 7, named contract change): an old page sends no proto;
  // a room with a plugin set refuses that with refused.proto (was .rules)
  o2.send({ t: "join", room: "RMNEW" });
  assert.equal((await refusedC(o2)).key, "refused.proto");
  // the matching new page sits down and the game starts
  const n3 = await client("cid-rm-n3");
  n3.send({ t: "join", room: "RMNEW", proto: 1, rules: RULES_HEX });
  assert.ok(await waitT(n3, "welcome"), "matching join got no welcome");
  assert.ok(await waitT(n2, "welcome"));
  assert.equal((await debugRoom("RMNEW")).rules, RULES_HEX);
});

test("rules mismatch refusal is a key", async () => {
  const a = await client("cid-rk-a");
  a.send({ t: "join", room: "RKBAD", proto: 1, rules: "deadbeef" });
  const r = await refusedC(a);
  assert.equal(r.key, "refused.rules");
  assert.equal(r.refused, true);
  assert.equal("args" in r, false, "rules mismatch has no args");
});

test("a {t:refused} refusal is a key too: home without an id", async () => {
  const a = await client();
  a.send({ t: "home" });
  assert.deepEqual(await waitT(a, "refused"), { t: "refused", key: "refused.noId" });
});

test("old-page create/join without rules still works and the room has no rules", async () => {
  const a = await client("cid-old-a"), b = await client("cid-old-b");
  a.send({ t: "create", room: "OLDPAGE", N: 2 });
  await sleep(100);
  b.send({ t: "join", room: "OLDPAGE" });
  const wa = await waitT(a, "welcome"), wb = await waitT(b, "welcome");
  assert.ok(wa && wb, "no welcome");
  assert.deepEqual(Object.keys(wa).sort(), ["N", "nick", "role", "seed", "t"]);
  assert.equal(a.msgs.some((m) => m.refused), false);
  const d = await debugRoom("OLDPAGE");
  assert.equal("rules" in d, false, "old room carries rules");
  // the old input traffic is untouched
  a.send({ t: "I", tick: 0, codes: [0, 1, 0] });
  const fwd = await waitT(b, "I");
  assert.deepEqual(fwd, { id: "cid-old-a", t: "I", tick: 0, codes: [0, 1, 0] });
});

// Helpers: an owned room (create conquest -> the win as {t:"O"} -> owned;
// Task 8: {t:"conquered"} is gone) and a watcher of it (the owner CID on a
// second socket: conquest rooms are private, and a watcher holds no seat).
async function ownedRoom(cid, code) {
  const o = await client(cid);
  o.send({ t: "create", room: code, conquest: true, proto: 1, rules: RULES_HEX, worldOpts: CQ });
  assert.ok(await waitT(o, "welcome"));
  // (Task 8 fix round 2, I2: an O beyond the committed frontier is dropped,
  // so the seat commits its code for tick 0 and wins there; was tick 100)
  o.send({ t: "I", tick: 0, codes: [0] });
  o.send({ t: "O", tick: 0, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"));
  return o;
}
async function watcherOf(cid, code) {
  const w = await client(cid);
  w.send({ t: "join", room: code, proto: 1, rules: RULES_HEX, watch: true });
  const bun = await waitFor(w, (m) => m.t === "C" && (m.snap || m.refused));
  assert.ok(bun && bun.snap, "no watcher bundle: " + JSON.stringify(bun));
  return { w, bun };
}
const xsOf = (c) => c.msgs.filter((m) => m.t === "X");

// Task 8 (net §6.2, named contract change): was "cap fix: X in a classic
// room is neither forwarded nor archived" — every seat of a rules room now
// sends X; the window and size rules are unchanged.
test("X from non-owner seat accepted by relay", async () => {
  const a = await client("cid-x-a"), b = await client("cid-x-b");
  a.send({ t: "create", room: "XROOM", N: 2, proto: 1, rules: RULES_HEX });
  await sleep(100);
  b.send({ t: "join", room: "XROOM", proto: 1, rules: RULES_HEX });
  assert.ok(await waitT(a, "welcome")); assert.ok(await waitT(b, "welcome"));
  a.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });   // tops 9
  b.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(100);
  const ca = { k: "own" }, cb = { k: "tplClear", ghost: 0 };
  a.send({ t: "X", tick: 10, c: ca });
  b.send({ t: "X", tick: 10, c: cb });
  b.send({ t: "X", tick: 9, c: cb });                 // <= top: still dropped
  assert.deepEqual(await waitT(a, "X"), { t: "X", tick: 10, seat: 1, c: cb });
  assert.deepEqual(await waitT(b, "X"), { t: "X", tick: 10, seat: 0, c: ca });
  await sleep(150);
  assert.equal(xsOf(a).length, 1, "an X was echoed or a stale X forwarded");
  assert.equal(xsOf(b).length, 1, "an X was echoed");
  assert.equal((await cmdsOf("XROOM")).ticks, 1);
  a.send({ t: "I", tick: 10, codes: new Array(10).fill(0) });
  b.send({ t: "I", tick: 10, codes: new Array(10).fill(0) });
  await sleep(100);
  const { bun } = await watcherOf("cid-x-w", "XROOM");
  assert.equal(bun.C, 20);
  assert.deepEqual(bun.cmds, [[10, 0, ca], [10, 1, cb]], "seat order in the archive");
});

// Task 8 (named contract change): was "a conquest room drops X before own"
// — the creator's seat sends X before the win too (net §6.2).
test("a conquest room takes the seat's X before and after own; a watcher's X is dropped", async () => {
  const CID = "cid-x-own";
  const o = await client(CID);
  o.send({ t: "create", room: "XOWN", conquest: true, proto: 1, rules: RULES_HEX, worldOpts: CQ });
  const wel = await waitT(o, "welcome");
  assert.ok(wel); assert.equal(wel.owned, undefined, "a fresh CID's maze is not owned");
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });   // top 9
  await sleep(100);
  const { w } = await watcherOf(CID, "XOWN");
  // the room is not owned yet: Task 8 takes the seat's X all the same
  const pre = { k: "own", n: "before" };
  o.send({ t: "X", tick: 10, c: pre });
  assert.deepEqual(await waitFor(w, (m) => m.t === "X"), { t: "X", tick: 10, seat: 0, c: pre },
                   "an X before own was not forwarded");
  assert.equal((await cmdsOf("XOWN")).ticks, 1, "an X before own was not archived");
  w.msgs.length = 0;
  o.send({ t: "O", tick: 9, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"));
  const own = { k: "own", n: "after" };
  const big = { k: "tpl", pad: "x".repeat(1100) };
  o.send({ t: "X", tick: 5.5, c: own });            // tick not an integer
  o.send({ t: "X", tick: "5", c: own });            // tick not a number
  o.send({ t: "X", tick: 12, c: big });              // over 1024 bytes
  o.send({ t: "X", tick: 11, c: own });              // valid, from the owner
  w.send({ t: "X", tick: 12, c: { k: "own", n: "watcher" } });  // no seat
  const x = await waitFor(w, (m) => m.t === "X");
  assert.deepEqual(x, { t: "X", tick: 11, seat: 0, c: own });
  await sleep(200);
  assert.equal(xsOf(w).length, 1, "a bad or a watcher's X was forwarded");
  assert.deepEqual(xsOf(o), [], "R14: the X was echoed to its sender");
  assert.equal((await cmdsOf("XOWN")).ticks, 2);
  o.send({ t: "I", tick: 10, codes: new Array(10).fill(0) });
  await sleep(100);
  const { bun } = await watcherOf(CID, "XOWN");
  assert.equal(bun.C, 20);
  assert.deepEqual(bun.cmds, [[10, 0, pre], [11, 0, own]], "the archive is the seat's X only");
});

test("X tick window and per-tick cap (owned room); an X at tick >= C reaches a watcher's bundle", async () => {
  const CID = "cid-xw-o";
  const o = await ownedRoom(CID, "XWIN");
  o.send({ t: "I", tick: 0, codes: new Array(20).fill(0) });   // F = 19
  await sleep(100);
  const { w } = await watcherOf(CID, "XWIN");
  const x = (tick, n) => ({ t: "X", tick, c: { k: "own", n } });
  o.send(x(19, "stale-at-F"));       // tick <= F: dropped
  o.send(x(3, "stale"));             // dropped
  o.send(x(-1, "negative"));         // dropped
  o.send(x(60, "far"));              // F + 41 > horizon 40: dropped
  o.send(x(59, "edge"));             // F + 40: accepted
  o.send(x(20, "next"));             // F + 1: accepted (also >= C)
  for (let i = 0; i < 6; i++) o.send(x(25, "cap" + i));   // only 4 kept
  await sleep(200);
  assert.deepEqual(xsOf(w).map((m) => m.c.n), ["edge", "next", "cap0", "cap1", "cap2", "cap3"]);
  // a second watcher's bundle (C = 20) carries the X at ticks >= C
  const { bun } = await watcherOf(CID, "XWIN");
  assert.equal(bun.C, 20);
  assert.deepEqual(bun.cmds.map((e) => [e[0], e[1], e[2].n]),
    [[20, 0, "next"], [25, 0, "cap0"], [25, 0, "cap1"], [25, 0, "cap2"], [25, 0, "cap3"],
     [59, 0, "edge"]]);
});

// state shared by the owner tests below
// state shared by the owner tests below
const OWNER = "cid-owner-1";
let ownerSeed = 0, snap = null;

// fix 2: a seat handed to a new socket gets the X frontier of the live boards
// (bundle C-1, or backAt-1 on BACK), not the old holder's top or -1.
async function xOldTicksDropped(code, newer, live, olds) {
  for (const t of olds) newer.send({ t: "X", tick: t, c: { k: "own", n: "old" + t } });
  await sleep(200);
  assert.equal(live.msgs.some((m) => m.t === "X"), false, "an old X was forwarded");
  const w = await client("cid-" + code + "-w");
  w.send({ t: "join", room: code, proto: 1, rules: RULES_HEX, watch: true });
  const bun = await waitFor(w, (m) => m.t === "C" && (m.snap || m.refused));
  assert.ok(bun && bun.snap, "no bundle: " + JSON.stringify(bun));
  assert.deepEqual(bun.cmds || [], [], "an old X was archived");
}

test("new taker on a free seat mid-game (classic room): its X is dropped, no owned", async () => {
  const a = await client("cid-tk-a");
  a.send({ t: "create", room: "XTAKE", N: 2, proto: 1, rules: RULES_HEX });
  await sleep(100);
  a.send({ t: "start", now: 1 });                // seat 1 is a hole from tick 0
  assert.ok(await waitT(a, "welcome"));
  a.send({ t: "I", tick: 0, codes: new Array(30).fill(0) });
  a.send({ t: "I", tick: 30, codes: new Array(30).fill(0) });
  await sleep(100);
  const t = await client("cid-tk-t");
  t.send({ t: "resume", room: "XTAKE", seat: 1, rules: RULES_HEX });
  const bun = await waitFor(t, (m) => m.t === "C" && (m.snap || m.refused));
  assert.ok(bun && bun.snap && bun.seat === 1 && bun.backPending, "no take: " + JSON.stringify(bun));
  assert.equal(bun.C, 60);
  a.msgs.length = 0;
  await xOldTicksDropped("XTAKE", t, a, [5, 30, 59, 60, 61]);
  assert.equal(t.msgs.some((m) => m.t === "owned"), false, "owned in a classic room");
});

test("owned room: the owner drops and resumes; owned follows the bundle; X below C is dropped, at C accepted", async () => {
  const CID = "cid-bk-o";
  const o = await ownedRoom(CID, "XBACK");
  o.send({ t: "I", tick: 0, codes: new Array(20).fill(0) });   // top 19
  await sleep(100);
  const { w } = await watcherOf(CID, "XBACK");
  await closeC(o);                                 // the seat hangs (resume window)
  const o2 = await client(CID);
  o2.send({ t: "resume", room: "XBACK", seat: 0, rules: RULES_HEX });
  const bun = await waitFor(o2, (m) => m.t === "C" && (m.snap || m.refused));
  assert.ok(bun && bun.snap && bun.seat === 0, "no resume: " + JSON.stringify(bun));
  assert.equal(bun.C, 20);
  // the relay tells the seat it is the owner of an owned room, right after
  // the bundle (the client's sendCmd waits for it)
  await waitT(o2, "owned");
  const iC = o2.msgs.findIndex((m) => m.t === "C"), iO = o2.msgs.findIndex((m) => m.t === "owned");
  assert.ok(iO > iC, "owned must follow the seat bundle: " + JSON.stringify(o2.msgs.map((m) => m.t)));
  for (const t of [5, 10, 19]) o2.send({ t: "X", tick: t, c: { k: "own", n: "old" + t } });
  await sleep(200);
  assert.deepEqual(xsOf(w), [], "an old X was forwarded");
  o2.send({ t: "X", tick: bun.C, c: { k: "own", n: "ok" } });
  assert.ok(await waitFor(w, (m) => m.t === "X" && m.c.n === "ok"), "X at C dropped");
});

test("the I/F frontier ignores float ticks and huge jumps (owned room)", async () => {
  const CID = "cid-fj-o";
  const o = await ownedRoom(CID, "XJUMP");
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });   // top 9
  await sleep(100);
  const { w } = await watcherOf(CID, "XJUMP");
  o.send({ t: "F", tick: 9.5, code: 0 });                      // float: no move
  o.send({ t: "F", tick: 1000, code: 0 });                     // jump: no move
  o.send({ t: "I", tick: 500, codes: [0, 0] });                // jump: no move
  await sleep(100);
  const x = (tick, n) => o.send({ t: "X", tick, c: { k: "own", n } });
  x(49, "edge"); x(50, "far"); x(1001, "afterjump");   // top + 40 is the edge
  await sleep(200);
  assert.deepEqual(xsOf(w).map((m) => m.c.n), ["edge"]);
});

test("snap too big and not steward", async () => {
  const h = await client(OWNER);
  h.send({ t: "home" });
  ownerSeed = (await waitT(h, "home")).seed;
  const o = await client(OWNER);
  o.send({ t: "create", room: "OWNA", conquest: true, proto: 1, rules: RULES_HEX, worldOpts: CQ });
  assert.ok(await waitT(o, "welcome"));
  // before the win: the lone steward may snap (Task 9: any steward snaps;
  // was "not owner"). Fix round 1 (I2): a real snap that restores — the
  // room's world after net tick 0 — passes every check of acceptSnap and
  // reaches its owner gate: the room has no owner yet, so it is the room's
  // base but not the owner's own.snap, and home returns no snap.
  // (Task 8 fix round 2, I2: an O beyond the committed frontier is dropped,
  // so the seat commits its code for tick 0 and wins there; was tick 100)
  o.send({ t: "I", tick: 0, codes: [0] });
  const pre = unownedSnapData(ownerSeed);
  o.send({ t: "snap", tick: 0, h: pre.hash, data: pre.data });
  await sleep(150);
  assert.deepEqual(o.msgs.filter((m) => m.t === "snapRefused"), [], "the restorable pre-win snap was refused");
  assert.equal((await debugRoom("OWNA")).cmds.baseAt, 1, "the pre-win snap is not the room's base");
  const hp = await client(OWNER);
  hp.send({ t: "home" });
  assert.equal("snap" in (await waitT(hp, "home")), false, "a snap before the win became the owner's");
  await closeC(hp);
  o.msgs.length = 0;
  o.send({ t: "O", tick: 0, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"));
  // 65537 bytes of JSON: refused; 65536: passes the size cap
  // {"s":"…"} = n + 8 bytes of JSON
  assert.equal(JSON.stringify({ s: "y".repeat(65529) }).length, 65537);
  o.send({ t: "snap", tick: 0, h: 1, data: { s: "y".repeat(65529) } });
  assert.deepEqual(await waitT(o, "snapRefused"), { t: "snapRefused", why: "too big" });
  o.msgs.length = 0;
  // (Task 9: 65536 bytes is past the cap check; it does not restore, so the
  // refusal is the next check's, "mismatch" — not "too big")
  o.send({ t: "snap", tick: 0, h: 1, data: { s: "y".repeat(65528) } });
  assert.deepEqual(await waitT(o, "snapRefused"), { t: "snapRefused", why: "mismatch" },
                   "65536 bytes refused as too big");
  o.msgs.length = 0;
  // the real snapshot of the owned maze (the world after net tick 0)
  snap = ownedSnapData(ownerSeed);
  o.send({ t: "snap", tick: 0, h: snap.hash, data: snap.data });
  await sleep(150);
  assert.equal(o.msgs.some((m) => m.t === "snapRefused"), false, "the real snap refused");
  // null / non-object data is dropped silently and does not replace the snap
  const hb = await client(OWNER);
  hb.send({ t: "home" });
  const before = (await waitT(hb, "home")).snap;
  assert.deepEqual(before, snap);
  o.send({ t: "snap", tick: 2, h: 2, data: null });
  o.send({ t: "snap", tick: 3, h: 3, data: "a string" });
  o.send({ t: "snap", tick: 4, h: 4, data: 5 });
  await sleep(150);
  assert.equal(o.msgs.some((m) => m.t === "snapRefused"), false, "bad data got a reply");
  const hc = await client(OWNER);
  hc.send({ t: "home" });
  assert.deepEqual((await waitT(hc, "home")).snap, before, "bad data replaced the snap");
  await closeC(hb); await closeC(hc);
  // a stranger in a classic room, and another CID's own (unowned) maze
  const s1 = await client("cid-stranger"), s2 = await client("cid-stranger-2");
  s1.send({ t: "create", room: "STRANGE", N: 2 });
  await sleep(100);
  s2.send({ t: "join", room: "STRANGE" });
  assert.ok(await waitT(s1, "welcome"));
  s1.send({ t: "snap", tick: 1, h: 1, data: { a: 1 } });
  assert.deepEqual(await waitT(s1, "snapRefused"), { t: "snapRefused", why: "not steward" });
  const s3 = await client("cid-stranger-3");
  s3.send({ t: "create", room: "OWNB", conquest: true, proto: 1, rules: RULES_HEX, worldOpts: CQ });
  assert.ok(await waitT(s3, "welcome"));
  // (Task 9: s3 is its room's lone steward, so it may snap — was "not
  // owner". Fix round 1 (I2): a real snap that restores reaches the owner
  // gate; the maze is not owned, so home gives s3 no snap)
  const s3seed = (s3.msgs.find((m) => m.t === "welcome").seed) >>> 0;
  s3.send({ t: "I", tick: 0, codes: [0] });
  const s3snap = unownedSnapData(s3seed);
  s3.send({ t: "snap", tick: 0, h: s3snap.hash, data: s3snap.data });
  await sleep(150);
  assert.deepEqual(s3.msgs.filter((m) => m.t === "snapRefused"), [], "s3's restorable snap was refused");
  assert.equal((await debugRoom("OWNB")).cmds.baseAt, 1, "s3's snap is not its room's base");
  const h3 = await client("cid-stranger-3");
  h3.send({ t: "home" });
  assert.equal("snap" in (await waitT(h3, "home")), false, "an unowned maze's snap became s3's");
  await closeC(h3);
  // a socket with no room at all
  const s4 = await client("cid-stranger-4");
  s4.send({ t: "snap", tick: 1, h: 1, data: { a: 1 } });
  assert.deepEqual(await waitT(s4, "snapRefused"), { t: "snapRefused", why: "not steward" });
  // the real snapshot of the owned maze, sent again: still accepted
  assert.ok(JSON.stringify(snap.data).length <= 65536);
  o.send({ t: "snap", tick: 0, h: snap.hash, data: snap.data });
  await sleep(150);
  assert.equal(o.msgs.some((m) => m.t === "snapRefused"), false);
  await closeC(o); await closeC(h);
});

test("home returns the snap", async () => {
  assert.ok(snap, "needs the snap test");
  const h = await client(OWNER);
  h.send({ t: "home" });
  const m = await waitT(h, "home");
  assert.equal(m.seed, ownerSeed);
  assert.equal(m.owned, true);
  assert.deepEqual(m.snap, snap);
  // other CIDs: no snap field at all
  const h2 = await client("cid-stranger-3");
  h2.send({ t: "home" });
  assert.equal("snap" in (await waitT(h2, "home")), false);
});

test("bundle from base: the relay's rebuild equals a client that did restore+rebase", async () => {
  assert.ok(snap, "needs the snap test");
  const o = await client(OWNER);
  o.send({ t: "create", room: "OWNC", conquest: true, proto: 1, rules: RULES_HEX, worldOpts: CQ });
  const wel = await waitT(o, "welcome");
  assert.ok(wel); assert.equal(wel.owned, true); assert.equal(wel.seed, ownerSeed);
  const N = 60, codes = codesOf(4242, N);
  const probe = Core.createWorld({ seed: ownerSeed, nHeroes: 1, mode: "conquest" });
  probe.restore(snap.data); probe.rebase();
  const cmds = [[10, 0, { k: "tplClear", ghost: 0 }], [10, 0, patrolCmd(probe)]];
  // X for tick T goes before the I that covers T
  o.send({ t: "I", tick: 0, codes: codes.slice(0, 10) });
  for (const [t, , c] of cmds) o.send({ t: "X", tick: t, c });
  o.send({ t: "I", tick: 10, codes: codes.slice(10) });
  await sleep(150);
  await closeC(o);                                   // the seat hangs (resume window)
  // resume is checked like join: missing or other rules are refused
  const rx = await client(OWNER);
  rx.send({ t: "resume", room: "OWNC", seat: 0 });
  assert.equal((await refusedC(rx)).key, "refused.rules");
  const ry = await client(OWNER);
  ry.send({ t: "resume", room: "OWNC", seat: 0, rules: "deadbeef" });
  assert.equal((await refusedC(ry)).key, "refused.rules");
  const r = await client(OWNER);
  r.send({ t: "resume", room: "OWNC", seat: 0, rules: RULES_HEX });
  const bun = await waitFor(r, (m) => m.t === "C" && (m.snap || m.refused));
  assert.ok(bun && bun.snap, "no bundle: " + JSON.stringify(bun));
  assert.equal(bun.T0, 0); assert.equal(bun.C, N);
  // siege Task 12 (named contract change): the owned room has SIEGE_SEATS
  // seats; the unseated ones are holes from tick 0 with no codes
  assert.equal(bun.N, SIEGE_SEATS);
  assert.deepEqual(bun.tail, [codes, ...new Array(SIEGE_SEATS - 1).fill(null).map(() => [])],
                   "the bundle's codes are not the sent codes");
  assert.deepEqual(bun.cmds, cmds);
  const G = Core.createWorld({ seed: ownerSeed, mode: "conquest" }).cq.start.n0;
  const cl = clientReplay(ownerSeed, snap.data, codes, cmds, N, SIEGE_SEATS, { ghosts: G });
  const jn = bundleReplay(ownerSeed, bun);
  assert.equal(jn.w.tickHash(), cl.w.tickHash(), "joiner != client at C");
  assert.equal(jn.w.serialize(), cl.w.serialize());
  assert.ok(bun.hs.length >= 2, "blind reference");
  for (const [t, hsh] of bun.hs) assert.equal(hsh, cl.hashes[t], "hs at tick " + t);
  // the old-core bundle would not even carry the owned state
  assert.equal(JSON.parse(bun.snap).layers.ownership !== undefined, true);
});

test("a base the core cannot restore gives ok:false, not a throw", () => {
  const room = { seed: 5, N: 1, arch: new Map([[0, new Map([[0, 0], [1, 0]])]]),
                 free: new Set(), rules: RULES_HEX, base: { v: 99 }, cmds: new Map() };
  const b = Catchup.buildBundle(room, Core, { mode: "conquest" });
  assert.equal(b.ok, false);
  // a command that throws inside the [0, T0) replay is a refusal too
  const Bad = { ...Core, createWorld: (o) => {
    const w = Core.createWorld(o);
    w.applyCmd = () => { throw new Error("boom"); };
    return w;
  } };
  const r2 = { ...room, base: undefined, cmds: new Map([[0, [[0, { k: "own" }]]]]) };
  const b2 = Catchup.buildBundle(r2, Bad, { mode: "conquest", window: 0 });
  assert.equal(b2.ok, false);
  assert.match(b2.why, /boom/);
});

test("bundle from base with T0 > 0 (direct buildBundle, window 20)", () => {
  const seed = 31337, base = ownedSnapData(seed).data, N = 70;
  const codes = codesOf(99, N);
  const probe = Core.createWorld({ seed, nHeroes: 1, mode: "conquest" });
  probe.restore(base); probe.rebase();
  const cmds = [[12, 0, patrolCmd(probe)], [55, 0, { k: "tplClear", ghost: 0 }]];
  const room = { seed, N: 1, arch: new Map([[0, new Map(codes.map((c, t) => [t, c]))]]),
                 free: new Set(), rules: RULES_HEX, base,
                 cmds: new Map([[12, [[0, cmds[0][2]]]], [55, [[0, cmds[1][2]]]]]) };
  const b = Catchup.buildBundle(room, Core, { mode: "conquest", window: 20 });
  assert.ok(b.ok, b.why);
  assert.equal(b.T0, 50); assert.equal(b.C, N);
  assert.deepEqual(b.msg.cmds, [cmds[1]]);
  const cl = clientReplay(seed, base, codes, cmds, N);
  const jn = bundleReplay(seed, b.msg);
  assert.equal(jn.w.tickHash(), cl.w.tickHash());
  for (const [t, hsh] of b.msg.hs) assert.equal(hsh, cl.hashes[t], "hs at tick " + t);
  // seat order, then arrival order, at one tick
  const r2 = { ...room, base: undefined, N: 2, arch: new Map([[0, room.arch.get(0)], [1, room.arch.get(0)]]),
               cmds: new Map([[3, [[1, { k: "a" }], [0, { k: "b" }], [1, { k: "c" }]]]]) };
  const seen = [];
  const Spy = { ...Core, createWorld: (o) => {
    const w = Core.createWorld(o);
    const ac = w.applyCmd;
    w.applyCmd = (s, c) => { seen.push([s, c.k]); return ac(s, c); };
    return w;
  } };
  const b2 = Catchup.buildBundle(r2, Spy, { mode: "conquest", window: 0 });
  assert.ok(b2.ok, b2.why);
  assert.deepEqual(seen, [[0, "b"], [1, "a"], [1, "c"]]);
});

// ---- final fixes 2 and 3: the relay's base moves with the owner's snaps ----
// a fresh owner CID with an accepted snap A (its own maze, ownedSnapData)
async function freshOwner(cid, code) {
  const h = await client(cid);
  h.send({ t: "home" });
  const seed = (await waitT(h, "home")).seed;
  const o = await client(cid);
  o.send({ t: "create", room: code, conquest: true, proto: 1, rules: RULES_HEX, worldOpts: CQ });
  assert.ok(await waitT(o, "welcome"));
  // (Task 8 fix round 2, I2: an O beyond the committed frontier is dropped,
  // so the seat commits its code for tick 0 and wins there; was tick 100)
  o.send({ t: "I", tick: 0, codes: [0] });
  o.send({ t: "O", tick: 0, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"));
  const A = ownedSnapData(seed);
  o.send({ t: "snap", tick: 0, h: A.hash, data: A.data });   // the world after net tick 0
  await sleep(150);
  assert.equal(o.msgs.some((m) => m.t === "snapRefused"), false);
  await closeC(o); await closeC(h);
  return { seed, A };
}
const cmdsOf = async (code) => (await debugRoom(code)).cmds;

test("fix 2a: an accepted snap prunes the cmds below its tick; the bundle starts there and equals the client", async () => {
  const { seed, A } = await freshOwner("cid-owner-p", "PRA");
  const o = await client("cid-owner-p");
  o.send({ t: "create", room: "PRB", conquest: true, proto: 1, rules: RULES_HEX, worldOpts: CQ });
  const wel = await waitT(o, "welcome");
  assert.equal(wel.owned, true);
  const N = 80, SNAP_AT = 40, codes = codesOf(777, N);
  const probe = Core.createWorld({ seed, nHeroes: 1, mode: "conquest" });
  probe.restore(A.data); probe.rebase();
  const cmds = [[10, 0, patrolCmd(probe)], [50, 0, { k: "tplClear", ghost: 0 }]];
  o.send({ t: "I", tick: 0, codes: codes.slice(0, 10) });
  o.send({ t: "X", tick: 10, c: cmds[0][2] });
  o.send({ t: "I", tick: 10, codes: codes.slice(10, SNAP_AT) });
  await sleep(100);
  assert.equal((await cmdsOf("PRB")).ticks, 1, "the cmd at 10 is archived");
  // the steward's snap of the world after net tick 39 (base from tick 40)
  const cl40 = clientReplay(seed, A.data, codes, cmds, SNAP_AT);
  assert.equal(cl40.w.tick, SNAP_AT);
  o.send({ t: "snap", tick: SNAP_AT - 1, h: cl40.w.wireHash() >>> 0,
           data: JSON.parse(cl40.w.serialize()) });
  o.send({ t: "X", tick: 50, c: cmds[1][2] });
  o.send({ t: "I", tick: SNAP_AT, codes: codes.slice(SNAP_AT) });
  await sleep(150);
  const st = await cmdsOf("PRB");
  assert.equal(st.baseAt, SNAP_AT);
  assert.equal(st.ticks, 1, "the cmd at 10 (below the base) is pruned, the one at 50 kept");
  await closeC(o);
  const r = await client("cid-owner-p");
  r.send({ t: "resume", room: "PRB", seat: 0, rules: RULES_HEX });
  const bun = await waitFor(r, (m) => m.t === "C" && (m.snap || m.refused));
  assert.ok(bun && bun.snap, "no bundle: " + JSON.stringify(bun));
  assert.equal(bun.T0, SNAP_AT); assert.equal(bun.C, N);
  assert.deepEqual(bun.cmds, [cmds[1]]);
  const cl = clientReplay(seed, A.data, codes, cmds, N);
  const jn = bundleReplay(seed, bun);
  assert.equal(jn.w.tickHash(), cl.w.tickHash(), "late joiner != client at C");
  assert.equal(jn.w.serialize(), cl.w.serialize());
  for (const [t, hsh] of bun.hs) assert.equal(hsh, cl.hashes[t], "hs at tick " + t);
  // a snap that does not restore to its own tick + hash does not move the base
  r.send({ t: "snap", tick: 69, h: 1, data: JSON.parse(cl.w.serialize()) });
  await sleep(150);
  assert.equal((await cmdsOf("PRB")).baseAt, SNAP_AT, "a bad snap moved the base");
});

test("fix 3: after snap A, an accepted snap B is the base of the next resume bundle", async () => {
  const { seed, A } = await freshOwner("cid-owner-m", "MMA");
  const hm = await client("cid-owner-m");
  hm.send({ t: "home" });
  assert.deepEqual((await waitT(hm, "home")).snap, A, "the page gets A");
  const o = await client("cid-owner-m");
  o.send({ t: "create", room: "MMB", conquest: true, proto: 1, rules: RULES_HEX, worldOpts: CQ });
  assert.equal((await waitT(o, "welcome")).owned, true, "the room starts from A");
  // the page: A did not fit -> a clean owned maze; its snap is the world
  // after net tick 0 (Task 9: a snap is sent once its tick is committed)
  const N = 60, codes = codesOf(4343, N);
  const clean = Core.createWorld({ seed, nHeroes: 1, mode: "conquest", owned: true });
  clean.stepTick([codes[0]]);
  const B = { tick: clean.tick, hash: clean.wireHash() >>> 0, data: JSON.parse(clean.serialize()) };
  o.send({ t: "I", tick: 0, codes });
  o.send({ t: "snap", tick: 0, h: B.hash, data: B.data });
  await sleep(150);
  await closeC(o);
  const r = await client("cid-owner-m");
  r.send({ t: "resume", room: "MMB", seat: 0, rules: RULES_HEX });
  const bun = await waitFor(r, (m) => m.t === "C" && (m.snap || m.refused));
  assert.ok(bun && bun.snap, "no bundle: " + JSON.stringify(bun));
  assert.equal(bun.T0, 1); assert.equal(bun.C, N);
  const fromB = Core.createWorld({ seed, nHeroes: 1, mode: "conquest" });
  fromB.restore(B.data);
  for (let t = 1; t < N; t++) fromB.stepTick([codes[t]]);
  const fromA = clientReplay(seed, A.data, codes, [], N).w;
  assert.notEqual(fromA.tickHash(), fromB.tickHash(), "A and B must differ for this test");
  const jn = bundleReplay(seed, bun);
  assert.equal(jn.w.tickHash(), fromB.tickHash(), "the resume bundle is not built from B");
  assert.equal(jn.w.serialize(), fromB.serialize());
});

// cap fix: the room-wide byte cap (old fix 2b) is gone — a client cannot
// mirror a room total, so its sender would apply an X its peers never see.
// The owned room is bounded by pruning at each accepted snap plus the
// per-tick limits. 360 X of ~930 bytes (over the old 256 KB) all go through.
test("cap fix: no room byte cap — the owner's 360 X of ~930 B are all forwarded and archived", async () => {
  const CID = "cid-cap-o";
  const o = await ownedRoom(CID, "XCAP");
  o.send({ t: "I", tick: 0, codes: [0] });
  await sleep(100);
  const { w } = await watcherOf(CID, "XCAP");
  const pad = "p".repeat(900);
  let total = 0, sent = 0;
  for (let t = 0; t < 90; t++) {
    if (t > 0) o.send({ t: "I", tick: t, codes: [0] });
    for (let i = 0; i < 4; i++) {
      const c = { k: "own", n: t + "." + i, pad };
      total += JSON.stringify(c).length;
      o.send({ t: "X", tick: t + 1, c });
      sent++;
    }
  }
  assert.ok(total > 262144, "the test must cross the old cap");
  for (let i = 0; i < 200 && xsOf(w).length < sent; i++) await sleep(25);
  assert.equal(xsOf(w).length, sent, "X dropped by a room byte cap");
  const st = await cmdsOf("XCAP");
  assert.equal(st.ticks, 90);
  assert.equal("bytes" in st, false, "the byte accounting is gone");
});

// Lang T3: the private-maze and code-taken refusals as keys (the scenarios
// of _v9-work/test-conquest-net.js N31/N42/N47/N49/N102 on the new shape)
const PacCore = require(path.join(ROOT, "pacman-core.js"));
const mazeCode = (cid) => "MAZE-" + PacCore.fnv1a(cid).toString(16).padStart(8, "0").toUpperCase();
const refusedT = (c) => waitT(c, "refused", 1500);
const gotT = (c, t) => c.msgs.some((m) => m.t === t);
async function expectRefused(hello, key, label) {
  const c = await client();
  c.send(hello);
  const r = await refusedT(c);
  assert.deepEqual(r, { t: "refused", key }, label + ": " + JSON.stringify(c.msgs));
  await sleep(60);
  assert.equal(gotT(c, "welcome"), false, label + ": a welcome after the refusal");
  assert.equal(gotT(c, "C"), false, label + ": a C after the refusal");
  await closeC(c);
}

test("a foreign CID is refused from a live conquest room with refused.private, before and after the win (O)", async () => {
  const A = "cid-pm-alpha", B = "cid-pm-bravo";
  const a = await client();
  // Task 8 fix round 1 (I2): O counts only in a room with rules, so the
  // room is a new-core one (it was an old-page room without rules)
  a.send({ t: "create", room: "PMQA", nick: "ALICE", N: 4, id: A, conquest: true, coolTicks: 40,
           proto: 1, rules: RULES_HEX, worldOpts: CQ });
  a.send({ t: "start" });
  assert.ok(await waitT(a, "welcome"), "the creator plays");
  const tries = [
    ["join", { t: "join", room: "PMQA", nick: "BOB", id: B }],
    ["watch", { t: "join", room: "PMQA", nick: "BOB", id: B, watch: true }],
    ["resume", { t: "resume", room: "PMQA", seat: 0, id: B }],
    ["create", { t: "create", room: "PMQA", nick: "BOB", id: B }],
    ["create conquest", { t: "create", room: "PMQA", nick: "BOB", id: B, conquest: true }],
  ];
  for (const [k, hello] of tries) await expectRefused(hello, "refused.private", "foreign " + k);
  assert.equal(a.ws.readyState, 1);
  assert.equal(gotT(a, "roomGone"), false, "the creator's room was closed");
  a.send({ t: "I", tick: 0, codes: new Array(24).fill(0), src: 0 });
  await sleep(80);
  // (fix round 2, I2: within the committed frontier 23; was tick 123)
  a.send({ t: "O", tick: 20, r: { k: "conquered" }, h: 456789 });
  assert.ok(await waitT(a, "owned"), "the win (O) was not acknowledged");
  for (const [k, hello] of tries) await expectRefused(hello, "refused.private", "after conquered: foreign " + k);
  assert.equal(gotT(a, "roomGone"), false);
});

test("conquest create over a live classic code is refused.codeTaken; the classic room is untouched", async () => {
  const cl = await client();
  cl.send({ t: "create", room: "CTCLS", nick: "CARL", id: "cid-ct-carl" });
  await sleep(100);                      // a classic room of 2 waits for its second player
  const before = await debugRoom("CTCLS");
  assert.ok(before, "the classic room was not made");
  await expectRefused({ t: "create", room: "CTCLS", nick: "DORA", id: "cid-ct-dora", conquest: true },
                      "refused.codeTaken", "conquest create over a classic code");
  await sleep(100);
  const after = await debugRoom("CTCLS");
  assert.equal(after.N, before.N);
  assert.equal(after.seed, before.seed);
  assert.equal(after.mode, undefined);
  assert.equal(after.играчи.length, before.играчи.length, "a silent foreign seat was added");
});

test("the creator's repeat conquest create over its own live code is refused.codeTaken; the room lives", async () => {
  const A = "cid-ct-alpha";
  const a = await client();
  a.send({ t: "create", room: "CTOWN", id: A, conquest: true });
  a.send({ t: "start" });
  assert.ok(await waitT(a, "welcome"));
  await expectRefused({ t: "create", room: "CTOWN", id: A, conquest: true },
                      "refused.codeTaken", "repeat conquest create");
  await sleep(100);
  assert.equal(gotT(a, "roomGone"), false, "the live room was closed");
  assert.equal(a.ws.readyState, 1);
});

test("a freed MAZE- code is refused.private to a foreign CID; its owner opens it again", async () => {
  const V = "cid-pm-victim", VC = mazeCode(V);
  const v1 = await client();
  v1.send({ t: "create", room: VC, id: V, conquest: true });
  v1.send({ t: "start" });
  assert.ok(await waitT(v1, "welcome"));
  v1.send({ t: "leave" });
  await sleep(200);
  const S = "cid-pm-squat";
  for (const [k, hello] of [
    ["create conquest", { t: "create", room: VC, id: S, conquest: true }],
    ["create", { t: "create", room: VC, nick: "SQ", id: S }],
    ["join", { t: "join", room: VC, nick: "SQ", id: S }]])
    await expectRefused(hello, "refused.private", "foreign " + k + " on a freed MAZE- code");
  const v2 = await client();
  v2.send({ t: "create", room: VC, id: V, conquest: true });
  v2.send({ t: "start" });
  assert.ok(await waitT(v2, "welcome"), "the owner could not reopen its code");
  assert.equal(gotT(v2, "refused"), false);
});

// ---- Task 8: commands from any seat, the commander's carrier, the owner's
// reserved seat (net §6.2, §6.3а, §6.4) ----
// a hot rules room of n seats whose seat 0 became the owner through an
// accepted {t:"O", r:{k:"owner", seat:0}} from every seat (§6.5)
const OWN_OPTS = { mode: "conquest", owned: true };
async function ownedHot(code, ids) {
  const cs = [];
  for (const id of ids) cs.push(await client(id));
  cs[0].send({ t: "create", room: code, N: ids.length, proto: 1, rules: RULES_HEX, worldOpts: OWN_OPTS });
  await sleep(100);
  for (const c of cs.slice(1)) c.send({ t: "join", room: code, proto: 1, rules: RULES_HEX });
  for (const c of cs) assert.ok(await waitT(c, "welcome"), "no welcome");
  cs.forEach((c, i) => assert.equal(c.msgs.find((m) => m.t === "welcome").role, i));
  for (const c of cs) c.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });   // tops 9
  for (const c of cs) c.send({ t: "O", tick: 3, r: { k: "owner", seat: 0 }, h: 99 });
  assert.ok(await waitT(cs[0], "owned"), "the owner outcome was not accepted");
  assert.equal((await debugRoom(code)).ownerSeat, 0);
  return cs;
}
// the owner leaves its seat and comes back as a watcher (the commander)
async function commander(code, cid, seated) {
  seated.send({ t: "leave" });
  await sleep(150);
  const { w, bun } = await watcherOf(cid, code);
  assert.equal(bun.seat, undefined, "the commander holds no seat");
  return w;
}
const xcOf = (c) => waitFor(c, (m) => m.t === "XC");
const TPL0 = { k: "tplClear", ghost: 0 };

test("XC from non-owner identity refused", async () => {
  const [a, b] = await ownedHot("XCNO", ["cid-xcno-a", "cid-xcno-b"]);
  // a seated player that is not the owner
  b.send({ t: "XC", c: TPL0 });
  const rb = await xcOf(b);
  assert.ok(rb, "no answer to a non-owner XC");
  assert.equal(rb.ok, false); assert.ok(Number.isInteger(rb.id));
  // a watcher with another identity
  const { w: s } = await watcherOf("cid-xcno-s", "XCNO");
  s.send({ t: "XC", c: TPL0 });
  assert.equal((await xcOf(s)).ok, false);
  // a socket in no room
  const z = await client("cid-xcno-z");
  z.send({ t: "XC", c: TPL0 });
  assert.equal((await xcOf(z)).ok, false);
  // a room without an owner: nobody commands
  const u = await client("cid-xcno-u"), v = await client("cid-xcno-v");
  u.send({ t: "create", room: "XCNOU", N: 2, proto: 1, rules: RULES_HEX });
  await sleep(100);
  v.send({ t: "join", room: "XCNOU", proto: 1, rules: RULES_HEX });
  assert.ok(await waitT(u, "welcome"));
  u.send({ t: "XC", c: TPL0 });
  assert.equal((await xcOf(u)).ok, false);
  // the owner's XC (seated here) goes to the carrier, the lowest live seat
  a.send({ t: "XC", c: TPL0 });
  const xr = await waitT(a, "XR");
  assert.ok(xr, "the owner's XC was not handed to a carrier");
  assert.equal(xr.seat, 0); assert.deepEqual(xr.c, TPL0);
  assert.equal(b.msgs.some((m) => m.t === "XR"), false, "two carriers");
  assert.equal(a.msgs.some((m) => m.t === "XC"), false, "the owner's XC was refused");
  // nothing refused moved anything
  await sleep(100);
  assert.equal(xsOf(a).length + xsOf(b).length + xsOf(s).length, 0);
});

test("carrier dies, next seat carries", async () => {
  const [a, b, c] = await ownedHot("XCDIE", ["cid-xcd-a", "cid-xcd-b", "cid-xcd-c"]);
  const w = await commander("XCDIE", "cid-xcd-a", a);
  w.send({ t: "XC", c: TPL0 });
  const r1 = await waitT(b, "XR");
  assert.ok(r1, "seat 1 (the lowest live seat) got no XR");
  assert.equal(r1.seat, 0, "the stored seat is the owner's");
  assert.equal(c.msgs.some((m) => m.t === "XR"), false);
  b.ws.terminate();                                 // the carrier dies
  const r2 = await waitT(c, "XR");
  assert.ok(r2, "the next seat got no XR");
  assert.deepEqual(r2, r1, "the same request moves on");
  c.send({ t: "X", tick: 10, ref: r2.id, c: { k: "own", n: "forged" } });   // c is ignored
  const x = await waitFor(w, (m) => m.t === "X");
  assert.deepEqual(x, { t: "X", tick: 10, seat: 0, c: TPL0 }, "the relay sends the stored seat and c");
  await sleep(150);
  assert.deepEqual(xsOf(c), [], "the carried X was echoed to the carrier");
  // a second X with the same ref is dropped: the request is gone
  c.send({ t: "X", tick: 11, ref: r2.id });
  await sleep(150);
  assert.equal(xsOf(w).length, 1, "a used ref was carried twice");
  assert.equal(w.msgs.some((m) => m.t === "XC"), false, "a carried XC was reported dropped");
  c.send({ t: "I", tick: 10, codes: new Array(10).fill(0) });
  await sleep(100);
  const { bun } = await watcherOf("cid-xcd-a", "XCDIE");
  // the archive keeps the carrier as a 4th element (its per-tick X count)
  assert.deepEqual(bun.cmds, [[10, 0, TPL0, 2]]);
});

// Fix round 1 (I1, controller ruling): XC_TTL is judged on the relay's
// clock only for an id never stamped, and an id a live carrier holds is not
// dropped under it — that carrier's stamp is accepted whenever it comes. The
// id is dropped at the TTL once no live carrier holds it (here: the holder
// dies past the TTL — no re-hand, the commander hears ok:false).
test("XC dropped after XC_TTL", async () => {
  const [a, b, c] = await ownedHot("XCTTL", ["cid-xct-a", "cid-xct-b", "cid-xct-c"]);
  const w = await commander("XCTTL", "cid-xct-a", a);
  // 1. held past the TTL: the late stamp is accepted
  w.send({ t: "XC", c: TPL0 });
  const r1 = await waitT(b, "XR");
  assert.ok(r1, "no XR");
  await sleep(2600);
  assert.equal(w.msgs.some((m) => m.t === "XC"), false, "a held XC was dropped at the TTL");
  b.send({ t: "X", tick: 10, ref: r1.id });
  const x1 = await waitFor(w, (m) => m.t === "X");
  assert.deepEqual(x1, { t: "X", tick: 10, seat: 0, c: TPL0 }, "the late stamp of a held XC");
  // 2. the holder dies past the TTL: dropped, not re-handed
  b.msgs.length = 0; c.msgs.length = 0;
  const t0 = Date.now();
  w.send({ t: "XC", c: { k: "tplClear", ghost: 1 } });
  const r2 = await waitT(b, "XR");
  assert.ok(r2, "no XR");
  await sleep(2300);
  assert.equal(w.msgs.some((m) => m.t === "XC"), false, "a held XC was dropped at the TTL");
  b.ws.close();
  const drop = await waitFor(w, (m) => m.t === "XC", 2000);
  assert.deepEqual(drop, { t: "XC", id: r2.id, ok: false });
  assert.ok(Date.now() - t0 >= 2300);
  await sleep(200);
  assert.equal(c.msgs.some((m) => m.t === "XR"), false, "a dropped XC was re-handed");
  // the next carrier's X for the dropped request goes nowhere
  c.send({ t: "X", tick: 11, ref: r2.id });
  await sleep(200);
  assert.equal(xsOf(w).length, 1, "a dropped XC was carried");
  assert.equal((await cmdsOf("XCTTL")).ticks, 1);
});

test("owner seat is never handed out", async () => {
  const [a, b, c] = await ownedHot("RSV", ["cid-rsv-a", "cid-rsv-b", "cid-rsv-c"]);
  c.send({ t: "leave" }); a.send({ t: "leave" });
  await sleep(200);                                  // seats 0 and 2 are holes
  const seatOf = async (cl) => {
    const m = await waitFor(cl, (x) => x.t === "C" && (x.snap || x.refused));
    assert.ok(m && m.snap, "no bundle: " + JSON.stringify(m));
    return m.seat;
  };
  const d = await client("cid-rsv-d");
  d.send({ t: "join", room: "RSV", proto: 1, rules: RULES_HEX });
  assert.equal(await seatOf(d), 2, "a new joiner takes a free seat, not the owner's");
  const e = await client("cid-rsv-e");
  e.send({ t: "join", room: "RSV", proto: 1, rules: RULES_HEX });
  assert.equal(await seatOf(e), undefined, "only the owner's seat is free: a watcher");
  const f = await client("cid-rsv-f");
  f.send({ t: "resume", room: "RSV", seat: 0, rules: RULES_HEX });
  assert.equal((await refusedC(f)).key, "refused.seatTaken");
  const a2 = await client("cid-rsv-a");
  a2.send({ t: "join", room: "RSV", proto: 1, rules: RULES_HEX });
  assert.equal(await seatOf(a2), 0, "the owner gets its seat back");
  assert.equal((await debugRoom("RSV")).ownerSeat, 0);
  assert.equal(b.ws.readyState, 1);
});
