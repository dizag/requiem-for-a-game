// snapshots.test.mjs — SOLID split Task 9: SnapJudge (the steward's snap,
// judged against the other live seats' hashes; the base it moves; the
// siege swap guard). Real RoomTimeline and SeatQueries; fake clock (its
// timers fired by hand), sockets, registry, world and collaborators.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { SnapJudge } = require("../server/rooms/snapshots.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");

const H = 0xabcdef;
const sock = (cid, extra = {}) => {
  const s = { cid, readyState: 1, sent: [], ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const testClock = () => {
  let n = 0;
  const timers = new Map();
  return {
    now: () => 5000, timers,
    setTimeout: (fn, ms) => { timers.set(++n, { fn, ms }); return n; },
    clearTimeout: (id) => timers.delete(id),
    setInterval: () => 0, clearInterval: () => {},
    fireAll: () => { for (const [id, e] of Array.from(timers)) { timers.delete(id); e.fn(); } },
  };
};
const make = () => {
  const clock = testClock();
  const timeline = new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
  const rooms = new Map();
  const queries = new SeatQueries();
  const calls = [];
  const snaps = new SnapJudge({
    registry: { get: (c) => rooms.get(c), set: (c, r) => rooms.set(c, r), clearEnded: () => {} },
    timeline, clock, queries,
    records: { ownedRec: () => null, saveRec: () => calls.push(["saveRec"]) },
    ownerCommands: { carrierOf: (r) => { for (let i = 0; i < r.N; i++) if (queries.seatLive(r, i)) return r.players[i]; return null; } },
    roomMaps: { mapOptsOf: () => ({}) },
    // the world restores anything; its hash is H unless the data says otherwise
    createWorld: () => {
      let d = null;
      return { tick: 77, mode: "play", restore: (x) => { d = x; }, wireHash: () => (d.h === undefined ? H : d.h) };
    },
    seats: { clearRoomTimers: (r) => calls.push(["clearRoomTimers", r.code]) },
    buildOwnedRoom: () => null, wakeRoom: () => {},
    snapMax: 65536, oWait: 2000, hrecMax: 256, swapMs: 5000, siegeSeats: 8,
  });
  return { snaps, clock, rooms, calls };
};
// a started rules room whose seats archived every tick up to `upTo`
const room = (players, upTo = 30) => {
  const arch = new Map();
  players.forEach((p, i) => { const a = new Map(); for (let t = 0; t <= upTo; t++) a.set(t, 0); arch.set(i, a); });
  const r = { code: "SN1", N: players.length, players, seq: 0, log: [], rules: { std: 1 },
              started: true, cmds: new Map([[3, []], [25, []]]), arch, seed: 9 };
  players.forEach((p, i) => { p.room = r; p.idx = i; p.__idx = i; });
  return r;
};
const refusals = (s) => s.sent.filter((m) => m.t === "snapRefused");

test("a snap matching the other seats is accepted", () => {
  const { snaps, rooms } = make();
  const a = sock("A"), b = sock("B");
  const r = room([a, b]);
  rooms.set(r.code, r);
  snaps.onSnap(b, { t: "snap", tick: 20, h: H, data: {} });
  assert.deepEqual(refusals(b), [{ t: "snapRefused", why: "not steward" }]);
  snaps.onSnap(a, { t: "snap", tick: 20, h: H, data: { x: 1 } });
  assert.ok(r.snapWait, "B has not told its hash yet");
  snaps.noteH(r, 1, 20, H);
  assert.equal(r.snapWait, null);
  assert.deepEqual(r.snap, { tick: 20, at: 21, wtick: 77, h: H, data: { x: 1 } });
  assert.equal(r.baseAt, 21);
  assert.deepEqual(Array.from(r.cmds.keys()), [25], "cmds below the base are pruned");
  assert.deepEqual(r.log.slice(-2).map((e) => e.t), ["BASE", "SNAP"]);
  assert.equal(refusals(a).length, 0);
});

test("a mismatching snap is refused", () => {
  const { snaps, rooms } = make();
  const a = sock("A"), b = sock("B");
  const r = room([a, b]);
  rooms.set(r.code, r);
  // data that does not restore to h
  snaps.onSnap(a, { t: "snap", tick: 20, h: H, data: { h: 1 } });
  assert.deepEqual(refusals(a), [{ t: "snapRefused", why: "mismatch" }]);
  // the other seat reports a different hash
  snaps.onSnap(a, { t: "snap", tick: 21, h: H, data: {} });
  snaps.noteH(r, 1, 21, H + 1);
  assert.deepEqual(refusals(a).at(-1), { t: "snapRefused", why: "mismatch" });
  assert.equal(r.snapWait, null);
  assert.equal(r.snap, undefined);
  assert.deepEqual(r.log.at(-1), { q: r.seq, t: "SNAP-", tick: 21, why: "mismatch" });
});

test("a silent seat stops holding a final snap back", () => {
  const { snaps, clock, rooms } = make();
  const a = sock("A"), b = sock("B"), c = sock("C");
  const r = room([a, b, c]);
  rooms.set(r.code, r);
  snaps.onSnap(a, { t: "snap", tick: 20, h: H, data: {} });
  snaps.noteH(r, 1, 20, H + 1);              // B differs, C is silent
  assert.ok(r.snapWait, "C still holds it back");
  assert.equal(refusals(a).length, 0);
  clock.fireAll();                           // O_WAIT
  assert.equal(r.snapWait, null);
  assert.deepEqual(refusals(a), [{ t: "snapRefused", why: "mismatch" }]);
  // nobody else heard: unverified
  snaps.onSnap(a, { t: "snap", tick: 22, h: H, data: {} });
  clock.fireAll();
  assert.deepEqual(refusals(a).at(-1), { t: "snapRefused", why: "unverified" });
});

test("the swap guard ends at the socket's next bundle, leave or close", () => {
  const { snaps, rooms, calls } = make();
  const a = sock("A", { nick: "aa" });
  const r = room([a]);
  rooms.set(r.code, r);
  const nr = { code: "SN1", snap: { at: 40 }, players: [] };
  snaps.buildOwnedRoom = () => nr;
  snaps.wakeRoom = (room2, ws) => { snaps.endSwap(ws); ws.room = room2; };
  snaps.siegeNow(r, {}, {}, a);
  assert.equal(rooms.get("SN1"), nr);
  assert.deepEqual(calls, [["clearRoomTimers", "SN1"]]);
  assert.equal(a.swapFrom, 40);
  assert.equal(a.swapUntil, 5000 + 5000);
  snaps.endSwap(a);                          // the next bundle, leave or close
  assert.equal("swapFrom" in a, false);
  assert.equal("swapUntil" in a, false);
});
