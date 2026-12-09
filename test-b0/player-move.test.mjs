// player-move.test.mjs — containers-login Task 7: PlayerMove, a guest's
// holdings to an account (spec D2, goal 4). Real grid (HomeSquares), real
// MazeRecords, MapKnowledge, Vacancy, RoomRegistry and wallets on a memory
// store; for the live room a real FrameRelay, RoomTimeline and SeatQueries.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { PlayerMove } = require("../server/identity/player-move.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { Vacancy } = require("../server/world/vacancy.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { FrameRelay } = require("../server/rooms/frame-relay.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { createWallets } = require("../relay-wallet.cjs");
const { openStore } = require("../relay-store.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const WORLD = require("../src/config/world.json");

const sock = (cid) => {
  const s = { cid, readyState: 1, sent: [], room: null, idx: -1 };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const clock = { now: () => 0, setInterval: () => ({ unref() {} }), clearInterval() {},
                setTimeout: () => 0, clearTimeout() {} };
const quiet = () => () => {};

function make({ store = openStore() } = {}) {
  const events = new RelayEvents(), sockets = [], logged = [];
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 7, onStoreErr: quiet,
                                  addKnown: (cid, x, y) => events.emit("homeKnown", cid, x, y) });
  const records = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr: quiet,
                                    homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr: quiet,
                                       tagOf: (cid) => "tag-" + cid,
                                       socketsOf: (cid) => sockets.filter((s) => s.cid === cid) });
  events.on("homeKnown", (cid, x, y) => knowledge.addKnown(cid, x, y));
  const rooms = new RoomRegistry({ endedMs: 0, clock });
  const vacancy = new Vacancy({ rooms, homes, records, knowledge, clock, resumeMs: 1000,
                                dropRoom: (r) => rooms.delete(r.code), tagOf: (cid) => "tag-" + cid,
                                clients: () => sockets });
  homes.load([]);
  const wallets = createWallets(store, quiet);
  const m = new PlayerMove({ grid: homes.grid, records, knowledge, wallets, homes, vacancy, store, rooms,
                             clients: () => sockets, tagOf: (cid) => "tag-" + cid,
                             onStoreErr: (what) => (e) => logged.push(what + ": " + e.message) });
  // a conquered maze record on a square of `cid`
  const conquer = (sq, cid) => records.putRec({ code: sq.code, cid, x: sq.x, y: sq.y, rules: "ab" });
  return { store, homes, records, knowledge, rooms, vacancy, wallets, m, sockets, logged, conquer };
}
const settle = () => new Promise((res) => setImmediate(res));

test("guest with no account home: home and points move to uid", async () => {
  const { homes, wallets, m, store, conquer } = make();
  const home = homes.placeHome("g-a");
  conquer(home, "g-a");
  wallets.add("g-a", 7, "earned", "X");
  await settle();
  await m.move("g-a", "u1");
  assert.equal(homes.grid.homeOf("u1").code, home.code);
  assert.equal(homes.grid.at(home.x, home.y).owner, "u1");
  assert.equal(wallets.points("u1"), 7);
  assert.equal(wallets.points("g-a"), 0);
  assert.equal((await store.getWallet("u1")).points, 7);
  assert.deepEqual(await store.getLedger("g-a"), [], "the guest's wallet is dropped");
  const all = await store.loadAll();
  assert.equal(all.records.find((r) => r.code === home.code).cid, "u1");
  assert.equal(all.squares.find((s) => s.code === home.code).owner, "u1");
});

test("account already has a home: guest home freed, account home kept, points added once", async () => {
  const { homes, wallets, m, store, records, conquer } = make();
  const acc = homes.placeHome("u1");
  const home = homes.placeHome("g-a");
  conquer(home, "g-a");
  const [gx, gy] = [home.x, home.y];
  wallets.add("u1", 10, "earned", "A");
  wallets.add("g-a", 7, "earned", "B");
  await settle();
  await m.move("g-a", "u1");
  assert.equal(homes.grid.at(gx, gy).owner, null);
  assert.equal(records.recAt(homes.grid.at(gx, gy)), null, "the freed square's record is gone");
  assert.equal(homes.homeSq("u1").code, acc.code);
  assert.equal(homes.grid.ownedBy("u1").length, 1, "the account does not take the freed square");
  assert.equal(wallets.points("u1"), 10 + 7);
  assert.equal((await store.getWallet("u1")).points, 17);
  assert.equal((await store.getLedger("u1")).filter((e) => e.why === "login").length, 1);
  assert.equal((await store.loadAll()).squares.find((s) => s.x === gx && s.y === gy).owner, null);
});

test("other guest squares and known cells move to the account", async () => {
  const { homes, knowledge, m, store, records, conquer } = make();
  const acc = homes.placeHome("u1");
  const gh = homes.placeHome("g-a");
  const other = homes.placeHome("x");                // a square the guest conquered
  homes.grid.give(other.x, other.y, "g-a");
  conquer(homes.grid.at(other.x, other.y), "g-a");
  knowledge.addKnown("g-a", other.x, other.y);
  knowledge.addKnown("u1", 5, 5);
  await settle();
  await m.move("g-a", "u1");
  assert.equal(homes.grid.at(other.x, other.y).owner, "u1");
  assert.equal(records.recAt(homes.grid.at(other.x, other.y)).cid, "u1");
  assert.equal(homes.grid.at(gh.x, gh.y).owner, null, "the guest's home is freed");
  assert.equal(homes.homeSq("u1").code, acc.code, "the account's home stays its home");
  const want = [acc.x + "," + acc.y, "5,5", other.x + "," + other.y];
  assert.deepEqual(knowledge.known.get("u1"), want);
  assert.equal(knowledge.known.has("g-a"), false);
  assert.deepEqual(knowledge.knowersOf(other.x, other.y), ["u1", "x"], "x placed there; the guest is gone");
  assert.deepEqual(await store.getKnown("u1"), want);
  assert.deepEqual(await store.getKnown("g-a"), []);
});

test("one commit call carries all ops", async () => {
  const env = make();
  const calls = [];
  const real = env.store.commit;
  env.store.commit = (ops) => { calls.push(ops); return real(ops); };
  const home = env.homes.placeHome("g-a");
  env.conquer(home, "g-a");
  env.wallets.add("g-a", 7, "earned", "X");
  await settle();
  await env.m.move("g-a", "u1");
  assert.equal(calls.length, 1);
  const kinds = calls[0].map((op) => op.k);
  assert.deepEqual(kinds, ["square", "record", "known", "points", "dropPlayer"]);
  assert.deepEqual(calls[0][3], { k: "points", pid: "u1", delta: 7, why: "login", ref: "g-a" });
  assert.deepEqual(calls[0][4], { k: "dropPlayer", pid: "g-a" });
  assert.equal(calls[0][1].rec.pluginSet, undefined, "the stored copy of a record");
});

test("no points: the points op is left out", async () => {
  const env = make();
  const calls = [];
  const real = env.store.commit;
  env.store.commit = (ops) => { calls.push(ops); return real(ops); };
  env.homes.placeHome("g-a");
  await env.m.move("g-a", "u1");
  assert.deepEqual(calls[0].map((op) => op.k), ["square", "known", "dropPlayer"]);
  assert.deepEqual(await env.store.getLedger("u1"), []);
});

test("seated in a live room: room keeps going under the new id", async () => {
  const env = make();
  const ws = sock("g-a"), other = sock("b");
  env.sockets.push(ws, other);
  const home = env.homes.placeHome("g-a");
  env.conquer(home, "g-a");
  const r = { code: home.code, N: 3, players: [ws, other, null], seq: 0, log: [], maxT: 0, seed: 5,
              arch: new Map(), vac: new Map(), cmds: new Map(), top: new Map(), started: true,
              kind: "conquest", rules: "ab", owner: "g-a", creator: "g-a", ownerSeat: 0, seatCid: ["g-a", "b"], seatHow: ["", ""],
              pending: new Map([[2, { cut: true, cid: "g-a" }]]),
              transits: new Map([[1, { cid: "b", owner: "g-a" }]]) };
  [ws, other].forEach((p, i) => { p.room = r; p.idx = i; p.__idx = i; });
  env.rooms.set(r.code, r);
  env.rooms.setNickRoom("g-a", "CLASSIC1");
  env.vacancy.offSince.set("g-a", 0);
  const queries = new SeatQueries();
  const timeline = new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
  const frames = new FrameRelay({ timeline, clock, queries, lockstep: {}, outcomes: { noteFrom() {}, noteTop() {} },
                                  seats: { notePos() {} }, snapJudge: { noteH() {} },
                                  ownerCommands: { xcLanded() {} }, sendX() {}, cmdMax: 1024, xHorizon: 40,
                                  xPerTick: 4, topJump: 40, peerPauseMs: 4000 });
  await env.m.move("g-a", "u1");
  assert.equal(r.owner, "u1");
  assert.equal(r.creator, "u1");
  assert.deepEqual(r.seatCid, ["u1", "b"]);
  assert.equal(r.pending.get(2).cid, "u1", "an away seat comes back under the new id");
  assert.deepEqual(r.transits.get(1), { cid: "b", owner: "u1" });
  assert.equal(ws.cid, "u1");
  assert.equal(other.cid, "b");
  assert.equal(env.rooms.nickRoom("u1"), "CLASSIC1");
  assert.equal(env.rooms.nickRoom("g-a"), undefined);
  assert.equal(env.vacancy.offSince.has("g-a"), false);
  assert.equal(queries.reserved(r, 0, ws), false, "the owner's seat is still his");
  assert.equal(env.records.ownedRec(r).cid, "u1", "the room is still the owner's maze");
  frames.onI(ws, { t: "I", tick: 1, codes: [0] });
  assert.equal(other.sent.length, 1);
  assert.equal(other.sent[0].t, "I");
});

test("a failed commit: memory and sockets moved, logged, no throw", async () => {
  const env = make();
  const ws = sock("g-a");
  env.sockets.push(ws);
  const home = env.homes.placeHome("g-a");
  env.wallets.add("g-a", 7, "earned", "X");
  await settle();
  env.store.commit = () => Promise.reject(new Error("disk full"));
  await env.m.move("g-a", "u1");
  assert.equal(ws.cid, "u1");
  assert.equal(env.homes.grid.at(home.x, home.y).owner, "u1");
  assert.equal(env.wallets.points("u1"), 7);
  assert.equal(env.logged.length, 1);
  assert.match(env.logged[0], /disk full/);
});

test("a move to the same id or an empty id does nothing", async () => {
  const env = make();
  let n = 0;
  env.store.commit = () => { n++; return Promise.resolve(); };
  env.homes.placeHome("g-a");
  await env.m.move("g-a", "g-a");
  await env.m.move("", "u1");
  await env.m.move("g-a", "");
  assert.equal(n, 0);
  assert.equal(env.homes.homeSq("g-a").owner, "g-a");
});

test("move tells the relay playerMoved {from, to} (the clans follow the player)", async () => {
  const env = make();
  const heard = [];
  env.m.events = { emit: (k, e) => heard.push([k, e]) };
  await env.m.move("g-a", "u1");
  assert.deepEqual(heard, [["playerMoved", { from: "g-a", to: "u1" }]]);
});
