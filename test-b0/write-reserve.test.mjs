// write-reserve.test.mjs — final fix wave I1(b) and M4. The daily WriteBudget
// keeps FS_ACCOUNT_RESERVE_PCT % of its writes for account docs: guest docs
// (a "g-" player, a square or a record a guest owns, an unowned one) stop at
// the rest, accounts may use it all. The Firestore adapter writes account
// docs first and books each batch as account (any account doc in it) or
// guest. M4: a batch whose commit fails gives its writes back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { WriteBudget } = require("../server/store/write-budget.cjs");
const { openFirestoreStore } = require("../server/store/firestore-store.cjs");
const { isAccountRef } = require("../server/store/firestore-layout.cjs");
const N = require("../src/config/relay-numbers.cjs");

const DAY = 86400000;
const budgetOf = (max, reservePct, logs = [], t = { now: DAY }) =>
  new WriteBudget({ max, warnPct: 100, reservePct, clock: { now: () => t.now }, log: (m) => logs.push(m) });

test("the reserve is a relay number", () => {
  assert.ok(Number.isInteger(N.FS_ACCOUNT_RESERVE_PCT));
  assert.ok(N.FS_ACCOUNT_RESERVE_PCT > 0 && N.FS_ACCOUNT_RESERVE_PCT < 100);
});

test("budget: guest writes stop at max minus the reserve; account writes may use it all", () => {
  const b = budgetOf(100, 25);
  assert.equal(b.take(75, "guest"), true);
  assert.equal(b.take(1, "guest"), false);
  assert.equal(b.take(25, "account"), true);
  assert.equal(b.take(1, "account"), false);
});

test("budget: account writes count against the total, so the reserve always stays", () => {
  const b = budgetOf(100, 25);
  assert.equal(b.take(70, "account"), true);
  assert.equal(b.take(6, "guest"), false);
  assert.equal(b.take(5, "guest"), true);
  assert.equal(b.take(1, "guest"), false);
  assert.equal(b.take(25, "account"), true);
});

test("budget: take(n) with no kind is an account take (as before); a new UTC day starts again", () => {
  const t = { now: DAY };
  const b = budgetOf(10, 50, [], t);
  assert.equal(b.take(5, "guest"), true);
  assert.equal(b.take(1, "guest"), false);
  assert.equal(b.take(5), true);
  t.now += DAY;
  assert.equal(b.take(5, "guest"), true);
});

test("budget: refund gives a failed batch's writes back (the same day only)", () => {
  const t = { now: DAY };
  const b = budgetOf(10, 50, [], t);
  assert.equal(b.take(5, "guest"), true);
  b.refund(5, "guest");
  assert.equal(b.take(5, "guest"), true);
  t.now += DAY;
  b.refund(5, "guest");              // yesterday's: nothing to give back
  assert.equal(b.take(5, "guest"), true);
  assert.equal(b.take(1, "guest"), false);
});

test("layout: an account ref is a non-guest player or what a non-guest owns", () => {
  const data = { squares: { "1,1": { x: 1, y: 1, owner: "uid1" }, "2,2": { x: 2, y: 2, owner: "g-a" },
                            "3,3": { x: 3, y: 3, owner: null } },
                 records: { A: { code: "A", cid: "uid1" }, B: { code: "B", cid: "g-a" } } };
  const r = (col, id) => ({ col, id, key: col + "/" + id });
  assert.equal(isAccountRef(data, r("players", "uid1")), true);
  assert.equal(isAccountRef(data, r("players", "g-a")), false);
  assert.equal(isAccountRef(data, r("squares", "1,1")), true);
  assert.equal(isAccountRef(data, r("squares", "2,2")), false);
  assert.equal(isAccountRef(data, r("squares", "3,3")), false);
  assert.equal(isAccountRef(data, r("squares", "9,9")), false);
  assert.equal(isAccountRef(data, r("records", "A")), true);
  assert.equal(isAccountRef(data, r("records", "B")), false);
});

// a fake Firestore: batches are recorded; failNext fails the next commit
function fakeDb() {
  const db = { committed: [], failNext: false };
  db.collection = (col) => ({ doc: (id) => ({ col, id }) });
  db.batch = () => {
    const ops = [];
    return { set(ref) { ops.push(ref.col + "/" + ref.id); }, delete(ref) { ops.push(ref.col + "/" + ref.id); },
             async commit() {
               if (db.failNext) { db.failNext = false; throw new Error("4 DEADLINE_EXCEEDED"); }
               db.committed.push(ops);
             } };
  };
  return db;
}
const storeOf = (db, budget) => openFirestoreStore({
  db, documentId: () => "__name__", flushMs: 1000, ledgerKeep: 10, historyKeep: 10, achievementsKeep: 10,
  exportMax: 100, clock: { now: () => DAY, setTimeout: () => null, clearTimeout: () => {} },
  pageSize: 100, batchMax: 2, budget, log: () => {} });

test("store: with the guest share spent, account docs are still written", async () => {
  const db = fakeDb();
  const budget = budgetOf(4, 50);            // guests: 2 writes, accounts: 4
  const s = storeOf(db, budget);
  await s.putKnown("g-1", ["1,1"]);
  await s.putKnown("g-2", ["1,1"]);
  await s.putKnown("g-3", ["1,1"]);
  await s.putKnown("uid1", ["1,1"]);
  await s.flush().catch(() => {});
  const written = db.committed.flat();
  assert.equal(written[0], "players/uid1", "account docs go first");
  assert.ok(written.includes("players/uid1"));
  assert.equal(written.filter((k) => k.startsWith("players/g-")).length, 1);
  // the guests stay dirty; more guest docs are refused, an account doc is not
  await s.putKnown("uid2", ["1,1"]);
  await s.flush().catch(() => {});
  assert.ok(db.committed.flat().includes("players/uid2"));
});

test("store: a commit that fails gives its writes back (M4)", async () => {
  const db = fakeDb();
  const budget = budgetOf(2, 50);
  const s = storeOf(db, budget);
  db.failNext = true;
  await assert.rejects(s.commit([{ k: "known", pid: "uid1", cells: ["1,1"] },
                                 { k: "known", pid: "uid2", cells: ["1,1"] }]));
  // the failed batch did not spend the day: both docs fit again
  await s.commit([{ k: "known", pid: "uid1", cells: ["1,1"] }, { k: "known", pid: "uid2", cells: ["1,1"] }]);
  assert.deepEqual(db.committed.flat().sort(), ["players/uid1", "players/uid2"]);
});
