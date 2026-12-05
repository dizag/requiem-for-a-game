// room-sleep.test.mjs — SOLID split Task 11: RoomSleep (a room's end: sleep,
// wipe, kill, drop, the owned maze's sleeping room) and RoomWake (the wake
// of a sleeping room, the watchers' bundles). Real RoomRegistry,
// RoomTimeline, ArchiveRing and RelayEvents; fake clock, sockets, Seats,
// Transits, records, maps and core createWorld.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { RoomSleep, allGone } = require("../server/rooms/room-sleep.cjs");
const { RoomWake } = require("../server/rooms/room-wake.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");
const { ArchiveRing } = require("../server/rooms/archive-ring.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { RelayEvents } = require("../server/events.cjs");

const sock = (cid, extra = {}) => {
  const s = { cid, readyState: 1, sent: [], closed: 0, ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  s.close = () => { s.closed++; s.readyState = 3; };
  s.terminate = () => { s.closed++; s.readyState = 3; };
  return s;
};
const clockAt = (t0 = 500000) => {
  let t = t0;
  return { now: () => t, set: (v) => { t = v; },
           setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {} };
};
// a fake core world: restore/grow/rebase record what was done
const fakeWorld = (seen) => (o) => {
  const w = { tick: 77, mode: "owned", opts: o, done: [],
              restore: (d) => w.done.push(["restore", d]), grow: () => w.done.push("grow"),
              rebase: () => w.done.push("rebase"), wireHash: () => -1,
              serialize: () => JSON.stringify({ heroes: o.nHeroes, seed: o.seed }) };
  seen.push(w);
  return w;
};
const make = ({ ownedRec = () => null } = {}) => {
  const clock = clockAt();
  const calls = [];
  const worlds = [];
  const registry = new RoomRegistry({ endedMs: 60000, clock });
  const timeline = new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
  const archive = new ArchiveRing({ maxRooms: 10, maxBytes: 1e6 });
  const seats = { seatsChanged: (r, ws) => calls.push(["seatsChanged", r.code, ws ? ws.cid : null]),
                  clearRoomTimers: (r) => calls.push(["clearRoomTimers", r.code]) };
  const sleep = new RoomSleep({
    registry, timeline, clock, archive, seats,
    records: { ownedRec },
    homes: { grid: null },
    roomMaps: { rulesMapOf: () => ({}) },
    transits: { endTransits: (r) => calls.push(["endTransits", r.code]) },
    createWorld: fakeWorld(worlds), siegeSeats: 8, sleepMax: 2, proto: 1,
  });
  return { sleep, registry, timeline, archive, calls, clock, worlds };
};
const room = (env, code, players, extra = {}) => {
  const r = { code, N: players.length, players, seq: 0, log: [], watch: [], seed: 42,
              rules: "ab", hot: true, started: true, kind: "lobby", ...extra };
  players.forEach((p, i) => { if (p) { p.room = r; p.idx = i; } });
  env.registry.set(code, r);
  return r;
};
const REC = { code: "MAZE-A", seed: 9, cid: "OWN", label: "Ann", map: "", rules: "ab",
              plugins: ["std"], pluginSet: [{ id: "std" }], baseOpts: { lives: 3 }, ghosts: 4,
              ownerSeat: 2, ownedAt: 123, ownedHash: 55 };

test("the last seat gone: a room with a snap sleeps, else it is forgotten", () => {
  const env = make();
  const gone = sock("A", { readyState: 3 });
  // a snap: it sleeps on it (the room stays, SLEEP logged, steward -1)
  const a = room(env, "SNAP", [gone, null], { snap: { at: 40 } });
  assert.equal(allGone(a), true);
  assert.equal(env.sleep.allGone(a), true);
  assert.equal(env.sleep.canSleep(a), true);
  env.sleep.restRoom(a);
  assert.equal(a.sleeping, true);
  assert.equal(a.sleptAt, 500000);
  assert.equal(env.registry.get("SNAP"), a);
  assert.deepEqual(a.log.at(-1), { q: 1, t: "SLEEP", at: 40 });
  assert.deepEqual(env.calls, [["endTransits", "SNAP"], ["seatsChanged", "SNAP", null]]);
  // no snap: forgotten (gone from the registry, ended, archived)
  const b = room(env, "NOSNAP", [sock("B", { readyState: 3 })]);
  const wt = sock("W");
  b.watch = [wt];
  env.calls.length = 0;
  assert.equal(env.sleep.canSleep(b), false);
  env.sleep.restRoom(b);
  assert.equal(env.registry.has("NOSNAP"), false);
  assert.ok(env.registry.endedInfo("NOSNAP"));
  assert.equal(wt.closed, 1);
  assert.deepEqual(env.calls, [["clearRoomTimers", "NOSNAP"]]);
  const arch = env.archive.list();
  assert.equal(arch.at(-1).стая, "NOSNAP");
  assert.equal(arch.at(-1).затворена, true);
});

test("too many sleeping rooms: the oldest is killed", () => {
  const env = make();
  for (const [i, code] of ["S1", "S2", "S3"].entries()) {
    env.clock.set(1000 + i);
    env.sleep.restRoom(room(env, code, [null], { snap: { at: 5 } }));
  }
  assert.equal(env.registry.has("S1"), false);
  assert.equal(env.registry.has("S2"), true);
  assert.equal(env.archive.list().at(-1).причина, "твърде много празни лабиринти");
});

test("killRoom marks the code ended", () => {
  const env = make();
  const p = sock("A"), q = sock("B", { readyState: 3 });
  const r = room(env, "KILL", [p, null, q]);
  env.registry.setNickRoom("ann", "KILL");
  r.pending = new Map([[1, { iv: 1, timer: 2 }]]);
  env.sleep.killRoom(r, "outcome mismatch x");
  assert.equal(env.registry.has("KILL"), false);
  assert.ok(env.registry.endedInfo("KILL"));
  assert.equal(env.registry.nickRoom("ann"), undefined);
  assert.equal(r.pending.size, 0);
  assert.deepEqual(r.players, []);
  assert.equal(p.room, null);
  assert.deepEqual(p.sent, [{ t: "roomGone", room: "KILL", why: "outcome mismatch x" }]);
  assert.equal(p.closed, 1);
  assert.deepEqual(q.sent, []);
  assert.equal(env.archive.list().at(-1).причина, "outcome mismatch x");
  assert.deepEqual(env.calls, [["clearRoomTimers", "KILL"]]);
});

test("a killed or wiped owned room sleeps again on its record; dropRoom leaves no trace", () => {
  const env = make({ ownedRec: (r) => (r.code === "MAZE-A" ? REC : null) });
  const r = room(env, "MAZE-A", [sock("A")], { kind: "conquest" });
  env.sleep.killRoom(r, "x");
  const nr = env.registry.get("MAZE-A");
  assert.ok(nr && nr !== r);
  assert.equal(nr.sleeping, true);
  assert.equal(env.registry.endedInfo("MAZE-A"), null);
  // dropRoom: no ended mark, no archive, sockets terminated
  const p = sock("P");
  const d = room(env, "DROP", [p]);
  const before = env.archive.list().length;
  env.sleep.dropRoom(d);
  assert.equal(env.registry.has("DROP"), false);
  assert.equal(env.registry.endedInfo("DROP"), null);
  assert.equal(env.archive.list().length, before);
  assert.equal(p.closed, 1);
  assert.equal(p.room, null);
});

test("buildOwnedRoom from a stored record gives today's room fields", () => {
  const env = make();
  const r = env.sleep.buildOwnedRoom(REC);
  const w = env.worlds.at(-1);
  // no snap in the record: the clean owned maze of one hero, restored into 8, rebased
  assert.equal(env.worlds.length, 2);
  assert.equal(env.worlds[0].opts.nHeroes, 1);
  assert.equal(env.worlds[0].opts.owned, true);
  assert.equal(w.opts.nHeroes, 8);
  assert.deepEqual(w.done, [["restore", { heroes: 1, seed: 9 }], "rebase"]);
  assert.deepEqual(Object.keys(r), ["code", "seed", "N", "hot", "players", "log", "seq", "dropTo",
    "dropLeft", "maxT", "started", "born", "lobbyTimer", "proto", "arch", "vac", "name", "host",
    "hid", "map", "rules", "cmds", "plugins", "pluginSet", "worldOpts", "kind", "mode", "creator",
    "owner", "ownerSeat", "ownedAt", "ownedHash", "sieged", "watch", "snap", "snapMode",
    "sleeping", "sleptAt", "afterStart"]);
  assert.equal(r.N, 8);
  assert.equal(r.players.length, 8);
  assert.equal(r.name, "Ann maze");
  assert.equal(r.owner, "OWN");
  assert.deepEqual(r.worldOpts, { lives: 3, ghosts: 4 });
  assert.deepEqual(r.snap, { tick: 0, at: 1, wtick: 77, h: 4294967295, data: { heroes: 8, seed: 9 } });
  assert.deepEqual(r.log, [{ q: 1, t: "SLEEP", at: 1, от: "запис" }]);
  r.afterStart();
  assert.deepEqual(env.calls.at(-1), ["seatsChanged", "MAZE-A", null]);
  // live (the win snap): grown, its clock kept
  const live = env.sleep.buildOwnedRoom(REC, { tick: 300, at: 61, data: { win: 1 } });
  assert.deepEqual(env.worlds.at(-1).done, [["restore", { win: 1 }], "grow"]);
  assert.equal(live.snap.at, 61);
  assert.equal(live.snap.tick, 300);
  assert.equal(live.log[0].от, "победа");
});

// RoomWake: a fake bundle that says which room fields it saw
const makeWake = () => {
  const calls = [];
  const timeline = new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
  const roomMaps = {
    mapOptsOf: (r) => (r.map === "gone" ? null : {}),
    bundleOf: (r) => ({ ok: true, T0: r.baseAt, C: r.baseAt,
                        msg: { t: "C", T0: r.baseAt, base: r.base, tail: Array.from({ length: r.N }, () => [1]),
                               out: [1], tl: [1], hs: [1], cmds: [1] } }),
  };
  const wake = new RoomWake({
    snapJudge: { endSwap: (ws) => calls.push(["endSwap", ws.cid]) },
    queries: new SeatQueries(), roomMaps, timeline,
    lockstep: { relayCmd: (r, at, seat) => calls.push(["relayCmd", at, seat]) },
    ownerCommands: { selfStampXC: () => {}, noteSeatCid: (r, s) => calls.push(["noteSeatCid", s]),
                     holds: () => false, armXC: () => {}, holdXC: () => {} },
    outcomes: { noteFrom: (r, ws, at) => calls.push(["noteFrom", at]) },
    seats: { seatsChanged: (r, ws) => calls.push(["seatsChanged", ws.cid]) },
    refuseC: (ws, key, args) => ws.send(JSON.stringify({ t: "C", refused: true, key, ...(args ? { args } : {}) })),
    xcHoldMs: 900,
  });
  return { wake, calls };
};
const asleep = (extra = {}) => ({ code: "ZZ", N: 3, seq: 0, log: [], seed: 5, rules: "ab", mode: "lobby",
                                  players: [null, null, null], sleeping: true, watch: [],
                                  snap: { at: 40, wtick: 12, data: { w: 1 } }, ...extra });

test("wake rebuilds the room from its sleep bundle", () => {
  const { wake, calls } = makeWake();
  const ws = sock("E");
  const wt = sock("W");
  const r = asleep({ watch: [wt] });
  wake.wakeRoom(r, ws, "eve");
  assert.equal(r.sleeping, false);
  assert.equal(r.players[0], ws);
  assert.equal(ws.room, r);
  assert.equal(ws.idx, 0);
  assert.equal(ws.nick, "eve");
  assert.deepEqual([...r.vac], [[0, [[0, 40]]], [1, [[40, null]]], [2, [[40, null]]]]);
  assert.deepEqual([...r.free], [1, 2]);
  assert.equal(r.baseAt, 40);
  assert.equal(r.maxT, 40);
  assert.deepEqual(r.base, { w: 1 });
  assert.equal(r.top.get(0), 39);
  assert.deepEqual(ws.sent.map((m) => m.t), ["C", "V", "V"]);
  assert.equal(ws.sent[0].seat, 0);
  assert.equal(ws.sent[0].resumeAt, 40);
  assert.equal(ws.sent[0].fresh, 1);
  assert.deepEqual(ws.sent[1], { t: "V", seat: 1, from: 40, codes: [] });
  // the watchers get the bundle without the entrant's seat
  assert.equal(wt.sent.length, 1);
  assert.equal(wt.sent[0].seat, undefined);
  assert.deepEqual(r.log.at(-1), { q: 1, t: "WAKE", seat: 0, at: 40, wtick: 12 });
  assert.deepEqual(calls, [["endSwap", "E"], ["relayCmd", 40, 0], ["noteSeatCid", 0],
                           ["noteFrom", 40], ["seatsChanged", "E"]]);
  // the owner gets its own seat back and the owned notice
  const own = sock("OWN");
  const o = asleep({ owner: "OWN", ownerSeat: 2, ownedAt: 9 });
  wake.wakeRoom(o, own, "own");
  assert.equal(own.idx, 2);
  assert.deepEqual(own.sent[1], { t: "owned", tick: 9 });
});

test("the wakeRoom event reaches RoomWake", () => {
  const { wake } = makeWake();
  const events = new RelayEvents();
  events.on("wakeRoom", (r, ws, nick) => wake.wakeRoom(r, ws, nick));
  const ws = sock("E");
  const r = asleep();
  events.emit("wakeRoom", r, ws, "eve");
  assert.equal(ws.room, r);
  assert.equal(r.sleeping, false);
});

test("a watcher of a sleeping room gets today's answer", () => {
  const { wake } = makeWake();
  const wt = sock("W");
  const r = asleep();
  assert.equal(wake.watchAsleep(r, wt), true);
  assert.equal(wt.watch, true);
  assert.equal(wt.room, r);
  assert.deepEqual(r.watch, [wt]);
  assert.equal(r.sleeping, true);
  const [b, st] = wt.sent;
  assert.equal(b.t, "C");
  assert.equal(b.asleep, 1);
  assert.deepEqual(b.tail, [[], [], []]);
  assert.deepEqual([b.out, b.tl, b.hs, b.cmds], [[], [], [], []]);
  assert.deepEqual(st, { t: "steward", seat: -1, live: 0 });
  // no snap: refused at the bundle's place, logged
  const n = sock("N");
  const r2 = asleep({ snap: { at: 0 } });
  assert.equal(wake.watchAsleep(r2, n), false);
  assert.deepEqual(n.sent, [{ t: "C", refused: true, key: "refused.archive" }]);
  assert.deepEqual(r2.log.at(-1), { q: 1, t: "C", refused: "без снимка" });
  // a map that is gone
  const m = sock("M");
  assert.equal(wake.watchAsleep(asleep({ map: "gone" }), m), false);
  assert.deepEqual(m.sent, [{ t: "C", refused: true, key: "refused.noMap", args: { map: "gone" } }]);
  // a running room's watcher gets the archive bundle
  const rr = sock("R");
  const run = asleep({ sleeping: false, baseAt: 10, base: { w: 2 } });
  assert.equal(wake.watchRunning(run, rr), true);
  assert.equal(rr.sent[0].T0, 10);
  assert.equal(run.log.at(-1).t, "C");
});

test("a square's maze (grey starter, cold square) sleeps on its snap, is never evicted (owner 2026-12-05)", () => {
  const env = make();
  const sq = { x: 1, y: 2, gen: 0 };
  const grey = room(env, "MAZE-G", [sock("A", { readyState: 3 })],
                    { kind: "conquest", open: true, sq, snap: { at: 9 } });
  assert.equal(env.sleep.canSleep(grey), true);
  env.sleep.restRoom(grey);
  assert.equal(grey.sleeping, true);
  for (const [i, code] of ["S1", "S2", "S3", "S4"].entries()) {
    env.clock.set(600000 + i);
    env.sleep.restRoom(room(env, code, [null], { snap: { at: 5 } }));
  }
  assert.equal(env.registry.get("MAZE-G"), grey);
  // off a square, a private conquest maze still does not sleep
  const priv = room(env, "PRIV", [null], { kind: "conquest", snap: { at: 9 } });
  assert.equal(env.sleep.canSleep(priv), false);
});

test("napNow: a square's maze with every seat away sleeps at once; others are left", () => {
  const env = make();
  const sq = { x: 1, y: 2, gen: 0 };
  const away = room(env, "MAZE-W", [sock("A", { readyState: 3 }), null],
                    { kind: "conquest", open: true, sq, snap: { at: 9 } });
  assert.equal(env.sleep.napNow(away), true);
  assert.equal(away.sleeping, true);
  assert.equal(env.sleep.napNow(away), false);                       // already asleep
  const live = room(env, "MAZE-L", [sock("B")], { kind: "conquest", open: true, sq, snap: { at: 9 } });
  assert.equal(env.sleep.napNow(live), false);
  const nosnap = room(env, "MAZE-N", [null], { kind: "conquest", open: true, sq });
  assert.equal(env.sleep.napNow(nosnap), false);
  const lobby = room(env, "LOB", [null], { snap: { at: 9 } });
  assert.equal(env.sleep.napNow(lobby), false);
});
