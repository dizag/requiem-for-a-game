// admin-guard.test.mjs — final fix wave I3: the admin login's wrong
// passwords count per client address (ws.addr: X-Forwarded-For's first hop
// behind nginx) and for all clients together, across sockets. Past
// ADMIN_FAIL_FREE a client waits (doubling, capped); ADMIN_GLOBAL_PER_MIN
// from everyone lock the login for all. AdminFeed answers why:"wait" while
// blocked — the right password included. Without a guard AdminFeed is as
// before (its per-socket wait and close: admin-feed.test.mjs).
// players-admin Task 2: the login is a token through the auth port (a
// FakeAuth table); a wrong token counts as a wrong password did.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { AdminGuard } = require("../server/admin/admin-guard.cjs");
const { AdminFeed } = require("../server/admin/admin-feed.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const N = require("../src/config/relay-numbers.cjs");
const { AdminIdentity } = require("../server/admin/admin-identity.cjs");
const { FakeAuth } = require("../server/auth/fake-auth.cjs");
const TOKEN = "tok-owner";   // the owner's token in the FakeAuth table
const AUTH = new FakeAuth({ [TOKEN]: { uid: "u1", verified: true, email: "owner@example.test", emailVerified: true } });

const clockAt = (t0 = 100000) => {
  let t = t0;
  return { now: () => t, add: (ms) => { t += ms; }, setTimeout: () => 0, clearTimeout: () => {},
           setInterval: () => 0, clearInterval: () => {} };
};
const guardOf = (clock, o = {}) => new AdminGuard({ clock, freeTries: 2, backoffMs: 1000, backoffMaxMs: 8000,
                                                     globalPerMin: 10, globalLockMs: 60000, forgetMs: 3600000, ...o });
const sock = (addr) => {
  const s = { addr, room: null, idx: -1, readyState: 1, sent: [], closed: 0 };
  s.send = (m) => s.sent.push(JSON.parse(m));
  s.close = () => { s.closed++; s.readyState = 3; };
  return s;
};
const feedOf = (clock, guard) => new AdminFeed({
  auth: AUTH, identity: new AdminIdentity({ email: "owner@example.test" }), waitMs: 2000, tries: 5, listMs: 1000, relayNums: {}, std: "abcd1234",
  registry: new RoomRegistry({ endedMs: 0, clock }), records: { ownedRec: () => null },
  queries: new SeatQueries(), roomWake: {}, refuseC: () => {}, clients: () => [], clock,
  ...(guard ? { guard } : {}) });
const tryOnce = async (feed, addr, token) => { const ws = sock(addr); await feed.onAdmin(ws, { t: "admin", token }); return ws; };

test("the numbers are relay numbers", () => {
  for (const k of ["ADMIN_FAIL_FREE", "ADMIN_BACKOFF_MS", "ADMIN_BACKOFF_MAX_MS", "ADMIN_GLOBAL_PER_MIN",
                   "ADMIN_GLOBAL_LOCK_MS", "ADMIN_FORGET_MS"]) assert.ok(Number.isInteger(N[k]) && N[k] > 0, k);
  assert.ok(N.ADMIN_BACKOFF_MAX_MS >= N.ADMIN_BACKOFF_MS);
});

test("guard: free tries, then a doubling wait up to the cap; a right one clears it", () => {
  const c = clockAt(), g = guardOf(c);
  g.fail("a"); assert.equal(g.blocked("a"), false);
  g.fail("a"); assert.equal(g.blocked("a"), true);       // 2nd: waits 1000
  c.add(1000); assert.equal(g.blocked("a"), false);
  g.fail("a"); c.add(1999); assert.equal(g.blocked("a"), true);   // 3rd: 2000
  c.add(1); assert.equal(g.blocked("a"), false);
  for (let i = 0; i < 5; i++) g.fail("a");
  c.add(7999); assert.equal(g.blocked("a"), true);       // capped at 8000
  c.add(1); assert.equal(g.blocked("a"), false);
  assert.equal(g.blocked("b"), false, "another client is not blocked");
  g.ok("a"); g.fail("a"); assert.equal(g.blocked("a"), false, "cleared: free tries again");
});

test("guard: globalPerMin wrong ones a minute lock everyone; a client's count is forgotten", () => {
  const c = clockAt(), g = guardOf(c);
  for (let i = 0; i < 10; i++) g.fail("k" + i);
  assert.equal(g.blocked("fresh"), true);
  c.add(60000); assert.equal(g.blocked("fresh"), false);
  const c2 = clockAt(), g2 = guardOf(c2);
  g2.fail("x"); c2.add(3600000); g2.fail("x");
  assert.equal(g2.blocked("x"), true);
  const c3 = clockAt(), g3 = guardOf(c3);
  g3.fail("y"); c3.add(3600000 + 60000); g3.blocked("y");   // the sweep forgets y
  g3.fail("y"); assert.equal(g3.blocked("y"), false);
  assert.equal(g3.byKey.size, 1);
});

test("feed: reconnecting sockets of one address hear wait once it is backed off", async () => {
  const c = clockAt(), feed = feedOf(c, guardOf(c));
  assert.equal((await tryOnce(feed, "6.6.6.6", "x")).sent[0].why, "bad");
  assert.equal((await tryOnce(feed, "6.6.6.6", "y")).sent[0].why, "bad");
  const ws = await tryOnce(feed, "6.6.6.6", TOKEN);               // a new socket, the right password
  assert.deepEqual(ws.sent[0], { t: "admin", ok: false, why: "wait" });
  assert.ok(!ws.admin);
  const other = await tryOnce(feed, "7.7.7.7", TOKEN);
  assert.equal(other.sent[0].ok, true, "another address logs in");
  c.add(1000);
  assert.equal((await tryOnce(feed, "6.6.6.6", TOKEN)).sent[0].ok, true, "after the wait the right one works");
  assert.equal((await tryOnce(feed, "6.6.6.6", "z")).sent[0].why, "bad", "and it cleared the count");
});

test("feed: the global lock refuses everyone, the right password included", async () => {
  const c = clockAt(), feed = feedOf(c, guardOf(c, { freeTries: 100 }));
  for (let i = 0; i < 10; i++) await tryOnce(feed, "10.0.0." + i, "nope");
  assert.equal((await tryOnce(feed, "5.5.5.5", TOKEN)).sent[0].why, "wait");
  c.add(60000);
  assert.equal((await tryOnce(feed, "5.5.5.5", TOKEN)).sent[0].ok, true);
});

test("feed without a guard: a new socket is not held by another's wrong ones (as before)", async () => {
  const c = clockAt(), feed = feedOf(c, null);
  for (let i = 0; i < 6; i++) await tryOnce(feed, "6.6.6.6", "x");
  assert.equal((await tryOnce(feed, "6.6.6.6", TOKEN)).sent[0].ok, true);
});
