// ban-book.test.mjs — players-admin Task 8: BanBook keeps the owner's bans
// (a player, an address, or both; 1 day, 7 days or forever). Every write goes
// through the RecordQueue as kind "account"; a lifted ban stays on record.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { BanBook } = require("../server/players/ban-book.cjs");
const { memoryBanRecord } = require("../server/players/ban-record.cjs");
const { RecordQueue } = require("../server/players/record-queue.cjs");
const N = require("../src/config/relay-numbers.cjs");

const DAY = 86400000;

function bookOf({ start = 1000, record = memoryBanRecord() } = {}) {
  const c = { now: start };
  const clock = { now: () => c.now };
  const added = [];
  const queue = { add: (key, doc) => added.push([key, structuredClone(doc)]) };
  let n = 0;
  const book = new BanBook({ record, queue, clock, ids: () => "b" + ++n });
  return { book, c, added, record };
}

test("relay numbers carry BAN_DAYS [1, 7, 0] (0 = forever) and a day's ms", () => {
  assert.deepEqual([...N.BAN_DAYS], [1, 7, 0]);
  assert.ok(Object.isFrozen(N.BAN_DAYS));
  assert.equal(N.BAN_DAY_MS, DAY);
});

test("add: a 1-day ban of a pid bites, then stops after 86400000 + 1 ms", () => {
  const { book, c } = bookOf();
  const ban = book.add({ pid: "g-abc", ip: null, days: 1 });
  assert.deepEqual(ban, { id: "b1", pid: "g-abc", ip: null, until: 1000 + DAY, at: 1000 });
  assert.equal(book.activeFor({ pid: "g-abc", ip: "9.9.9.9" }).id, "b1");
  assert.equal(book.activeFor({ pid: "g-other", ip: "9.9.9.9" }), null);
  c.now = 1000 + DAY - 1;
  assert.ok(book.activeFor({ pid: "g-abc", ip: null }));
  c.now = 1000 + DAY + 1;
  assert.equal(book.activeFor({ pid: "g-abc", ip: null }), null);
});

test("add: a 7-day ban; 0 days is forever (until null)", () => {
  const { book, c } = bookOf();
  assert.equal(book.add({ pid: "u1", ip: null, days: 7 }).until, 1000 + 7 * DAY);
  const forever = book.add({ pid: "u2", ip: null, days: 0 });
  assert.equal(forever.until, null);
  c.now = 1000 + 1000 * DAY;
  assert.equal(book.activeFor({ pid: "u2", ip: null }).id, forever.id);
  assert.equal(book.activeFor({ pid: "u1", ip: null }), null);
});

test("a player + IP ban bites on either the pid or the address", () => {
  const { book } = bookOf();
  book.add({ pid: "u1", ip: "1.2.3.4", days: 0 });
  assert.ok(book.activeFor({ pid: "u1", ip: "5.5.5.5" }));
  assert.ok(book.activeFor({ pid: "g-new", ip: "1.2.3.4" }));
  assert.ok(book.activeFor({ pid: null, ip: "1.2.3.4" }));
  assert.equal(book.activeFor({ pid: "g-new", ip: "5.5.5.5" }), null);
});

test("a null field never matches a missing one (a pid-only ban, a socket without addr)", () => {
  const { book } = bookOf();
  book.add({ pid: "u1", ip: null, days: 0 });
  book.add({ pid: null, ip: "1.2.3.4", days: 0 });
  assert.equal(book.activeFor({ pid: null, ip: null }), null);
  assert.equal(book.activeFor({ pid: undefined, ip: undefined }), null);
  assert.equal(book.activeFor({ pid: "g-x", ip: "" }), null);
});

test("add throws on days outside BAN_DAYS and when both pid and ip are null", () => {
  const { book, added } = bookOf();
  for (const days of [2, -1, 1.5, "1", null, undefined]) {
    assert.throws(() => book.add({ pid: "u1", ip: null, days }), /days/);
  }
  assert.throws(() => book.add({ pid: null, ip: null, days: 1 }), /pid or ip/);
  assert.throws(() => book.add({ pid: 5, ip: null, days: 1 }), /pid/);
  assert.throws(() => book.add({ pid: null, ip: {}, days: 1 }), /ip/);
  assert.deepEqual(added, []);
  assert.deepEqual(book.list(), []);
});

test("every write goes to the queue (never the record): add and lift", async () => {
  const { book, added, record } = bookOf();
  const ban = book.add({ pid: "u1", ip: "1.2.3.4", days: 1 });
  assert.deepEqual(added, [["b1", ban]]);
  const lifted = book.lift("b1");
  assert.deepEqual(added[1], ["b1", lifted]);
  assert.deepEqual(await record.readAll(), []);
});

test("lift keeps the record with lifted set; a lifted ban does not bite", () => {
  const { book, c } = bookOf();
  book.add({ pid: "u1", ip: null, days: 0 });
  c.now = 5000;
  const lifted = book.lift("b1");
  assert.deepEqual(lifted, { id: "b1", pid: "u1", ip: null, until: null, at: 1000, lifted: 5000 });
  assert.equal(book.activeFor({ pid: "u1", ip: null }), null);
  assert.deepEqual(book.list(), [lifted]);
});

test("lift: an unknown id is null; a lifted ban keeps its first lifted time and is not written again", () => {
  const { book, c, added } = bookOf();
  assert.equal(book.lift("nope"), null);
  book.add({ pid: "u1", ip: null, days: 1 });
  c.now = 2000; book.lift("b1");
  c.now = 3000;
  assert.equal(book.lift("b1").lifted, 2000);
  assert.equal(added.length, 2);
});

test("list: newest first; copies, so a caller cannot change the book", () => {
  const { book, c } = bookOf();
  book.add({ pid: "u1", ip: null, days: 1 });
  c.now = 2000; book.add({ pid: "u2", ip: null, days: 1 });
  c.now = 3000; book.add({ pid: "u3", ip: null, days: 1 });
  const l = book.list();
  assert.deepEqual(l.map((b) => b.id), ["b3", "b2", "b1"]);
  l[0].pid = "x";
  assert.equal(book.list()[0].pid, "u3");
});

test("load reads the record once; an expired one stays listed but does not bite", async () => {
  const record = memoryBanRecord();
  await record.put({ id: "old", pid: "u1", ip: null, until: 500, at: 100 });
  await record.put({ id: "live", pid: null, ip: "1.2.3.4", until: null, at: 200 });
  const { book } = bookOf({ record });
  await book.load();
  assert.deepEqual(book.list().map((b) => b.id), ["live", "old"]);
  assert.equal(book.activeFor({ pid: "u1", ip: null }), null);
  assert.equal(book.activeFor({ pid: null, ip: "1.2.3.4" }).id, "live");
});

test("with a real RecordQueue the ban writes book 'account' and reach the record", async () => {
  const record = memoryBanRecord();
  const kinds = [];
  const budget = { take: (n, kind) => { kinds.push(kind); return true; }, refund() {} };
  const queue = new RecordQueue({ write: (id, ban) => record.put(ban), budget, kindOf: () => "account",
                                  flushMs: 1000, clock: { setTimeout() {}, clearTimeout() {} }, log() {} });
  const book = new BanBook({ record, queue, clock: { now: () => 1000 }, ids: () => "b1" });
  book.add({ pid: "u1", ip: null, days: 7 });
  await queue.flush();
  assert.deepEqual(kinds, ["account"]);
  assert.equal((await record.readAll())[0].id, "b1");
});

test("list() fits playerExports' bans section", async () => {
  const { playerExports } = require("../server/players/player-exports.cjs");
  const { book } = bookOf();
  book.add({ pid: "u1", ip: null, days: 1 });
  const ex = playerExports({ directory: { rows: () => [] }, bans: book, visits: { since: async () => ({ items: [], next: null }) } });
  const page = await ex.bans({});
  assert.deepEqual(page.items.map(([k]) => k), ["b1"]);
  assert.equal(page.items[0][1].pid, "u1");
});
