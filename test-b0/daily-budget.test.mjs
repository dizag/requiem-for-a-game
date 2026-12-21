// daily-budget.test.mjs — players-admin Task 4: the one daily Firestore write
// budget (dailyBudget) with the config's FS_* caps, shared by the world store
// (openStore takes it) and the player records.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fakeFirestore, DOC_ID } from "./helpers/fake-firestore.mjs";

const require = createRequire(import.meta.url);
const { dailyBudget } = require("../server/store/daily-budget.cjs");
const { WriteBudget } = require("../server/store/write-budget.cjs");
const { openStore } = require("../relay-store.cjs");
const N = require("../src/config/relay-numbers.cjs");

const DAY = 86400000;
const clock = { now: () => DAY, setTimeout: () => null, clearTimeout: () => {} };

test("dailyBudget: the same caps the store had (FS_DAILY_WRITES, warn, account reserve)", () => {
  const b = dailyBudget({ clock, log: () => {} });
  assert.ok(b instanceof WriteBudget);
  const old = new WriteBudget({ max: N.FS_DAILY_WRITES, warnPct: N.FS_WARN_PCT,
                                reservePct: N.FS_ACCOUNT_RESERVE_PCT, clock, log: () => {} });
  assert.equal(b.max, old.max);
  assert.equal(b.warnAt, old.warnAt);
  assert.deepEqual(b.capOf, old.capOf);
});

test("openStore: a passed budget is the one the Firestore store books on", async () => {
  const budget = dailyBudget({ clock, log: () => {} });
  const db = fakeFirestore();
  db.batch = () => {
    const ops = [];
    return { set: (r, d) => ops.push([r, d]), delete: (r) => ops.push([r, null]), commit: async () => {} };
  };
  const store = openStore({ db, documentId: () => DOC_ID, budget, clock, log: () => {} });
  await store.loadAll();
  await store.commit([{ k: "known", pid: "uid1", cells: ["1,1"] }, { k: "known", pid: "g-2", cells: ["1,1"] }]);
  assert.equal(budget.used, 2, "the store's writes are booked on the shared budget");
  await store.close();
});

test("openStore: without a budget the Firestore store still has its own daily one", async () => {
  const db = fakeFirestore();
  let written = 0;
  db.batch = () => {
    let n = 0;
    return { set: () => { n++; }, delete: () => { n++; }, commit: async () => { written += n; } };
  };
  const store = openStore({ db, documentId: () => DOC_ID, clock, log: () => {} });
  await store.loadAll();
  const known = (from, k) => Array.from({ length: k }, (_, i) => ({ k: "known", pid: "uid" + (from + i), cells: ["1,1"] }));
  await store.commit(known(0, N.FS_DAILY_WRITES));
  assert.equal(written, N.FS_DAILY_WRITES, "the whole day fits");
  await assert.rejects(store.commit(known(N.FS_DAILY_WRITES, 1)), /budget/, "one more is refused: a daily cap exists");
  assert.equal(written, N.FS_DAILY_WRITES);
});
