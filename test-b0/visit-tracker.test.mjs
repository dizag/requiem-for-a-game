// visit-tracker.test.mjs — players-admin Task 9: VisitTracker, one visit per
// player tab (Review Focus 2): two tabs are two visits, a reconnect within
// VISIT_GRACE_MS stays one, a guest's login ends the guest visit at the login
// time, the relay's stop ends every open visit at now, a visit is written
// once; the place comes from the GeoPort; the guest reserve (Review Focus 3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const N = require("../src/config/relay-numbers.cjs");
const { VisitTracker } = require("../server/players/visit-tracker.cjs");
const { RecordQueue } = require("../server/players/record-queue.cjs");
const { WriteBudget } = require("../server/store/write-budget.cjs");
const { memoryVisitRecord } = require("../server/players/visit-record.cjs");
const { visitId } = require("../server/players/visit-keys.cjs");
const { FakeGeo } = require("../server/geo/fake-geo.cjs");
const { NoGeo } = require("../server/geo/no-geo.cjs");

const GRACE = 60000;

function fakeClock(start = 1000) {
  const c = { t: start, timers: new Map(), seq: 0 };
  c.now = () => c.t;
  c.setTimeout = (fn, ms) => { const id = ++c.seq; c.timers.set(id, { fn, at: c.t + ms }); return id; };
  c.clearTimeout = (id) => { c.timers.delete(id); };
  c.advance = (ms) => {
    c.t += ms;
    for (const [id, tm] of [...c.timers]) if (tm.at <= c.t) { c.timers.delete(id); tm.fn(); }
  };
  return c;
}

// a queue that only records what it was given, and a directory that counts visitEnded
function fakeQueue() { const added = []; return { added, add: (key, doc) => added.push([key, doc]) }; }
function fakeDirectory(nicks = {}) {
  const ended = [];
  return { ended, nickOf: (pid) => nicks[pid] || "", visitEnded: (v) => ended.push(v) };
}
function trackerOf({ geo = FakeGeo({ "1.2.3.4": { country: "BG", city: "Sofia" } }), nicks } = {}) {
  const clock = fakeClock();
  const queue = fakeQueue();
  const directory = fakeDirectory(nicks);
  const tracker = new VisitTracker({ geo, directory, queue, clock, graceMs: GRACE });
  return { clock, queue, directory, tracker };
}
const sock = (cid, tab, kind = "guest", addr = "1.2.3.4") => ({ cid, tab, kind, addr });

test("relay numbers carry VISIT_GRACE_MS 60000 and PLAYERS_FLUSH_MS 60000", () => {
  assert.equal(N.VISIT_GRACE_MS, 60000);
  assert.equal(N.PLAYERS_FLUSH_MS, 60000);
});

test("one tab: enter then close; after the grace the visit ends at the close, written once", () => {
  const { clock, queue, directory, tracker } = trackerOf({ nicks: { g1: "Ann" } });
  const ws = sock("g1", "tabA");
  tracker.enter(ws);
  assert.equal(ws.visitKey, "g1|tabA");
  clock.advance(5000);
  tracker.leave(ws, "close");
  assert.equal(queue.added.length, 0, "nothing is written during the grace");
  clock.advance(GRACE);
  assert.equal(queue.added.length, 1);
  const [key, v] = queue.added[0];
  assert.equal(key, visitId(v));
  assert.deepEqual({ ...v }, { pid: "g1", kind: "guest", nick: "Ann", ip: "1.2.3.4", country: "BG", city: "Sofia",
                               start: 1000, end: 6000, ms: 5000, tab: "tabA" });
  assert.equal(directory.ended.length, 1);
  assert.equal(directory.ended[0].ms, 5000);
  clock.advance(GRACE * 3);
  assert.equal(queue.added.length, 1, "a visit is written exactly once");
});

test("two tabs of one player give two visits", () => {
  const { clock, queue, tracker } = trackerOf();
  const a = sock("g1", "tabA"), b = sock("g1", "tabB");
  tracker.enter(a); tracker.enter(b);
  assert.equal(tracker.live().length, 2);
  tracker.leave(a, "close"); tracker.leave(b, "close");
  clock.advance(GRACE);
  assert.equal(queue.added.length, 2);
  assert.notEqual(queue.added[0][0], queue.added[1][0]);
  assert.deepEqual(queue.added.map(([, v]) => v.tab).sort(), ["tabA", "tabB"]);
});

test("a reconnect of the same tab within VISIT_GRACE_MS stays one visit", () => {
  const { clock, queue, tracker } = trackerOf();
  const first = sock("g1", "tabA");
  tracker.enter(first);
  clock.advance(1000);
  tracker.leave(first, "close");
  clock.advance(GRACE - 1);
  const again = sock("g1", "tabA");
  tracker.enter(again);
  clock.advance(GRACE * 2);
  assert.equal(queue.added.length, 0, "the grace timer was cancelled");
  clock.advance(500);
  tracker.leave(again, "close");
  clock.advance(GRACE);
  assert.equal(queue.added.length, 1);
  const v = queue.added[0][1];
  assert.equal(v.start, 1000);
  assert.equal(v.end, 1000 + 1000 + (GRACE - 1) + GRACE * 2 + 500);
});

test("a reconnect after the grace is a new visit", () => {
  const { clock, queue, tracker } = trackerOf();
  const first = sock("g1", "tabA");
  tracker.enter(first); tracker.leave(first, "close");
  clock.advance(GRACE);
  assert.equal(queue.added.length, 1);
  tracker.enter(sock("g1", "tabA"));
  assert.equal(tracker.live().length, 1);
  assert.equal(tracker.live()[0].start, 1000 + GRACE);
});

test("two sockets of one tab: the visit stays open until the last one leaves", () => {
  const { clock, queue, tracker } = trackerOf();
  const a = sock("g1", "tabA"), b = sock("g1", "tabA");
  tracker.enter(a); tracker.enter(b);
  assert.equal(tracker.live().length, 1);
  tracker.leave(a, "close");
  clock.advance(GRACE * 2);
  assert.equal(queue.added.length, 0);
  tracker.leave(b, "close");
  clock.advance(GRACE);
  assert.equal(queue.added.length, 1);
});

test("a guest who logs in: the guest visit ends at the login time, an account visit starts", () => {
  const { clock, queue, tracker } = trackerOf();
  const ws = sock("g1", "tabA");
  tracker.enter(ws);
  clock.advance(7000);
  ws.cid = "u1"; ws.kind = "account";          // AccountDesk.take, then "accountTaken"
  tracker.enter(ws);
  assert.equal(queue.added.length, 1, "the guest visit is written at once, no grace");
  const guest = queue.added[0][1];
  assert.equal(guest.pid, "g1"); assert.equal(guest.kind, "guest");
  assert.equal(guest.end, 8000); assert.equal(guest.ms, 7000);
  assert.deepEqual(tracker.live().map((v) => [v.pid, v.kind, v.start]), [["u1", "account", 8000]]);
  assert.equal(ws.visitKey, "u1|tabA");
});

test("a logout ends the visit now (switch) and clears the socket's key", () => {
  const { clock, queue, tracker } = trackerOf();
  const ws = sock("u1", "tabA", "account");
  tracker.enter(ws);
  clock.advance(3000);
  tracker.leave(ws, "switch");
  assert.equal(queue.added.length, 1);
  assert.equal(queue.added[0][1].end, 4000);
  assert.equal(ws.visitKey, undefined);
  tracker.leave(ws, "close");                 // its later close: nothing more
  clock.advance(GRACE);
  assert.equal(queue.added.length, 1);
});

test("re-authentication with an unchanged visitKey opens no second visit", () => {
  const { clock, queue, directory, tracker } = trackerOf();
  const ws = sock("u1", "tabA", "account");
  tracker.enter(ws);
  tracker.enter(ws);                          // "identified" then "accountTaken" for the same uid and tab
  tracker.enter(ws);
  assert.equal(tracker.live().length, 1);
  tracker.leave(ws, "close");
  clock.advance(GRACE);
  assert.equal(queue.added.length, 1);
  assert.equal(directory.ended.length, 1);
});

test("stop() ends every open and grace visit with end = now", () => {
  const { clock, queue, tracker } = trackerOf();
  const a = sock("g1", "tabA"), b = sock("u2", "tabB", "account");
  tracker.enter(a); tracker.enter(b);
  clock.advance(2000);
  tracker.leave(a, "close");                  // a is in its grace
  clock.advance(1000);
  tracker.stop();
  assert.equal(queue.added.length, 2);
  for (const [, v] of queue.added) assert.equal(v.end, 4000);
  assert.equal(tracker.live().length, 0);
  clock.advance(GRACE);
  assert.equal(queue.added.length, 2, "the grace timer was cleared");
});

test("admin and side sockets, and sockets with no cid, are never tracked", () => {
  const { tracker } = trackerOf();
  tracker.enter({ ...sock("g1", "tabA"), admin: true });
  tracker.enter({ ...sock("g1", "tabB"), side: true });
  tracker.enter(sock(undefined, "tabC"));
  tracker.enter(sock("g1", undefined));
  assert.deepEqual(tracker.live(), []);
});

test("the place comes from the GeoPort; no geo gives empty strings; the ip is kept in full", () => {
  const geo = FakeGeo({ "1.2.3.4": { country: "BG", city: "Sofia" } });
  const one = trackerOf({ geo });
  one.tracker.enter(sock("g1", "t", "guest", "1.2.3.4"));
  one.tracker.enter(sock("g2", "t", "guest", "9.9.9.9"));
  const live = one.tracker.live();
  assert.deepEqual(live.map((v) => [v.ip, v.country, v.city]), [["1.2.3.4", "BG", "Sofia"], ["9.9.9.9", "", ""]]);
  const none = trackerOf({ geo: NoGeo });
  none.tracker.enter(sock("g1", "t"));
  assert.deepEqual([none.tracker.live()[0].country, none.tracker.live()[0].city], ["", ""]);
});

test("live() lists only visits with a socket: {pid, nick, kind, ip, country, city, start}", () => {
  const { tracker } = trackerOf({ nicks: { g1: "Ann" } });
  const a = sock("g1", "tabA");
  tracker.enter(a);
  assert.deepEqual(tracker.live(), [{ pid: "g1", nick: "Ann", kind: "guest", ip: "1.2.3.4", country: "BG",
                                      city: "Sofia", start: 1000 }]);
  tracker.leave(a, "close");
  assert.deepEqual(tracker.live(), []);
});

test("the tracker logs nothing (no ip in any log line)", async () => {
  const src = await import("node:fs").then((fs) => fs.readFileSync(new URL("../server/players/visit-tracker.cjs", import.meta.url), "utf8"));
  assert.doesNotMatch(src, /\blog\s*\(|console\./);
});

// Review Focus 3 with the real queue and budget: at the guest cap a guest visit is
// dropped, an account visit is still written
test("at the guest cap a guest visit is dropped while an account visit is written", async () => {
  const clock = fakeClock();
  const budget = new WriteBudget({ max: 4, warnPct: 100, reservePct: 50, clock, log: () => {} });
  assert.equal(budget.take(2, "guest"), true);            // the guest cap (2) is reached
  const record = memoryVisitRecord();
  const queue = new RecordQueue({ write: (id, v) => record.append(v), budget,
                                  kindOf: (v) => (v.kind === "account" ? "account" : "guest"),
                                  flushMs: N.PLAYERS_FLUSH_MS, clock, log: () => {} });
  const tracker = new VisitTracker({ geo: NoGeo, directory: fakeDirectory(), queue, clock, graceMs: GRACE });
  const g = sock("g1", "tabA"), u = sock("u1", "tabB", "account");
  tracker.enter(g); tracker.enter(u);
  tracker.leave(g, "switch"); tracker.leave(u, "switch");
  await queue.flush();
  assert.equal(queue.dropped, 1);
  const { items } = await record.since(0, null, 10);
  assert.deepEqual(items.map((v) => v.pid), ["u1"]);
});
