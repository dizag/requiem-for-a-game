// admin-feed.test.mjs — SOLID split Task 12: AdminFeed (the admin login,
// the room list, the watch, the seat labels, an admin socket's room
// messages). Unit tests with fake sockets, clock and RoomWake, and the real
// MessageRouter for the "admin socket only" checks.
// players-admin Task 2: the login is the owner's verified Google token
// through the auth port (a FakeAuth table here); the owner's e-mail is a
// throwaway test value.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { AdminFeed } = require("../server/admin/admin-feed.cjs");
const { AdminIdentity } = require("../server/admin/admin-identity.cjs");
const { FakeAuth } = require("../server/auth/fake-auth.cjs");
const { MessageRouter } = require("../server/protocol/message-router.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const N = require("../src/config/relay-numbers.cjs");
const OWNER = "owner@example.test";
const TOKENS = {
  "tok-owner": { uid: "u1", verified: true, email: OWNER, emailVerified: true },
  "tok-other": { uid: "u2", verified: true, email: "other@example.test", emailVerified: true },
  "tok-unver": { uid: "u3", verified: true, email: OWNER, emailVerified: false },
};
// FakeAuth that counts its verify calls (and can hold one until released)
const authOf = () => {
  const fake = new FakeAuth(TOKENS);
  const a = { calls: 0, hold: null };
  a.verify = (token) => {
    a.calls++;
    if (!a.hold) return fake.verify(token);
    return new Promise((res) => { a.release = () => res(fake.verify(token)); });
  };
  return a;
};
const login = (token) => ({ t: "admin", token });

const sock = (extra = {}) => {
  const s = { room: null, idx: -1, readyState: 1, sent: [], closed: 0, ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  s.close = () => { s.closed++; s.readyState = 3; };
  return s;
};
const make = ({ email = OWNER, auth = authOf(), clients = [], map, guard, more } = {}) => {
  let t = 100000;
  const ivs = [];
  const clock = { now: () => t, set: (v) => { t = v; }, setTimeout: () => 0, clearTimeout: () => {},
                  setInterval: (fn, ms) => { ivs.push({ fn, ms, on: true }); return ivs.length; },
                  clearInterval: (i) => { if (ivs[i - 1]) ivs[i - 1].on = false; } };
  const registry = new RoomRegistry({ endedMs: 60000, clock });
  const refused = [];
  const watched = [];
  const feed = new AdminFeed({
    auth, identity: new AdminIdentity({ email }), waitMs: 2000, tries: 5, listMs: 1000,
    relayNums: { ATTACK_COOL_MS: 1, RESUME_MS: 2, AWAY_MS: 3, LAG_CUT: 4, XC_HOLD_MS: 5, ADMIN_LIST_MS: 1000 },
    std: "abcd1234", registry, records: { ownedRec: () => null }, queries: new SeatQueries(),
    roomWake: { watchAsleep: (r, ws) => { watched.push(["asleep", r.code]); return true; },
                watchRunning: (r, ws) => { watched.push(["running", r.code]); ws.room = r; return true; } },
    refuseC: (ws, key) => refused.push(key), clients: () => clients, clock,
    ...(map ? { map } : {}), ...(guard ? { guard } : {}), ...(more ? { more } : {}) });
  return { feed, registry, refused, watched, clock, ivs, auth };
};
const room = (code, extra = {}) => ({ code, N: 2, players: [null, null], watch: [], rules: "abcd1234",
                                      kind: "room", started: true, ...extra });
// a guard that records its calls (AdminGuard's interface)
const spyGuard = () => {
  const g = { fails: [], oks: [], blocked: () => false };
  g.fail = (k) => g.fails.push(k);
  g.ok = (k) => g.oks.push(k);
  return g;
};

test("the owner's verified token logs in", async () => {
  const guard = spyGuard();
  const { feed } = make({ guard });
  const ws = sock({ addr: "1.2.3.4" });
  await feed.onAdmin(ws, login("tok-owner"));
  assert.equal(ws.admin, true);
  assert.equal(ws.sent[0].ok, true);
  assert.deepEqual(guard.oks, ["1.2.3.4"]);
  assert.deepEqual(guard.fails, []);
  assert.equal(ws.adminBusy, false);
});

test("another e-mail, an unverified e-mail, an unknown (expired) token: bad, and the guard counts it", async () => {
  for (const token of ["tok-other", "tok-unver", "tok-expired"]) {
    const guard = spyGuard();
    const { feed } = make({ guard });
    const ws = sock({ addr: "9.9.9.9" });
    await feed.onAdmin(ws, login(token));
    assert.deepEqual(ws.sent, [{ t: "admin", ok: false, why: "bad" }], token);
    assert.ok(!ws.admin, token);
    assert.deepEqual(guard.fails, ["9.9.9.9"], token);
    assert.equal(ws.adminBad, 1, token);
  }
});

test("a verify that throws is bad too, counted, and the socket is not left busy", async () => {
  const guard = spyGuard();
  const { feed } = make({ guard, auth: { verify: () => Promise.reject(new Error("expired")) } });
  const ws = sock();
  await feed.onAdmin(ws, login("tok-owner"));
  assert.deepEqual(ws.sent, [{ t: "admin", ok: false, why: "bad" }]);
  assert.ok(!ws.admin);
  assert.equal(guard.fails.length, 1);
  assert.equal(ws.adminBusy, false);
});

test("a wrong token waits, and the fifth wrong one closes the socket", async () => {
  const { feed, clock } = make();
  const ws = sock();
  await feed.onAdmin(ws, login("nope"));
  assert.deepEqual(ws.sent, [{ t: "admin", ok: false, why: "bad" }]);
  await feed.onAdmin(ws, login("tok-owner"));            // within the wait
  assert.deepEqual(ws.sent[1], { t: "admin", ok: false, why: "wait" });
  assert.ok(!ws.admin);
  for (let i = 1; i < 5; i++) { clock.set(100000 + i * 3000); await feed.onAdmin(ws, login("x")); }
  assert.equal(ws.closed, 1, "the 5th wrong one closes it");
  assert.ok(!ws.admin);
});

test("a missing, empty, non-string or too long token is bad without asking the auth port", async () => {
  const long = "t".repeat(N.ADMIN_TOKEN_MAX + 1);
  for (const m of [{ t: "admin" }, login(""), login(42), login(long), { t: "admin", pass: "tok-owner" }]) {
    const guard = spyGuard();
    const { feed, auth } = make({ guard });
    const ws = sock();
    await feed.onAdmin(ws, m);
    assert.deepEqual(ws.sent, [{ t: "admin", ok: false, why: "bad" }], JSON.stringify(m).slice(0, 40));
    assert.equal(auth.calls, 0);
    assert.equal(guard.fails.length, 1, "the guard counts it");
  }
  assert.equal(N.ADMIN_TOKEN_MAX, 4096);
});

test("no owner e-mail or no auth port: the login is off; a socket in a room is busy", async () => {
  for (const o of [{ email: "" }, { auth: null }]) {
    const { feed, auth } = make(o);
    const a = sock();
    await feed.onAdmin(a, login("tok-owner"));
    assert.deepEqual(a.sent, [{ t: "admin", ok: false, why: "off" }]);
    assert.ok(!a.admin);
    if (auth) assert.equal(auth.calls, 0);
  }
  const { feed } = make();
  const b = sock({ idx: 0 });
  await feed.onAdmin(b, login("tok-owner"));
  assert.deepEqual(b.sent, [{ t: "admin", ok: false, why: "busy" }]);
});

test("a second login while the first is being verified waits", async () => {
  const auth = authOf();
  auth.hold = true;
  const { feed } = make({ auth });
  const ws = sock();
  const first = feed.onAdmin(ws, login("tok-owner"));
  await feed.onAdmin(ws, login("tok-owner"));
  assert.deepEqual(ws.sent, [{ t: "admin", ok: false, why: "wait" }]);
  assert.equal(auth.calls, 1);
  auth.release();
  await first;
  assert.equal(ws.admin, true);
  assert.equal(ws.sent[1].ok, true);
});

test("a socket that closes while its token is verified is never made admin", async () => {
  const auth = authOf();
  auth.hold = true;
  const guard = spyGuard();
  const { feed } = make({ auth, guard });
  const ws = sock();
  const p = feed.onAdmin(ws, login("tok-owner"));
  ws.readyState = 3;
  auth.release();
  await p;
  assert.ok(!ws.admin);
  assert.deepEqual(ws.sent, []);
  assert.deepEqual(guard.oks, []);
});

test("a socket closed during a wrong token's check still counts against its address", async () => {
  const auth = authOf();
  auth.hold = true;
  const guard = spyGuard();
  const { feed } = make({ auth, guard });
  const ws = sock({ addr: "8.8.8.8" });
  const p = feed.onAdmin(ws, login("tok-other"));
  ws.readyState = 3;
  auth.release();
  await p;
  assert.deepEqual(guard.fails, ["8.8.8.8"]);
  assert.deepEqual(ws.sent, []);
});

test("a socket that takes a seat while its token is verified is busy, never admin", async () => {
  const auth = authOf();
  auth.hold = true;
  const guard = spyGuard();
  const { feed } = make({ auth, guard });
  const ws = sock();
  const p = feed.onAdmin(ws, login("tok-owner"));
  ws.idx = 0;
  auth.release();
  await p;
  assert.ok(!ws.admin);
  assert.deepEqual(ws.sent, [{ t: "admin", ok: false, why: "busy" }]);
  assert.deepEqual(guard.oks, []);
});

test("the more table: its types are handled for an admin socket", () => {
  const seen = [];
  const { feed } = make({ more: { adminPlayers: (ws, m) => seen.push(m.t) } });
  assert.ok(feed.handles("adminPlayers"));
  feed.handle(sock({ admin: true }), { t: "adminPlayers" });
  assert.deepEqual(seen, ["adminPlayers"]);
  assert.ok(!make().feed.handles("adminPlayers"), "without more it is not an admin type");
  assert.ok(!feed.handles("toString"), "an inherited key is no admin type");
});

test("an admin socket gets the list right after login", async () => {
  const { feed, registry } = make();
  registry.set("R1", room("R1", { players: [sock({ nick: "a" }), null] }));
  const ws = sock({ cid: "C1" });
  await feed.onAdmin(ws, { t: "admin", token: "tok-owner", id: "C1" });
  assert.equal(ws.admin, true);
  assert.equal(ws.cid, "");
  assert.deepEqual(ws.sent[0], { t: "admin", ok: true, relay: { attackCoolMs: 1, resumeMs: 2, awayMs: 3,
                                                                lagCut: 4, xcHoldMs: 5, listMs: 1000 },
                                // owner 2026-12-13: no tune / no grow wired here: read-only, no forms
                                tune: { on: false, bounds: {}, saved: {} }, grow: { forms: [], max: 0 },
                                game: { on: false, editable: [], saved: {} } });
  assert.equal(ws.sent[1].t, "adminRooms");
  assert.deepEqual(ws.sent[1].rooms.map((r) => [r.code, r.players, r.state, r.watchable]),
                   [["R1", 1, "running", true]]);
});

test("the list timer sends to listening admin sockets only, and stops", () => {
  const listening = sock({ admin: true });
  const inRoom = sock({ admin: true, room: {} });
  const player = sock();
  const { feed, ivs } = make({ clients: [listening, inRoom, player] });
  feed.start();
  assert.equal(ivs.length, 1);
  assert.equal(ivs[0].ms, 1000);
  ivs[0].fn();
  assert.equal(listening.sent.length, 1);
  assert.equal(listening.sent[0].t, "adminRooms");
  assert.equal(inRoom.sent.length + player.sent.length, 0);
  feed.stop();
  assert.equal(ivs[0].on, false);
});

// admin world map Task 1: the map goes with the list (after login, the
// timer) and on sendMapAll, to listening admin sockets only
const MAP = { out: () => JSON.stringify({ t: "adminMap", squares: [] }) };
test("with a map: login sends it after the list; the timer and sendMapAll send it", async () => {
  const listening = sock({ admin: true });
  const inRoom = sock({ admin: true, room: {} });
  const player = sock();
  const { feed, ivs } = make({ clients: [listening, inRoom, player], map: MAP });
  const ws = sock();
  await feed.onAdmin(ws, login("tok-owner"));
  assert.deepEqual(ws.sent.map((m) => m.t), ["admin", "adminRooms", "adminMap"]);
  feed.start();
  ivs[0].fn();
  assert.deepEqual(listening.sent.map((m) => m.t), ["adminRooms", "adminMap"]);
  feed.sendMapAll();
  assert.deepEqual(listening.sent.map((m) => m.t), ["adminRooms", "adminMap", "adminMap"]);
  assert.equal(inRoom.sent.length + player.sent.length, 0);
});

test("without a map: no map message, sendMapAll sends nothing", () => {
  const listening = sock({ admin: true });
  const { feed } = make({ clients: [listening] });
  feed.sendMapAll();
  assert.equal(listening.sent.length, 0);
});

test("an admin socket's room messages: the table", () => {
  const { feed, registry, refused, watched } = make();
  for (const t of ["join", "create", "resume", "start", "leave", "X", "XC", "O", "snap"])
    assert.ok(feed.handles(t), t);
  for (const t of ["home", "I", "admin", "toString"]) assert.ok(!feed.handles(t), t);
  const ws = sock({ admin: true });
  feed.handle(ws, { t: "create" });
  feed.handle(ws, { t: "resume" });
  feed.handle(ws, { t: "join", room: "nope", watch: true, rules: "abcd1234" });
  assert.deepEqual(refused, ["refused.admin", "refused.admin", "refused.admin"]);
  registry.set("R2", room("R2", { players: [sock({ nick: "zed" }), null], seatNick: [null, "old"] }));
  feed.handle(ws, { t: "join", room: "r2", watch: true, rules: "other" });
  assert.equal(refused.at(-1), "refused.rules");
  feed.handle(ws, { t: "join", room: "r2", watch: true, rules: "abcd1234" });
  assert.deepEqual(watched, [["running", "R2"]]);
  assert.deepEqual(ws.sent.at(-1), { t: "names", names: ["zed", null] });
  feed.handle(ws, { t: "join", room: "r2", watch: true, rules: "abcd1234" });   // already in a room
  assert.equal(watched.length, 1);
});

test("sendNames reaches the admin watchers only", () => {
  const { feed } = make();
  const adm = sock({ admin: true });
  const page = sock();
  const r = room("R3", { players: [sock({ nick: "p" }), null], watch: [adm, page] });
  feed.sendNames(r);
  assert.deepEqual(adm.sent, [{ t: "names", names: ["p", null] }]);
  assert.equal(page.sent.length, 0);
});

// ---- the real MessageRouter: the admin table is for admin sockets ----
const routerOf = (feed, log) => {
  const reached = [];
  const router = new MessageRouter({ admin: feed, idMax: 32, before: {}, guard: () => false,
                                     table: { create: (ws, m) => reached.push(["create", m.t]) }, ...(log ? { log } : {}) });
  return { router, reached };
};
const tick = () => new Promise((r) => setImmediate(r));
const msg = (o) => Buffer.from(JSON.stringify(o));

test("router: an admin message type is ignored on a non-admin socket (adminPlayers is dropped)", async () => {
  const players = [];
  const { feed } = make({ more: { adminPlayers: (ws) => players.push(ws) } });
  const { router, reached } = routerOf(feed);
  const player = sock(), adm = sock();
  router.onMessage(adm, msg(login("tok-owner")));
  await tick();
  assert.equal(adm.admin, true);
  router.onMessage(player, msg({ t: "adminPlayers" }));
  assert.deepEqual(players, [], "a non-admin socket never reaches adminPlayers");
  assert.deepEqual(player.sent, []);
  router.onMessage(adm, msg({ t: "adminPlayers" }));
  assert.deepEqual(players, [adm]);
  // create: refused.admin for the admin socket, the player's own way for a player
  const { feed: f2, refused } = make();
  const r2 = routerOf(f2);
  const a2 = sock();
  r2.router.onMessage(a2, msg(login("tok-owner")));
  await tick();
  for (const c of [player, a2]) r2.router.onMessage(c, msg({ t: "create", room: "T12X", id: "cid-t12" }));
  assert.deepEqual(refused, ["refused.admin"]);
  assert.deepEqual(r2.reached, [["create", "create"]]);
});

test("router: a login that rejects is caught and logged, never an unhandled rejection", async () => {
  const logged = [];
  const feed = { onAdmin: () => Promise.reject(new Error("tok-secret")), handles: () => false };
  const router = new MessageRouter({ admin: feed, idMax: 32, before: {}, guard: () => false, table: {},
                                     log: (...a) => logged.push(a.join(" ")) });
  let unhandled = 0;
  const onU = () => { unhandled++; };
  process.on("unhandledRejection", onU);
  router.onMessage(sock(), msg(login("tok-secret")));
  await tick(); await tick();
  process.off("unhandledRejection", onU);
  assert.equal(unhandled, 0);
  assert.equal(logged.length, 1);
  assert.ok(!logged[0].includes("tok-secret"), "the token is never logged");
});

// final fix wave T2: a verify that never settles is given up after
// ADMIN_VERIFY_MS: the socket is not left busy, the answer is "wait" (not a
// wrong token: the guard does not count it), a late verdict changes nothing,
// and the next login goes through
test("a verify that never settles times out: not busy, 'wait', not counted; the next login works", async () => {
  const guard = spyGuard();
  const auth = authOf();
  auth.hold = true;
  const { feed, clock } = make({ guard, auth });
  const timers = [];
  clock.setTimeout = (fn, ms) => { timers.push({ fn, ms, on: true }); return timers.length; };
  clock.clearTimeout = (i) => { if (timers[i - 1]) timers[i - 1].on = false; };
  const ws = sock({ addr: "1.2.3.4" });
  const p = feed.onAdmin(ws, login("tok-owner"));
  assert.equal(ws.adminBusy, true);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, N.ADMIN_VERIFY_MS);
  timers[0].fn();
  await p;
  assert.equal(ws.adminBusy, false);
  assert.deepEqual(ws.sent, [{ t: "admin", ok: false, why: "wait" }]);
  assert.deepEqual(guard.fails, []);
  assert.ok(!ws.admin);
  auth.release();                     // the hung check answers late: nothing happens
  await new Promise((r) => setImmediate(r));
  assert.ok(!ws.admin);
  assert.equal(ws.sent.length, 1);
  auth.hold = false;
  await feed.onAdmin(ws, login("tok-owner"));
  assert.equal(ws.admin, true);
  assert.equal(timers.filter((t) => t.on).length, 0, "the timer of a settled check is cleared");
});

test("ADMIN_VERIFY_MS is a positive number in relay-numbers", () => {
  assert.ok(Number.isInteger(N.ADMIN_VERIFY_MS) && N.ADMIN_VERIFY_MS > 0);
});
