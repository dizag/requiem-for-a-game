// outcomes.test.mjs — SOLID split Task 10: Outcomes (net §6.5). The
// outcome {t:"O"} waits for the lowest frontier, a stalled seat does not
// block it, and a win in a conquest room goes to Conquest. Real
// RoomTimeline and SeatQueries; fake clock (timers kept, not fired),
// sockets, registry and collaborators.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Outcomes } = require("../server/rooms/outcomes.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");

const sock = (cid, extra = {}) => {
  const s = { cid, readyState: 1, sent: [], ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const make = () => {
  let t = 100000, n = 0;
  const timers = new Map();
  const clock = {
    now: () => t, set: (v) => { t = v; },
    setTimeout: (fn, ms) => { timers.set(++n, { fn, ms }); return n; },
    clearTimeout: (id) => timers.delete(id),
  };
  const timeline = new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
  const rooms = new Map();
  const calls = [];
  const outcomes = new Outcomes({
    registry: { get: (c) => rooms.get(c) }, timeline, clock, queries: new SeatQueries(),
    snapJudge: { noteH: () => {} },
    records: { ownedRec: () => null },
    conquests: { winGrey: (...a) => calls.push(["winGrey", ...a.slice(1)]),
                 winOwned: (...a) => calls.push(["winOwned", ...a.slice(1)]) },
    killRoom: (r, why) => calls.push(["kill", why]),
    oWait: 2000, oLag: 10, oAhead: 40, oPoll: 200, cmdMax: 1024,
  });
  return { outcomes, clock, timers, rooms, calls };
};
const room = (env, players, extra = {}) => {
  const r = { code: "OC1", N: players.length, players, seq: 0, log: [], rules: "ab",
              started: true, top: new Map(), cmds: new Map(), ...extra };
  players.forEach((p, i) => { if (p) { p.room = r; p.idx = i; p.__idx = i; } });
  env.rooms.set(r.code, r);
  return r;
};
const O = (tick, rr, h = 7) => ({ t: "O", tick, r: rr, h });
const BUF = { length: 40 };

test("the outcome waits for the lowest frontier", () => {
  const env = make();
  const a = sock("A", { topAt: 100000 }), b = sock("B", { topAt: 100000 });
  const r = room(env, [a, b], { kind: "conquest", creator: "A" });
  r.top.set(0, 30); r.top.set(1, 5);
  // past the lowest frontier + O_AHEAD: dropped, logged
  env.outcomes.onOutcome(a, O(50, { k: "conquered" }), BUF);
  assert.equal(r.log.at(-1).t, "O-FAR");
  assert.equal(r.oRep, undefined);
  // within it: held while B still progresses short of T + O_LAG
  env.outcomes.onOutcome(a, O(20, { k: "conquered" }), BUF);
  assert.equal(r.oRep.size, 1, "open");
  assert.equal(env.timers.size, 1, "re-checked every O_POLL");
  assert.equal(env.calls.length, 0);
  // B's equal report decides it
  env.outcomes.onOutcome(b, O(20, { k: "conquered" }), BUF);
  assert.equal(r.oRep.size, 0);
  assert.equal(env.timers.size, 0, "the poll is cleared");
  assert.deepEqual(env.calls, [["winGrey", null, 20, 7, "A"]]);
});

test("a stalled seat does not block the outcome", () => {
  const env = make();
  const a = sock("A", { topAt: 100000 }), b = sock("B", { topAt: 100000 - 2000 });
  const r = room(env, [a, b], { seatCid: ["A", "B"] });
  r.top.set(0, 30); r.top.set(1, 25);
  assert.equal(env.outcomes.stalled(b, env.clock.now()), true);
  env.outcomes.onOutcome(a, O(26, { k: "owner", seat: 0 }), BUF);
  assert.deepEqual(env.calls, [["winOwned", 0, 26, "A"]]);
  assert.equal(r.oDone.has("26|owner"), true);
});

test("a dissent past T + O_LAG closes the room as a desync", () => {
  const env = make();
  const a = sock("A", { topAt: 100000 }), b = sock("B", { topAt: 100000 });
  const r = room(env, [a, b], { seatCid: ["A", "B"] });
  r.top.set(0, 30); r.top.set(1, 31);
  env.outcomes.onOutcome(a, O(20, { k: "owner", seat: 0 }), BUF);
  assert.deepEqual(env.calls, [["kill", "outcome mismatch 20|owner"]]);
  assert.deepEqual(b.sent.at(-1), { t: "desync", key: "outcome.mismatch" });
});

test("a win in a conquest room hands over through Conquest", () => {
  const env = make();
  const a = sock("A", { topAt: 100000 });
  const r = room(env, [a], { kind: "conquest", creator: "C0", seatCid: ["A"] });
  r.top.set(0, 12);
  env.outcomes.onOutcome(a, O(10, { k: "conquered", seat: 0 }, 99), BUF);
  assert.deepEqual(env.calls, [["winGrey", 0, 10, 99, "A"]]);
  // a repeat of a decided outcome: the owner hears owned again
  r.owner = "A"; r.ownedAt = 10;
  env.outcomes.onOutcome(a, O(10, { k: "conquered", seat: 0 }, 99), BUF);
  assert.deepEqual(a.sent.at(-1), { t: "owned", tick: 10 });
  assert.equal(env.calls.length, 1);
});

test("noteFrom seats the socket from a tick and restarts its clocks", () => {
  const env = make();
  const a = sock("A");
  env.outcomes.noteFrom({}, a, 12);
  env.outcomes.noteFrom({}, a, 8);
  assert.equal(a.oFrom, 12);
  assert.equal(a.topAt, 100000);
  assert.equal(a.seatAt, 100000);
});
