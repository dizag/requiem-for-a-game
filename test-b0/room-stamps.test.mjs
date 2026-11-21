// room-stamps.test.mjs — Economy Task 7: RoomStamps (the relay stamps its
// own relay-only commands into a running room), the "roomWiped" event of
// RoomSleep (wipeRoom, killRoom) and the "joined" event of every real way
// into a seat of a running room: the wake (RoomWake, an owned room's too),
// a hot seat taken in the running round (the join chain's `running` step
// and SeatHandover.giveSeat) and the start of a lobby room (Lockstep
// doStart). A refused join and a resume emit nothing. Real RoomTimeline,
// SeatQueries, RelayEvents, wire sendX; fake clock, sockets and the
// collaborators that only take a call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { RoomStamps } = require("../server/mission/room-stamps.cjs");
const { RoomSleep } = require("../server/rooms/room-sleep.cjs");
const { RoomWake } = require("../server/rooms/room-wake.cjs");
const { SeatHandover } = require("../server/rooms/seat-handover.cjs");
const { Lockstep } = require("../server/rooms/lockstep.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");
const { ArchiveRing } = require("../server/rooms/archive-ring.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { sendX } = require("../server/protocol/wire.cjs");
const Seat = require("../server/join/steps-seat.cjs");
const { buildEconomy } = require("../server/compose/economy.cjs");

const sock = (cid, extra = {}) => {
  const s = { cid, readyState: 1, sent: [], closed: 0, ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  s.close = () => { s.closed++; s.readyState = 3; };
  s.terminate = () => { s.closed++; s.readyState = 3; };
  return s;
};
const clockAt = (t0 = 500000) => ({ now: () => t0, setTimeout: () => 0, clearTimeout: () => {},
                                    setInterval: () => 0, clearInterval: () => {} });
const newTimeline = () => new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
const xs = (ws) => ws.sent.filter((m) => m.t === "X");

// a running room: seats from `players` (null = a hole, in r.free)
const running = (players, extra = {}) => {
  const r = { code: "RS1", N: players.length, players, seq: 0, log: [], maxT: 100, seed: 5,
              started: true, hot: true, cmds: new Map(), free: new Set(), arch: new Map(), watch: [],
              ...extra };
  players.forEach((p, i) => { if (p) { p.room = r; p.idx = i; p.__idx = i; } else r.free.add(i); });
  return r;
};
const makeStamps = () => {
  const timeline = newTimeline();
  const queries = new SeatQueries();
  const stamps = new RoomStamps({ timeline, clock: clockAt(), queries, sendX });
  return { stamps, timeline, queries };
};

test("stamps at the revival tick and sends to all seats", () => {
  const { stamps, timeline } = makeStamps();
  const a = sock("A"), b = sock("B"), wt = sock("W");
  const r = running([a, null, b], { watch: [wt] });
  const at = timeline.revivalTick(r, 500000, null).at;
  const c = { k: "kit", seat: 2, bombs: 1 };
  assert.equal(stamps.stamp(r, 2, c), at);
  assert.deepEqual(r.cmds.get(at), [[2, c]]);
  for (const ws of [a, b, wt]) assert.deepEqual(xs(ws), [{ t: "X", tick: at, seat: 2, c }]);
  assert.deepEqual(r.log.at(-1), { q: 1, t: "RS", k: "kit", tk: at, за: 2 });
});

test("a room-wide stamp (seat null) is stamped by the first live seat, never a null seat", () => {
  const { stamps } = makeStamps();
  const a = sock("A", { readyState: 3 }), b = sock("B"), c3 = sock("C");
  const r = running([a, null, b, c3]);
  const c = { k: "pkgPlace", x: 3, y: 4 };
  const at = stamps.stamp(r, null, c);
  assert.ok(Number.isInteger(at));
  assert.deepEqual(r.cmds.get(at), [[2, c]]);
  assert.equal(xs(b)[0].seat, 2);
  assert.equal(xs(c3)[0].seat, 2);
  assert.equal(r.log.at(-1).за, 2);
});

test("no live seat: null, nothing sent", () => {
  const { stamps } = makeStamps();
  const a = sock("A", { readyState: 3 }), wt = sock("W");
  const r = running([a, null], { watch: [wt] });
  assert.equal(stamps.stamp(r, null, { k: "pkgClear" }), null);
  assert.equal(r.cmds.size, 0);
  assert.equal(r.log.length, 0);
  assert.deepEqual(wt.sent, []);
});

test("seat given but gone: null", () => {
  const { stamps } = makeStamps();
  const a = sock("A"), b = sock("B", { readyState: 3 });
  const r = running([a, b, null]);
  assert.equal(stamps.stamp(r, 1, { k: "kit", seat: 1 }), null);   // its socket is closed
  assert.equal(stamps.stamp(r, 2, { k: "kit", seat: 2 }), null);   // a hole
  assert.equal(stamps.stamp(r, 7, { k: "kit", seat: 7 }), null);   // no such seat
  assert.equal(r.cmds.size, 0);
  assert.deepEqual(a.sent, []);
});

test("a room that is not running: null", () => {
  const { stamps } = makeStamps();
  const a = sock("A");
  assert.equal(stamps.stamp(running([a], { started: false }), 0, { k: "kit" }), null);
  assert.equal(stamps.stamp(running([a], { sleeping: true }), 0, { k: "kit" }), null);
  assert.equal(stamps.stamp(running([a], { cmds: undefined }), 0, { k: "kit" }), null);
  assert.deepEqual(a.sent, []);
});

test("a room with no r.cmds (not a rules room): null, no throw, nothing pushed or sent", () => {
  const { stamps } = makeStamps();
  const a = sock("A"), b = sock("B"), wt = sock("W");
  const r = running([a, b], { watch: [wt] });
  delete r.cmds;
  assert.equal(stamps.stamp(r, 0, { k: "kit", seat: 0 }), null);
  assert.equal(stamps.stamp(r, null, { k: "pkgPlace", x: 1, y: 1 }), null);
  assert.equal(r.cmds, undefined);
  assert.equal(r.log.length, 0);
  assert.equal(r.seq, 0);
  for (const ws of [a, b, wt]) assert.deepEqual(ws.sent, []);
});

test("buildEconomy builds RoomStamps beside MissionReports", () => {
  const sent = [];
  const out = buildEconomy({ registry: new RoomRegistry({ endedMs: 1, clock: clockAt() }),
                             queries: new SeatQueries(), outcomes: {}, events: new RelayEvents(),
                             timeline: newTimeline(), clock: clockAt(), oPoll: 50, oAhead: 40,
                             cmdMax: 1024, sendX: (...a) => sent.push(a) });
  assert.ok(out.missionReports);
  assert.ok(out.roomStamps instanceof RoomStamps);
  const r = running([sock("A")]);
  const at = out.roomStamps.stamp(r, 0, { k: "give", seat: 0 });
  assert.deepEqual(sent, [[r, at, 0, { k: "give", seat: 0 }, null]]);
});

// RoomSleep with an event bus
const makeSleep = (events) => {
  const clock = clockAt();
  const registry = new RoomRegistry({ endedMs: 60000, clock });
  const sleep = new RoomSleep({
    registry, timeline: newTimeline(), clock, archive: new ArchiveRing({ maxRooms: 10, maxBytes: 1e6 }),
    seats: { seatsChanged: () => {}, clearRoomTimers: () => {} },
    records: { ownedRec: () => null }, homes: { grid: null }, roomMaps: { rulesMapOf: () => ({}) },
    transits: { endTransits: () => {} }, createWorld: () => ({}), siegeSeats: 8, sleepMax: 2, proto: 1,
    events,
  });
  return { sleep, registry };
};
const endRoom = (registry, code, extra = {}) => {
  const r = { code, N: 1, players: [null], seq: 0, log: [], watch: [], seed: 4, ...extra };
  registry.set(code, r);
  return r;
};

test("wipeRoom emits roomWiped with the square", () => {
  const events = new RelayEvents();
  const got = [];
  events.on("roomWiped", (e) => got.push(e));
  const { sleep, registry } = makeSleep(events);
  sleep.wipeRoom(endRoom(registry, "MAZE-2-3", { sq: { x: 2, y: 3, gen: 1 } }));
  assert.deepEqual(got, [{ code: "MAZE-2-3", sq: { x: 2, y: 3, gen: 1 } }]);
  // a room off the grid: sq null
  sleep.wipeRoom(endRoom(registry, "R9"));
  assert.deepEqual(got[1], { code: "R9", sq: null });
});

test("killRoom emits roomWiped once, as wipeRoom does", () => {
  const events = new RelayEvents();
  const got = [];
  events.on("roomWiped", (e) => got.push(e));
  const { sleep, registry } = makeSleep(events);
  sleep.killRoom(endRoom(registry, "MAZE-1-1", { sq: { x: 1, y: 1, gen: 2 } }), "x");
  assert.deepEqual(got, [{ code: "MAZE-1-1", sq: { x: 1, y: 1, gen: 2 } }]);
});

test("dropRoom emits roomWiped once, as wipeRoom does", () => {
  const events = new RelayEvents();
  const got = [];
  events.on("roomWiped", (e) => got.push(e));
  const { sleep, registry } = makeSleep(events);
  const p = sock("A");
  sleep.dropRoom(endRoom(registry, "MAZE-4-5", { players: [p], sq: { x: 4, y: 5, gen: 3 } }));
  assert.equal(registry.has("MAZE-4-5"), false);
  assert.equal(p.closed, 1);
  assert.deepEqual(got, [{ code: "MAZE-4-5", sq: { x: 4, y: 5, gen: 3 } }]);
  sleep.dropRoom(endRoom(registry, "R8"));
  assert.deepEqual(got[1], { code: "R8", sq: null });
});

test("RoomSleep built with no bus still wipes", () => {
  const { sleep, registry } = makeSleep(undefined);
  sleep.wipeRoom(endRoom(registry, "R1"));
  assert.equal(registry.has("R1"), false);
});

// "joined": each real path, with the listener checking the seat is live and
// stamping inside it (a stamp there must land: T9 stamps the kit on it)
const listen = (events, stamps, queries) => {
  const got = [];
  events.on("joined", (e) => {
    got.push({ r: e.r, seat: e.seat, cid: e.cid, ws: e.ws, live: queries.seatLive(e.r, e.seat),
               tick: stamps.stamp(e.r, e.seat, { k: "kit", seat: e.seat }) });
  });
  return got;
};
const bundleMaps = {
  mapOptsOf: (r) => (r.map === "gone" ? null : {}),
  bundleOf: (r) => ({ ok: true, T0: r.baseAt || 0, C: r.baseAt || r.maxT || 0,
                      msg: { t: "C", tail: [], out: [], tl: [], hs: [], cmds: [] } }),
};
const makeWake = (events) => new RoomWake({
  snapJudge: { endSwap: () => {} }, queries: new SeatQueries(), roomMaps: bundleMaps,
  timeline: newTimeline(), lockstep: { relayCmd: () => null },
  ownerCommands: { selfStampXC: () => {}, noteSeatCid: () => {}, holds: () => false,
                   armXC: () => {}, holdXC: () => {} },
  outcomes: { noteFrom: () => {} }, seats: { seatsChanged: () => {} },
  refuseC: (ws, key) => ws.send(JSON.stringify({ t: "C", refused: true, key })), xcHoldMs: 900,
  events,
});
const asleep = (extra = {}) => ({ code: "ZZ", N: 3, seq: 0, log: [], seed: 5, rules: "ab", started: true,
                                  hot: true, players: [null, null, null], sleeping: true, watch: [],
                                  snap: { at: 40, wtick: 12, data: { w: 1 } }, ...extra });

test("the wake of a sleeping room emits joined once, the seat live", () => {
  const events = new RelayEvents();
  const { stamps, queries } = makeStamps();
  const got = listen(events, stamps, queries);
  const ws = sock("E");
  const r = asleep();
  makeWake(events).wakeRoom(r, ws, "eve");
  assert.equal(got.length, 1);
  assert.equal(got[0].r, r);
  assert.equal(got[0].seat, 0);
  assert.equal(got[0].cid, "E");
  assert.equal(got[0].ws, ws);
  assert.equal(got[0].live, true);
  assert.ok(Number.isInteger(got[0].tick));
  assert.deepEqual(r.cmds.get(got[0].tick), [[0, { k: "kit", seat: 0 }]]);
});

test("an owned room's wake emits joined once, on the owner's seat", () => {
  const events = new RelayEvents();
  const { stamps, queries } = makeStamps();
  const got = listen(events, stamps, queries);
  const own = sock("OWN");
  makeWake(events).wakeRoom(asleep({ owner: "OWN", ownerSeat: 2, ownedAt: 9 }), own, "own");
  assert.equal(got.length, 1);
  assert.equal(got[0].seat, 2);
  assert.equal(got[0].cid, "OWN");
  assert.equal(got[0].live, true);
  assert.ok(Number.isInteger(got[0].tick));
});

test("a refused wake emits nothing", () => {
  const events = new RelayEvents();
  const { stamps, queries } = makeStamps();
  const got = listen(events, stamps, queries);
  const ws = sock("E");
  makeWake(events).wakeRoom(asleep({ map: "gone" }), ws, "eve");
  assert.equal(ws.sent[0].refused, true);
  assert.deepEqual(got, []);
});

// the running round: the join chain's `running` step with the real
// SeatHandover and Lockstep
const makeRound = (events) => {
  const clock = clockAt();
  const timeline = newTimeline();
  const queries = new SeatQueries();
  const rooms = new Map();
  const lockstep = new Lockstep({
    registry: { get: (c) => rooms.get(c) }, timeline, clock, queries,
    portal: { foreign: () => false }, records: { ownedRec: () => null },
    cooldowns: { coolLeft: () => 0, coolSeat: () => {} }, transits: { endTransit: () => {} },
    seats: { seatsChanged: () => {}, releaseSeat: () => {}, expireAway: () => {} },
    snapJudge: { endSwap: () => {} },
    giveSeat: (r, ws, seat, pd, back) => handover.giveSeat(r, ws, seat, pd, back),
    refuse: (ws, key) => ws.send(JSON.stringify({ t: "refused", key })),
    refuseC: (ws, key) => ws.send(JSON.stringify({ t: "C", refused: true, key })),
    deadOf: () => null, relayOnlyKinds: new Set(["portalIn", "kit"]), lobbyMs: 0, events,
  });
  const handover = new SeatHandover({
    snapJudge: { endSwap: () => {} }, roomMaps: bundleMaps, timeline,
    ownerCommands: { noteSeatCid: () => {} }, outcomes: { noteFrom: () => {} },
    seats: { seatsChanged: () => {} }, queries, lockstep, clock,
    refuseC: (ws, key) => ws.send(JSON.stringify({ t: "C", refused: true, key })), sendX,
  });
  const entered = [];
  const deps = { queries, handover, lockstep, roomWake: { watchRunning: (r, ws) => entered.push(["watch", ws.cid]) },
                 transits: { entered: (r, ws) => entered.push(["entered", ws.cid]) } };
  return { lockstep, handover, deps, rooms, entered };
};

test("a hot seat taken in the running round emits joined once, the seat live", () => {
  const events = new RelayEvents();
  const { stamps, queries } = makeStamps();
  const got = listen(events, stamps, queries);
  const env = makeRound(events);
  const a = sock("A"), ws = sock("N");
  const r = running([a, null, null]);
  Seat.running.run({ ws, m: { t: "join" }, r, code: r.code, nick0: "nn" }, env.deps);
  assert.equal(got.length, 1);
  assert.equal(got[0].seat, 1);
  assert.equal(got[0].cid, "N");
  assert.equal(got[0].ws, ws);
  assert.equal(got[0].live, true);
  assert.ok(Number.isInteger(got[0].tick));
  assert.deepEqual(env.entered, [["entered", "N"]]);
});

test("a refused join emits nothing", () => {
  const events = new RelayEvents();
  const { stamps, queries } = makeStamps();
  const got = listen(events, stamps, queries);
  const env = makeRound(events);
  // the running room's map is gone: giveSeat refuses
  const ws = sock("N");
  Seat.running.run({ ws, m: { t: "join" }, r: running([sock("A"), null], { map: "gone" }),
                     code: "RS1", nick0: "" }, env.deps);
  assert.equal(ws.sent[0].refused, true);
  // no free seat: a watcher
  const ws2 = sock("M");
  Seat.running.run({ ws: ws2, m: { t: "join" }, r: running([sock("A")]), code: "RS1", nick0: "" },
                   env.deps);
  assert.deepEqual(env.entered, [["watch", "M"]]);
  assert.deepEqual(got, []);
});

test("a resume emits nothing", () => {
  const events = new RelayEvents();
  const { stamps, queries } = makeStamps();
  const got = listen(events, stamps, queries);
  const env = makeRound(events);
  // an away seat comes back on a new socket
  const old = sock("A", { readyState: 3 });
  const r = running([old, sock("B")], { rules: "ab" });
  r.free.delete(0);
  r.pending = new Map([[0, { cut: true, iv: 0, timer: 0, quiet: true, release: () => {} }]]);
  env.rooms.set(r.code, r);
  const ws = sock("A");
  env.lockstep.onResume(ws, { t: "resume", room: r.code, seat: 0, rules: "ab" });
  assert.equal(r.players[0], ws);
  // a BACK onto its seat that went out (a hole)
  const r2 = running([null, sock("B")], { code: "RS2", rules: "ab" });
  env.rooms.set(r2.code, r2);
  const ws2 = sock("C");
  env.lockstep.onResume(ws2, { t: "resume", room: r2.code, seat: 0, rules: "ab" });
  assert.equal(r2.players[0], ws2);
  assert.deepEqual(got, []);
});

test("the start of a lobby room emits joined once per seated player", () => {
  const events = new RelayEvents();
  const { stamps, queries } = makeStamps();
  const got = listen(events, stamps, queries);
  const env = makeRound(events);
  const a = sock("A"), b = sock("B");
  const r = { code: "LB1", N: 3, players: [a, b, null], seq: 0, log: [], maxT: 0, seed: 5, hot: true,
              started: false, cmds: new Map(), arch: new Map(), vac: new Map(), watch: [] };
  [a, b].forEach((p, i) => { p.room = r; p.idx = i; p.__idx = i; });
  env.lockstep.doStart(r);
  assert.deepEqual(got.map((e) => [e.seat, e.cid, e.live]), [[0, "A", true], [1, "B", true]]);
  for (const e of got) assert.ok(Number.isInteger(e.tick));
  // the welcome goes out before the stamps' X
  assert.deepEqual(a.sent.map((m) => m.t).slice(0, 1), ["welcome"]);
  // a second start does nothing
  env.lockstep.doStart(r);
  assert.equal(got.length, 2);
});

test("a lobby seat that does not start the room emits nothing until the start", () => {
  const events = new RelayEvents();
  const { stamps, queries } = makeStamps();
  const got = listen(events, stamps, queries);
  const env = makeRound(events);
  const r = { code: "LB2", N: 3, players: [null, null, null], seq: 0, log: [], maxT: 0, seed: 5,
              hot: true, started: false, cmds: new Map(), arch: new Map(), vac: new Map(), watch: [] };
  const deps = { ...env.deps, ownerCommands: { noteSeatCid: () => {} },
                 outcomes: { noteFrom: () => {}, oFrontier: () => 0 } };
  Seat.seat.run({ ws: sock("A"), m: { t: "join" }, r, code: r.code, nick0: "a" }, deps);
  assert.deepEqual(got, []);
  env.lockstep.doStart(r);
  assert.equal(got.length, 1);
});
