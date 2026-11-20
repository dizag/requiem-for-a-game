// profile-book.test.mjs — containers-login Task 5: ProfileBook (an
// account's profile, last seen), the {t:"profile"} answer, Vacancy's
// keeps (an account's squares stay) and the account side's seen calls.
// Fake store and clock (time moves by hand); real grid via HomeSquares.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { ProfileBook } = require("../server/profile/profile-book.cjs");
const { ProfileQueries } = require("../server/profile/profile-queries.cjs");
const { buildAccountSide } = require("../server/compose/account-side.cjs");
const { messageTable } = require("../server/compose/message-table.cjs");
const { Vacancy } = require("../server/world/vacancy.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { STATS, isProfile } = require("../server/store/store-data.cjs");
const N = require("../src/config/relay-numbers.cjs");
const WORLD = require("../src/config/world.json");

const STEP = N.SEEN_STEP_MS;
const clockAt = (t) => {
  const c = { t };
  c.now = () => c.t;
  c.setInterval = () => ({ unref() {} }); c.clearInterval = () => {};
  c.setTimeout = () => {}; c.clearTimeout = () => {};
  return c;
};
const fakeStore = () => {
  const puts = [];
  return { puts, putProfile: (pid, p) => { puts.push([pid, structuredClone(p)]); return Promise.resolve(); } };
};
const zero = () => Object.fromEntries(STATS.map((k) => [k, 0]));
const profileOf = (lastSeen) => ({ lastSeen, stats: zero(), history: [], achievements: [] });
const book = ({ t = 10 * STEP, keep = N.HISTORY_KEEP } = {}) => {
  const store = fakeStore(), clock = clockAt(t);
  const b = new ProfileBook({ store, clock, seenStepMs: STEP, historyKeep: keep });
  return { b, store, clock };
};
const sock = (cid, kind) => {
  const s = { cid, kind, readyState: 1, sent: [] };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};

test("SEEN_STEP_MS is 60000", () => {
  assert.equal(N.SEEN_STEP_MS, 60000);
});

test("ensure creates zero stats and lastSeen", () => {
  const { b, store, clock } = book();
  assert.equal(b.isAccount("u1"), false);
  const p = b.ensure("u1");
  assert.equal(b.isAccount("u1"), true);
  assert.equal(isProfile(p), true);
  assert.deepEqual(p, profileOf(clock.t));
  assert.equal(store.puts.length, 1);                 // a new profile is stored
  assert.deepEqual(store.puts[0], ["u1", profileOf(clock.t)]);
  assert.equal(b.ensure("u1"), p);                    // the same one, no second write
  assert.equal(store.puts.length, 1);
});

test("load: the stored profiles are accounts", () => {
  const { b } = book();
  b.load({ u1: profileOf(5) });
  assert.equal(b.isAccount("u1"), true);
  assert.equal(b.isAccount("u2"), false);
  assert.equal(b.isAccount("__proto__"), false);
  assert.deepEqual(b.view("u1"), { stats: zero(), history: [], achievements: [], lastSeen: 5 });
});

test("seen writes at most once per SEEN_STEP_MS", () => {
  const { b, store, clock } = book();
  b.load({ u1: profileOf(0) });
  b.seen("u1");
  assert.equal(store.puts.length, 1);
  assert.equal(store.puts[0][1].lastSeen, clock.t);
  clock.t += 59999; b.seen("u1");
  assert.equal(store.puts.length, 1);
  clock.t += 1; b.seen("u1");
  assert.equal(store.puts.length, 2);
  assert.equal(b.view("u1").lastSeen, clock.t);
});

test("seen of a guest (no profile) writes nothing and makes none", () => {
  const { b, store } = book();
  b.seen("g-x");
  assert.equal(store.puts.length, 0);
  assert.equal(b.isAccount("g-x"), false);
});

test("a failed seen write is logged, never thrown", async () => {
  const lines = [];
  const store = { putProfile: () => Promise.reject(new Error("down")) };
  const b = new ProfileBook({ store, clock: clockAt(STEP), seenStepMs: STEP, historyKeep: 5,
                              onStoreErr: (e) => lines.push(e.message) });
  b.load({ u1: profileOf(0) });
  b.seen("u1");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(lines, ["down"]);
});

test("bump adds to one stat; unknown stats and guests are ignored", () => {
  const { b, store } = book();
  b.load({ u1: profileOf(0) });
  b.bump("u1", "wins");
  b.bump("u1", "conquests", 3);
  b.bump("u1", "nope");
  b.bump("g-x", "wins");
  assert.equal(b.view("u1").stats.wins, 1);
  assert.equal(b.view("u1").stats.conquests, 3);
  assert.equal(b.view("u1").stats.nope, undefined);
  assert.equal(store.puts.length, 2);
  assert.equal(isProfile(store.puts[1][1]), true);
});

test("history capped at HISTORY_KEEP keeping newest", () => {
  const { b, store, clock } = book({ keep: 3 });
  b.load({ u1: profileOf(0) });
  for (let i = 0; i < 5; i++) b.addHistory("u1", { code: "C" + i, x: i, y: -i, kind: "won" });
  const h = b.view("u1").history;
  assert.deepEqual(h.map((e) => e.code), ["C2", "C3", "C4"]);
  assert.deepEqual(h[2], { code: "C4", x: 4, y: -4, kind: "won", at: clock.t });
  assert.equal(store.puts.at(-1)[1].history.length, 3);
});

test("view is a copy: changing it changes no profile", () => {
  const { b } = book();
  b.load({ u1: profileOf(0) });
  b.view("u1").stats.wins = 99;
  assert.equal(b.view("u1").stats.wins, 0);
  assert.equal(b.view("g-x"), null);
});

test("{t:\"profile\"}: an account gets its view, a guest null", () => {
  const { b } = book();
  b.load({ u1: profileOf(7) });
  const q = new ProfileQueries({ profiles: b });
  const { table } = messageTable({ profileQueries: q });
  const acc = sock("u1", "account"), guest = sock("g-x", "guest"), none = sock(undefined, undefined);
  table.profile(acc, { t: "profile" });
  table.profile(guest, { t: "profile" });
  table.profile(none, { t: "profile" });
  assert.deepEqual(acc.sent, [{ t: "profile", p: b.view("u1") }]);
  assert.deepEqual(guest.sent, [{ t: "profile", p: null }]);
  assert.deepEqual(none.sent, [{ t: "profile", p: null }]);
});

test("account side: seen at an account's ident and at its socket's close, not a guest's", () => {
  const store = fakeStore(), clock = clockAt(10 * STEP);
  const side = buildAccountSide({ idKey: Buffer.alloc(32, 1), rawIds: false, clock, idMax: 64,
                                  onEvicted: () => {}, store });
  side.profiles.load({ u1: profileOf(0) });
  const key = side.tickets.forAccount("u1").key;
  const acc = sock(undefined, undefined);
  side.identity.onIdent(acc, { t: "ident", id: "u1", key, tab: "T1" });
  assert.equal(acc.kind, "account");
  assert.equal(store.puts.length, 1);                 // seen at identification
  clock.t += STEP;
  side.onClose(acc);
  assert.equal(store.puts.length, 2);                 // seen at the close
  const guest = sock(undefined, undefined);
  side.identity.onIdent(guest, { t: "ident", tab: "T2" });
  assert.equal(guest.kind, "guest");
  clock.t += STEP;
  side.onClose(guest);
  assert.equal(store.puts.length, 2);
});

// Vacancy with a real grid; `keeps` optional
const world = ({ keeps } = {}) => {
  const store = { putKnown: () => Promise.resolve(), putSquare: () => Promise.resolve(),
                  putRecord: () => Promise.resolve(), dropRecord: () => Promise.resolve() };
  const clock = clockAt(0), sockets = [], onStoreErr = () => () => {};
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 7, onStoreErr, addKnown: () => {} });
  const records = new MazeRecords({ store, homeMax: N.HOME_MAX, onStoreErr, homeSq: (c) => homes.homeSq(c) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr, tagOf: (c) => c,
                                       socketsOf: () => [] });
  const rooms = new RoomRegistry({ endedMs: 0, clock });
  const v = new Vacancy({ rooms, homes, records, knowledge, clock, resumeMs: 1000,
                          dropRoom: (r) => rooms.delete(r.code), tagOf: (c) => c,
                          clients: () => sockets, ...(keeps ? { keeps } : {}) });
  homes.load([]);
  return { v, homes, rooms, clock, sockets };
};
// owner offline from 0, then its room is quiet: swept at 1, 2 and 3 RESUME
const offlineAndQuiet = ({ v, homes, rooms, clock }, cid) => {
  const sq = homes.placeHome(cid);
  const r = { code: "R-" + cid, players: [] };
  rooms.set(r.code, r);
  v.markRoom(r, sq);
  v.cidMaybeGone(cid);
  for (const t of [1000, 2000, 3000]) { clock.t = t; v.sweepWorld(); }
  const now = homes.grid.at(sq.x, sq.y);
  return { owner: now ? now.owner : null };
};

test("vacancy without keeps frees as today", () => {
  const w = world();
  assert.equal(offlineAndQuiet(w, "u1").owner, null);
});

test("vacancy with keeps leaves an account's square after RESUME_MS offline", () => {
  const w = world({ keeps: (pid) => pid === "u1" });
  assert.equal(offlineAndQuiet(w, "u1").owner, "u1");
});

test("guest square still freed with keeps present", () => {
  const w = world({ keeps: (pid) => pid === "u1" });
  assert.equal(offlineAndQuiet(w, "g-guest").owner, null);
});
