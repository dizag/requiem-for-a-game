// lockstep.test.mjs — SOLID split Task 10: Lockstep (the start of the
// round, a seat's return and leave, the relay's own command) and
// FrameRelay (X and the input frames). Real RoomTimeline and
// SeatQueries; fake clock, sockets and collaborators.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Lockstep, isRelayOnly } = require("../server/rooms/lockstep.cjs");
const { FrameRelay } = require("../server/rooms/frame-relay.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");

const sock = (cid, extra = {}) => {
  const s = { cid, readyState: 1, sent: [], ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  s.close = () => { s.readyState = 3; s.closed = true; };
  return s;
};
const make = () => {
  let n = 0;
  const timers = new Map();
  const clock = {
    now: () => 100000,
    setTimeout: (fn, ms) => { timers.set(++n, { fn, ms }); return n; },
    clearTimeout: (id) => timers.delete(id),
    setInterval: (fn, ms) => { timers.set(++n, { fn, ms }); return n; },
    clearInterval: (id) => timers.delete(id),
  };
  const timeline = new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
  const queries = new SeatQueries();
  const rooms = new Map();
  const calls = [];
  const seats = {
    notePos: () => {}, seatsChanged: () => calls.push(["seatsChanged"]),
    releaseSeat: (r, s, kind) => calls.push(["releaseSeat", s, kind]),
    expireAway: (r, s) => calls.push(["expireAway", s]),
  };
  const snapJudge = { endSwap: () => {}, noteH: () => {} };
  const lockstep = new Lockstep({
    registry: { get: (c) => rooms.get(c) }, timeline, clock, queries,
    portal: { foreign: () => false }, records: { ownedRec: () => null },
    cooldowns: { coolLeft: () => 0, coolSeat: (r, cid, at, died, s) => calls.push(["coolSeat", cid, s]) },
    transits: { endTransit: (r, s) => calls.push(["endTransit", s]) },
    seats, snapJudge,
    giveSeat: (r, ws, seat, pd, back) => { calls.push(["giveSeat", seat, back]); return true; },
    refuse: (ws, key) => calls.push(["refuse", key]),
    refuseC: (ws, key) => calls.push(["refuseC", key]),
    deadOf: () => null, relayOnlyKinds: new Set(["portalIn"]), lobbyMs: 0,
  });
  const outcomes = { noteFrom: (r, ws, t) => { ws.oFrom = t; }, noteTop: () => {} };
  const frames = new FrameRelay({
    timeline, clock, queries, lockstep, outcomes, seats, snapJudge,
    ownerCommands: { xcLanded: () => {} },
    sendX: (r, tick, seat, c) => calls.push(["sendX", tick, seat, c.k]),
    cmdMax: 1024, xHorizon: 40, xPerTick: 4, topJump: 40, peerPauseMs: 4000,
  });
  return { lockstep, frames, timeline, rooms, calls, timers };
};
const room = (env, players, extra = {}) => {
  const r = { code: "LS1", N: players.length, players, seq: 0, log: [], maxT: 0, seed: 5,
              arch: new Map(), vac: new Map(), cmds: new Map(), top: new Map(), ...extra };
  players.forEach((p, i) => { if (p) { p.room = r; p.idx = i; p.__idx = i; } });
  env.rooms.set(r.code, r);
  return r;
};
const BUF = { length: 40 };

test("start begins the round for all seats", () => {
  const env = make();
  const a = sock("A"), b = sock("B");
  const r = room(env, [a, b, null], { hot: true, born: 100000 });
  let steward = 0;
  r.afterStart = () => steward++;
  env.lockstep.onStart(a, { t: "start" });
  assert.equal(r.started, true);
  assert.equal(steward, 1);
  for (const [s, i] of [[a, 0], [b, 1]]) {
    assert.equal(s.sent[0].t, "welcome");
    assert.equal(s.sent[0].role, i);
    assert.equal(s.sent[0].N, 3, "a hot room keeps its seat count");
    assert.deepEqual(s.sent[1], { t: "V", seat: 2, from: 0, codes: [] });
    assert.equal(s.topAt, 100000);
  }
  assert.deepEqual([...r.free], [2]);
  // a second start changes nothing
  env.lockstep.onStart(a, { t: "start" });
  assert.equal(a.sent.length, 2);
});

test("a relay-only command is not forwarded", () => {
  const env = make();
  assert.equal(isRelayOnly(new Set(["portalIn"]), { k: "portalIn" }), true);
  assert.equal(env.lockstep.relayOnly({ k: "bomb" }), false);
  const a = sock("A"), b = sock("B");
  const r = room(env, [a, b], { started: true });
  env.frames.onX(a, { t: "X", tick: 3, c: { k: "portalIn", x: 1, y: 1 } }, BUF);
  assert.equal(b.sent.length, 0);
  assert.equal(r.cmds.size, 0);
  env.frames.onX(a, { t: "X", tick: 3, c: { k: "bomb" } }, BUF);
  assert.deepEqual(b.sent, [{ t: "X", tick: 3, seat: 0, c: { k: "bomb" } }]);
  assert.deepEqual(r.cmds.get(3), [[0, { k: "bomb" }]]);
});

test("resume returns the seat at its BACK tick", () => {
  const env = make();
  const a = sock("A"), t = sock("T");
  const r = room(env, [a, null], { started: true, rules: "ab", free: new Set([1]), maxT: 40 });
  // a free seat: the return is a BACK (giveSeat with back)
  env.lockstep.onResume(t, { t: "resume", room: "ls1", seat: 1, rules: "ab" });
  assert.deepEqual(env.calls.at(-1), ["giveSeat", 1, true]);
  // the taker (as giveSeat seats it) is back at its first input, on a
  // common tick, with its portalIn on that tick
  r.players[1] = t; t.room = r; t.idx = 1; t.__idx = 1;
  const pin = { k: "portalIn", x: 2, y: 3, how: "transit" };
  t.portal = pin;
  r.takers = new Map([[1, { ws: t, at: 50 }]]);
  env.frames.onI(t, { t: "I", tick: 60, codes: [0, 0, 0] });
  const back = a.sent.find((m) => m.t === "BACK");
  assert.equal(back.seat, 1);
  assert.equal(back.from, 85, "max(taker's at, the revival tick: maxT 60 + 25)");
  assert.deepEqual(t.sent.find((m) => m.t === "BACK"), back, "the taker hears its BACK too");
  assert.equal(r.takers.size, 0);
  assert.equal(r.free.has(1), false);
  assert.equal(t.oFrom, 85);
  assert.equal(t.portal, undefined, "the portalIn goes in once");
  assert.deepEqual(env.calls.at(-1), ["sendX", 85, 1, "portalIn"]);
  assert.deepEqual(r.cmds.get(85), [[1, pin]]);
  // a taken seat or an unknown room is refused
  env.lockstep.onResume(sock("Z"), { t: "resume", room: "ls1", seat: 0, rules: "ab" });
  assert.deepEqual(env.calls.at(-1), ["refuseC", "refused.seatTaken"]);
  env.lockstep.onResume(sock("Z"), { t: "resume", room: "nope", seat: 0 });
  assert.deepEqual(env.calls.at(-1), ["refuseC", "refused.noRound"]);
});

test("leave frees the seat and ends its transit", () => {
  const env = make();
  const a = sock("A"), b = sock("B");
  const r = room(env, [a, b], { started: true });
  env.lockstep.onLeave(b, { t: "leave" });
  assert.equal(b.left, true);
  assert.equal(b.closed, true);
  assert.deepEqual(env.calls, [["endTransit", 1], ["releaseSeat", 1, "out"],
                               ["coolSeat", "B", 1], ["seatsChanged"]]);
  // a taker that leaves before its BACK: the seat is a hole again
  const t = sock("T");
  r.players[1] = t; t.room = r; t.idx = 1; t.__idx = 1;
  r.free = new Set(); r.takers = new Map([[1, { ws: t, at: 9 }]]);
  env.lockstep.onLeave(t, { t: "leave" });
  assert.equal(r.players[1], null);
  assert.equal(r.free.has(1), true);
  assert.equal(r.takers.size, 0);
});

// ---- seat states Task 3: the client lock (src/adapters/net-relay) never
// dies from waiting; a long wait is "lost" and the pump asks the relay ----
const { createLock } = await import("../src/adapters/net-relay/lockstep.js");

test("long wait is lost, not dead", () => {
  let t = 1000;
  const ls = createLock({ me: 0, N: 2, send: () => {}, now: () => t });
  assert.match(ls.status(0), /^wait/);
  t += ls.deadMs + 1;
  assert.match(ls.status(0), /^lost:1/);
  assert.ok(!ls.dead, "a long wait does not kill the lock");
  // not sticky: the input comes, the step goes on
  ls.boxes.set("0,1", 0);
  assert.equal(ls.status(0), "ok");
});

test("a held pause past HOLD_MS is lost, not dead", async () => {
  const { HOLD_MS } = await import("../src/adapters/net-relay/lockstep.js");
  let t = 1000;
  const ls = createLock({ me: 0, N: 2, send: () => {}, now: () => t });
  ls.status(0);
  ls.peerPause[1] = t + HOLD_MS * 2;           // the peer keeps saying p on:1
  t += HOLD_MS + 1;
  assert.match(ls.status(0), /^lost:1/);
  assert.ok(!ls.dead);
});
