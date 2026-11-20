// profile-stats.test.mjs — containers-login Task 6: an account's stats and
// history from game events. ProfileStats on a real RelayEvents and a real
// ProfileBook (fake store: every putProfile counted); the emits of the real
// Conquest, Transits, Seats and Lockstep with stub deps; the account side.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { ProfileStats } = require("../server/profile/profile-stats.cjs");
const { ProfileBook } = require("../server/profile/profile-book.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { Conquest } = require("../server/world/conquest.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { Transits } = require("../server/transit/transits.cjs");
const { Seats } = require("../server/rooms/seats.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");
const { Lockstep } = require("../server/rooms/lockstep.cjs");
const { buildAccountSide } = require("../server/compose/account-side.cjs");
const { STATS, isProfile } = require("../server/store/store-data.cjs");
const Wallet = require("../relay-wallet.cjs");
const N = require("../src/config/relay-numbers.cjs");
const WORLD = require("../src/config/world.json");

const quiet = (fn) => {
  const log = console.log;
  console.log = () => {};
  try { return fn(); } finally { console.log = log; }
};
const fakeStore = () => {
  const puts = [];
  return { puts, putProfile: (pid, p) => { puts.push([pid, structuredClone(p)]); return Promise.resolve(); } };
};
const clock = { now: () => 5000 };
// two accounts (A, B) and a guest (G) on one bus
const make = () => {
  const store = fakeStore(), events = new RelayEvents();
  const profiles = new ProfileBook({ store, clock, seenStepMs: N.SEEN_STEP_MS, historyKeep: N.HISTORY_KEEP });
  profiles.ensure("A"); profiles.ensure("B");
  store.puts.length = 0;
  new ProfileStats({ events, profiles });
  return { events, profiles, store };
};
const stats = (t, pid) => t.profiles.view(pid).stats;
const history = (t, pid) => t.profiles.view(pid).history;
const only = (o) => Object.fromEntries(STATS.map((k) => [k, o[k] || 0]));

test("grey win counts wins and history won", () => {
  const t = make();
  t.events.emit("mazeWon", { cid: "A", code: "MZ1", x: 2, y: 3, from: null });
  assert.deepEqual(stats(t, "A"), only({ wins: 1 }));
  assert.deepEqual(history(t, "A"), [{ code: "MZ1", x: 2, y: 3, kind: "won", at: 5000 }]);
  assert.equal(t.store.puts.length, 1, "one event, one write");
});

test("taking an owned maze counts conquests for winner and history lost for loser", () => {
  const t = make();
  t.events.emit("mazeWon", { cid: "A", code: "MZ1", x: 2, y: 3, from: "B" });
  t.events.emit("mazeLost", { cid: "B", code: "MZ1", x: 2, y: 3 });
  assert.deepEqual(stats(t, "A"), only({ conquests: 1 }));
  assert.deepEqual(history(t, "A").map((h) => h.kind), ["won"]);
  assert.deepEqual(stats(t, "B"), only({}));
  assert.deepEqual(history(t, "B"), [{ code: "MZ1", x: 2, y: 3, kind: "lost", at: 5000 }]);
  assert.deepEqual(t.store.puts.map(([pid]) => pid), ["A", "B"]);
});

test("seatOut dead counts games and deaths", () => {
  const t = make();
  t.events.emit("seatOut", { r: {}, seat: 0, cid: "A", dead: true });
  t.events.emit("seatOut", { r: {}, seat: 1, cid: "B", dead: false });
  assert.deepEqual(stats(t, "A"), only({ games: 1, deaths: 1 }));
  assert.deepEqual(stats(t, "B"), only({ games: 1 }));
  assert.equal(t.store.puts.length, 2, "one write per event");
  assert.ok(isProfile(t.store.puts[0][1]));
});

test("transitPaid counts payer and owner", () => {
  const t = make();
  t.events.emit("transitPaid", { cid: "A", owner: "B", fee: 20 });
  assert.deepEqual(stats(t, "A"), only({ transitsPaid: 1 }));
  assert.deepEqual(stats(t, "B"), only({ transitsEarned: 1 }));
});

test("defended counts for the owner", () => {
  const t = make();
  t.events.emit("defended", { cid: "B", code: "MZ1" });
  assert.deepEqual(stats(t, "B"), only({ defended: 1 }));
  assert.deepEqual(history(t, "B"), []);
});

test("guest events change nothing", () => {
  const t = make();
  t.events.emit("mazeWon", { cid: "G", code: "MZ1", x: 2, y: 3, from: "A" });
  t.events.emit("mazeLost", { cid: "G", code: "MZ1", x: 2, y: 3 });
  t.events.emit("seatOut", { r: {}, seat: 0, cid: "G", dead: true });
  t.events.emit("transitPaid", { cid: "G", owner: "G2", fee: 5 });
  t.events.emit("defended", { cid: "G", code: "MZ1" });
  t.events.emit("seatOut", { r: {}, seat: 0, cid: "", dead: false });
  assert.equal(t.profiles.isAccount("G"), false);
  assert.equal(t.store.puts.length, 0);
  assert.deepEqual(stats(t, "A"), only({}));
});

test("ProfileBook.apply: bumps and a history entry in one write", () => {
  const t = make();
  t.profiles.apply("A", { bumps: { games: 1, deaths: 1 }, history: { code: "C", x: 0, y: 1, kind: "won" } });
  assert.deepEqual(stats(t, "A"), only({ games: 1, deaths: 1 }));
  assert.equal(history(t, "A").length, 1);
  assert.equal(t.store.puts.length, 1);
  t.profiles.apply("G", { bumps: { games: 1 } });             // no profile: nothing
  assert.equal(t.store.puts.length, 1);
});

test("bump ignores a count that is not a positive integer", () => {
  const t = make();
  for (const n of [0, -1, 1.5, NaN, "2", null, Infinity]) t.profiles.bump("A", "games", n);
  t.profiles.apply("A", { bumps: { games: -3, wins: 0.5 } });
  t.profiles.bump("A", "nope", 1);
  assert.deepEqual(stats(t, "A"), only({}));
  assert.equal(t.store.puts.length, 0, "nothing changed, nothing written");
  t.profiles.bump("A", "games", 2);
  assert.deepEqual(stats(t, "A"), only({ games: 2 }));
});

// --- the emits of the game modules ---

const conquestOf = () => {
  const seen = [];
  const store = { putKnown: () => Promise.resolve(), putSquare: () => Promise.resolve(),
                  putRecord: () => Promise.resolve(), dropRecord: () => Promise.resolve() };
  const onStoreErr = () => () => {};
  const events = new RelayEvents();
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 7, onStoreErr,
                                  addKnown: (cid, x, y) => events.emit("homeKnown", cid, x, y) });
  const records = new MazeRecords({ store, homeMax: N.HOME_MAX, onStoreErr, homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr,
                                       tagOf: (cid) => "tag-" + cid, socketsOf: () => [] });
  events.on("homeKnown", (cid, x, y) => knowledge.addKnown(cid, x, y));
  for (const name of ["mazeWon", "mazeLost", "defended"]) events.on(name, (e) => seen.push([name, e]));
  const conquest = new Conquest({
    records, homes, knowledge, timeline: { pushLog: () => {} }, events,
    seatLive: (r, i) => !!r.players[i] && r.players[i].readyState === 1 && !(r.free && r.free.has(i)),
    notAttack: new Set(["transit", "enter", "own"]), tagOf: (cid) => "tag-" + cid,
    roomMaps: { geoOf: () => ({}) }, createWorld: () => ({ cq: { start: { n0: 3 } } }),
  });
  homes.load([]);
  return { conquest, homes, records, seen };
};
const live = (cid) => ({ cid, readyState: 1, send: () => {} });

test("conquest emits mazeWon with from", () => {
  // a grey maze on A's square won by A: from null
  const t = conquestOf();
  const sq = t.homes.placeHome("A");
  const r = { code: sq.code, sq: { x: sq.x, y: sq.y, gen: sq.gen }, owner: null, creator: "A",
              players: [live("A")], seq: 0, worldOpts: {}, map: "" };
  quiet(() => t.conquest.winGrey(r, 0, 100, 42, "A"));
  assert.deepEqual(t.seen, [["mazeWon", { cid: "A", code: sq.code, x: sq.x, y: sq.y, from: null }]]);
  // a stranger wins a grey maze on A's square: a win for B, A lost it
  const u = conquestOf();
  const sq2 = u.homes.placeHome("A");
  const r2 = { code: sq2.code, sq: { x: sq2.x, y: sq2.y, gen: sq2.gen }, owner: null, creator: "A",
               players: [live("B")], seq: 0, worldOpts: {}, map: "" };
  quiet(() => u.conquest.winGrey(r2, 0, 100, 42, "B"));
  assert.deepEqual(u.seen, [["mazeWon", { cid: "B", code: sq2.code, x: sq2.x, y: sq2.y, from: null }],
                            ["mazeLost", { cid: "A", code: sq2.code, x: sq2.x, y: sq2.y }]]);
  // an owned maze taken: from the old owner
  const w = conquestOf();
  const sq3 = w.homes.placeHome("A");
  w.records.putRec({ code: sq3.code, cid: "A", ownerSeat: 0, rules: {}, label: "A", x: sq3.x, y: sq3.y });
  const r3 = { code: sq3.code, kind: "conquest", rules: {}, owner: "A", ownerSeat: 0, players: [], seq: 0 };
  quiet(() => w.conquest.winOwned(r3, 1, 200, "B"));
  assert.deepEqual(w.seen, [["mazeWon", { cid: "B", code: sq3.code, x: sq3.x, y: sq3.y, from: "A" }],
                            ["mazeLost", { cid: "A", code: sq3.code, x: sq3.x, y: sq3.y }]]);
  quiet(() => w.conquest.winOwned(r3, 1, 300, "B"));          // the owner again: nothing new
  assert.equal(w.seen.length, 2);
});

test("the last attacker out of an owned maze: defended for its owner", () => {
  const t = conquestOf();
  const sq = t.homes.placeHome("O");
  t.records.putRec({ code: sq.code, cid: "O", ownerSeat: 0, rules: {}, label: "O", x: sq.x, y: sq.y });
  const r = { code: sq.code, kind: "conquest", rules: {}, owner: "O", N: 3, players: [live("O"), live("A"), live("B")],
              seatHow: ["own", "attack", "attack"], free: new Set() };
  r.free.add(1);                                              // A is out, B still attacks
  t.conquest.noteOut({ r, seat: 1, cid: "A", dead: true });
  assert.deepEqual(t.seen, []);
  r.free.add(2);                                              // B, the last, is out
  t.conquest.noteOut({ r, seat: 2, cid: "B", dead: false });
  assert.deepEqual(t.seen, [["defended", { cid: "O", code: sq.code }]]);
  t.conquest.noteOut({ r, seat: 0, cid: "O", dead: false });  // the owner out: no
  r.seatHow[2] = "transit";
  t.conquest.noteOut({ r, seat: 2, cid: "B", dead: false });  // not an attack: no
  t.conquest.noteOut({ r: { ...r, owner: null }, seat: 1, cid: "A", dead: false });
  assert.equal(t.seen.length, 1);
});

test("transits emit transitPaid for a seated transit only", () => {
  const events = new RelayEvents(), seen = [];
  events.on("transitPaid", (e) => seen.push(e));
  const wallets = Wallet.createWallets({ addPoints: () => Promise.resolve() }, () => () => {});
  const transits = new Transits({ wallets, events, records: { ownedRec: () => null }, homes: { grid: null },
                                  knowledge: {}, timeline: { pushLog: () => {} }, seatAttacks: () => true,
                                  attackersIn: () => 0, tagOf: (c) => c, clients: () => [] });
  wallets.load({ T: 50 });
  const r = { code: "MZ1", players: [null, null] };
  const ws = { cid: "T", room: r, idx: 1, paid: { fee: 20, to: "O", code: "MZ1" } };
  r.players[1] = ws;
  wallets.pay("T", "O", 20, "MZ1");
  transits.settleTransit(ws);
  assert.deepEqual(seen, [{ cid: "T", owner: "O", fee: 20 }]);
  const ws2 = { cid: "T", room: r, idx: 0, watch: true, paid: { fee: 20, to: "O", code: "MZ1" } };
  wallets.pay("T", "O", 20, "MZ1");
  quiet(() => transits.settleTransit(ws2));                  // refunded: no
  assert.equal(seen.length, 1);
});

test("an away seat that expires emits seatOut", () => {
  const events = new RelayEvents(), seen = [];
  events.on("seatOut", (e) => seen.push(e));
  const timers = [];
  const ck = { now: () => 100000, setTimeout: (fn) => timers.push(fn), clearTimeout: () => {},
               setInterval: () => 0, clearInterval: () => {} };
  const r = { code: "SE1", N: 2, seq: 0, log: [], maxT: 10, arch: new Map(), vac: new Map(), started: true };
  const a = { cid: "A", readyState: 1, send: () => {}, terminate() {} };
  const b = { cid: "B", readyState: 1, send: () => {} };
  r.players = [a, b];
  const queries = new SeatQueries();
  const seats = new Seats({
    registry: { get: () => r, values: () => [r] },
    timeline: new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 }), clock: ck, queries,
    ownerCommands: { carrierOf: () => null, carryXC: () => {} },
    transits: { endTransit: () => {}, endTransits: () => {} }, cooldowns: { coolSeat: () => {} },
    conquests: { attackersIn: () => 0 }, sendNames: () => {}, restRoom: () => {},
    allGone: () => false, events, awayMs: 9000, lagCut: 1500, dly: 3, tail: 8, holdMs: 60000,
  });
  quiet(() => seats.cutSeat(r, 0));
  quiet(() => timers.at(-1)());
  assert.deepEqual(seen, [{ r, seat: 0, cid: "A", dead: false }]);
});

test("a plain leave emits seatOut with dead from the page", () => {
  const events = new RelayEvents(), seen = [];
  events.on("seatOut", (e) => seen.push(e));
  const lockstep = new Lockstep({
    registry: { get: () => null }, timeline: {}, clock: { now: () => 100000 }, queries: new SeatQueries(),
    portal: {}, records: { ownedRec: () => null }, cooldowns: { coolSeat: () => {} },
    transits: { endTransit: () => {} }, seats: { releaseSeat: () => {}, seatsChanged: () => {} },
    snapJudge: { endSwap: () => {} }, giveSeat: () => {}, refuse: () => {}, refuseC: () => {},
    deadOf: (v) => (typeof v === "number" ? v : null), relayOnlyKinds: new Set(), lobbyMs: 0, events,
  });
  const r = { code: "LS1", N: 2, players: [] };
  const a = { cid: "A", room: r, idx: 0, close() {} }, b = { cid: "B", room: r, idx: 1, close() {} };
  r.players.push(a, b);
  lockstep.onLeave(a, { t: "leave", dead: 300 });
  lockstep.onLeave(b, { t: "leave" });
  assert.deepEqual(seen, [{ r, seat: 0, cid: "A", dead: true }, { r, seat: 1, cid: "B", dead: false }]);
});

test("the account side counts game events into its profiles", () => {
  const events = new RelayEvents(), store = fakeStore();
  const side = buildAccountSide({ idKey: "k", rawIds: true, clock, idMax: 40, store, events });
  side.profiles.ensure("A");
  store.puts.length = 0;
  events.emit("seatOut", { r: {}, seat: 0, cid: "A", dead: true });
  assert.deepEqual(side.profiles.view("A").stats, only({ games: 1, deaths: 1 }));
  assert.equal(store.puts.length, 1);
});

// review fix 1: an away attacker (cut or in its resume window) is still in the siege
const siege = () => {
  const t = conquestOf();
  const sq = t.homes.placeHome("O");
  t.records.putRec({ code: sq.code, cid: "O", ownerSeat: 0, rules: {}, label: "O", x: sq.x, y: sq.y });
  // A attacks live; B is cut (away: a hole in free, waiting in pending)
  const r = { code: sq.code, kind: "conquest", rules: {}, owner: "O", N: 3,
              players: [live("O"), live("A"), live("B")], seatHow: ["own", "attack", "attack"],
              free: new Set([2]), pending: new Map([[2, { cut: true, cid: "B" }]]) };
  return { t, r, code: sq.code };
};

test("an away attacker keeps the siege open when the live one leaves", () => {
  const { t, r } = siege();
  r.free.add(1);                                              // A leaves; B is away
  t.conquest.noteOut({ r, seat: 1, cid: "A", dead: false });
  assert.deepEqual(t.seen, []);
});

test("the away attacker's expiry after that: defended once", () => {
  const { t, r, code } = siege();
  r.free.add(1);
  t.conquest.noteOut({ r, seat: 1, cid: "A", dead: false });
  r.pending.delete(2); r.players[2] = null;                   // expireAway: B out
  t.conquest.noteOut({ r, seat: 2, cid: "B", dead: false });
  assert.deepEqual(t.seen, [["defended", { cid: "O", code }]]);
});

test("a dropped attacker in its resume window keeps the siege open too", () => {
  const { t, r } = siege();
  r.free.delete(2); r.players[2].readyState = 3;              // B dropped, not cut
  r.pending.set(2, { cut: false, cid: "B" });
  r.free.add(1);
  t.conquest.noteOut({ r, seat: 1, cid: "A", dead: false });
  assert.deepEqual(t.seen, []);
  r.pending.set(2, { cid: "O" });                             // the owner's own away seat: not an attacker
  t.conquest.noteOut({ r, seat: 1, cid: "A", dead: false });
  assert.equal(t.seen.length, 1);
});
