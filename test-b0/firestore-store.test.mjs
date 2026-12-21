// firestore-store.test.mjs — containers-login Task 9: the Firestore adapter of
// the store port (server/store/firestore-store.cjs) over a fake db that keeps
// docs in a Map, records every committed WriteBatch and every read, can be
// told to fail its next commit (failNext) or to be unreachable (down), and
// refuses what Firestore refuses (undefined values, arrays in arrays). A fake
// clock runs the flush timer. Also the daily WriteBudget and openStore's
// choice of adapter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { openFirestoreStore } = require("../server/store/firestore-store.cjs");
const { WriteBudget } = require("../server/store/write-budget.cjs");
const { openStore } = require("../relay-store.cjs");
const N = require("../src/config/relay-numbers.cjs");

const DOC_ID = { fieldPath: "__name__" };
const DAY = 86400000;

// what Firestore refuses in a doc: undefined anywhere, an array in an array
function firestoreRefuses(v, inArray = false) {
  if (v === undefined) return "undefined";
  if (Array.isArray(v)) {
    if (inArray) return "nested array";
    for (const x of v) { const why = firestoreRefuses(x, true); if (why) return why; }
    return null;
  }
  if (v !== null && typeof v === "object") {
    for (const x of Object.values(v)) { const why = firestoreRefuses(x, false); if (why) return why; }
  }
  return null;
}

class FakeDb {
  constructor() {
    this.docs = new Map();      // "col/id" -> data
    this.committed = [];        // [[op, col, id, data?], ...] per batch
    this.reads = 0;             // query get() calls
    this.failNext = false;
    this.down = false;
  }
  seed(col, id, data) { this.docs.set(col + "/" + id, structuredClone(data)); }
  collection(col) {
    const db = this;
    const query = (after, n) => ({
      orderBy(f) { assert.equal(f, DOC_ID); return query(after, n); },
      startAfter(id) { return query(id, n); },
      limit(k) { return query(after, k); },
      async get() {
        if (db.down) throw new Error("14 UNAVAILABLE");
        db.reads++;
        const ids = [...db.docs.keys()].filter((k) => k.startsWith(col + "/")).map((k) => k.slice(col.length + 1))
          .sort().filter((id) => after === undefined || id > after).slice(0, n);
        return { docs: ids.map((id) => ({ id, data: () => structuredClone(db.docs.get(col + "/" + id)) })) };
      },
    });
    return Object.assign(query(undefined, Infinity), { doc: (id) => ({ col, id }) });
  }
  batch() {
    const db = this, ops = [];
    return {
      set(ref, data) {
        const why = firestoreRefuses(data);
        if (why) throw new Error("Firestore refuses " + why);
        ops.push(["set", ref.col, ref.id, structuredClone(data)]);
      },
      delete(ref) { ops.push(["delete", ref.col, ref.id]); },
      async commit() {
        if (db.down) throw new Error("14 UNAVAILABLE");
        if (db.failNext) { db.failNext = false; throw new Error("4 DEADLINE_EXCEEDED"); }
        assert.ok(ops.length <= N.FS_BATCH_MAX);
        for (const [op, col, id, data] of ops)
          op === "set" ? db.docs.set(col + "/" + id, data) : db.docs.delete(col + "/" + id);
        db.committed.push(ops);
      },
    };
  }
}

function fakeClock(start = 5 * DAY + 1000) {
  let now = start, timers = [];
  return {
    now: () => now,
    setTimeout: (fn, ms) => { const t = { at: now + ms, fn }; timers.push(t); return t; },
    clearTimeout: (t) => { timers = timers.filter((x) => x !== t); },
    set: (t) => { now = t; },
    // advance ms, run the due timers, let their writes settle
    async tick(ms) {
      now += ms;
      const due = timers.filter((t) => t.at <= now);
      timers = timers.filter((t) => t.at > now);
      for (const t of due) t.fn();
      for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    },
  };
}

const FLUSH = 1000;
function setup({ db = new FakeDb(), clock = fakeClock(), max = N.FS_DAILY_WRITES } = {}) {
  const logs = [];
  const log = (m) => logs.push(m);
  const budget = new WriteBudget({ max, warnPct: N.FS_WARN_PCT, clock, log });
  const s = openFirestoreStore({ db, documentId: () => DOC_ID, flushMs: FLUSH, ledgerKeep: 5,
                                 historyKeep: N.HISTORY_KEEP, achievementsKeep: N.ACHIEVEMENTS_KEEP,
                                 exportMax: N.EXPORT_PAGE_MAX, clock, pageSize: N.FS_PAGE,
                                 batchMax: N.FS_BATCH_MAX, budget, log });
  return { db, clock, s, logs };
}
const profile = (extra = {}) => ({ lastSeen: 1, stats: { games: 1, wins: 0, deaths: 0, conquests: 0, defended: 0,
                                   transitsPaid: 0, transitsEarned: 0 }, history: [], achievements: [], ...extra });

test("loadAll pages FS_PAGE docs at a time and returns the 4 sections", async () => {
  const db = new FakeDb();
  for (let i = 0; i < 700; i++) db.seed("squares", i + ",0", { x: i, y: 0, code: "S" + i, fee: null });
  db.seed("records", "R1", { code: "R1", cid: "p1", x: 0, y: 0 });
  db.seed("players", "p1", { known: ["0,0"], wallet: { points: 7, ledger: [] }, profile: profile() });
  db.seed("players", "p2", { known: ["1,0"] });
  const { s } = setup({ db });
  const d = await s.loadAll();
  assert.equal(d.squares.length, 700);
  assert.deepEqual(d.records, [{ code: "R1", cid: "p1", x: 0, y: 0 }]);
  assert.deepEqual(d.known, { p1: ["0,0"], p2: ["1,0"] });
  assert.deepEqual(d.wallets, { p1: 7 });
  // squares: 3 pages (300, 300, 100); records and players: 1 page each
  assert.equal(db.reads, 5);
  assert.deepEqual(Object.keys(await s.loadProfiles()), ["p1"]);
  assert.equal(db.reads, 5, "loadProfiles reads the mirror");
});

test("loadAll on a corrupt doc rejects with the checkData reason", async () => {
  const db = new FakeDb();
  db.seed("players", "p1", { wallet: { points: -1, ledger: [] } });
  const { s } = setup({ db });
  await assert.rejects(s.loadAll(), /a wallet is malformed/);
});

test("many puts -> one flush per flushMs, batches of at most 500", async () => {
  const { db, clock, s } = setup();
  for (let i = 0; i < 1200; i++) await s.putSquare({ x: i, y: 1, code: "S" + i });
  assert.equal(db.committed.length, 0, "a put only marks its doc");
  await clock.tick(FLUSH);
  assert.deepEqual(db.committed.map((b) => b.length), [500, 500, 200]);
  await clock.tick(FLUSH);
  assert.equal(db.committed.length, 3, "nothing dirty, nothing written");
  assert.deepEqual(db.docs.get("squares/3,1"), { x: 3, y: 1, code: "S3", fee: null });
});

test("puts of one doc in one period are one write; a dropped record is deleted", async () => {
  const { db, clock, s } = setup();
  await s.putRecord({ code: "R1", cid: "p1" });
  await clock.tick(FLUSH);
  await s.addPoints("p1", 5, "win");
  await s.putKnown("p1", ["0,0"]);
  await s.dropRecord("R1");
  await clock.tick(FLUSH);
  assert.equal(db.committed.length, 2);
  assert.deepEqual(db.committed[1].map((o) => o.slice(0, 3)).sort(),
                   [["delete", "records", "R1"], ["set", "players", "p1"]]);
  const p1 = db.docs.get("players/p1");
  assert.deepEqual(p1.known, ["0,0"]);
  assert.equal(p1.wallet.points, 5);
  assert.equal(p1.profile, undefined, "no profile: no profile field");
});

test("commit writes one batch immediately", async () => {
  const { db, clock, s } = setup();
  await s.addPoints("g1", 3, "win");
  await s.commit([{ k: "square", sq: { x: 1, y: 2 } }, { k: "known", pid: "u1", cells: ["1,2"] },
                  { k: "points", pid: "u1", delta: 3, why: "login", ref: "g1" }, { k: "dropPlayer", pid: "g1" }]);
  assert.equal(db.committed.length, 1, "no timer wait");
  assert.deepEqual(db.committed[0].map((o) => o.slice(0, 3)).sort(),
                   [["delete", "players", "g1"], ["set", "players", "u1"], ["set", "squares", "1,2"]]);
  await clock.tick(FLUSH);
  assert.equal(db.committed.length, 1, "the commit's docs are no longer dirty");
});

test("batch failure keeps docs dirty and the next flush retries", async () => {
  const { db, clock, s, logs } = setup();
  db.failNext = true;
  await s.putSquare({ x: 0, y: 0 });
  await clock.tick(FLUSH);
  assert.equal(db.committed.length, 0);
  await clock.tick(FLUSH);
  assert.equal(db.committed.length, 1);
  assert.deepEqual(db.docs.get("squares/0,0"), { x: 0, y: 0, fee: null });
  assert.equal(logs.filter((m) => /write failed/.test(m)).length, 1);
});

test("a failure streak logs one line", async () => {
  const { db, clock, s, logs } = setup();
  db.down = true;
  await s.putSquare({ x: 0, y: 0 });
  for (let i = 0; i < 4; i++) await clock.tick(FLUSH);
  assert.equal(logs.filter((m) => /write failed/.test(m)).length, 1);
  db.down = false;
  await clock.tick(FLUSH);
  assert.equal(db.committed.length, 1);
  db.failNext = true;
  await s.putSquare({ x: 1, y: 0 });
  await clock.tick(FLUSH);
  assert.equal(logs.filter((m) => /write failed/.test(m)).length, 2, "a new streak, a new line");
});

test("a failed commit rejects and leaves its docs dirty for the next flush", async () => {
  const { db, clock, s } = setup();
  db.failNext = true;
  await assert.rejects(s.commit([{ k: "known", pid: "u1", cells: ["0,0"] }]), /DEADLINE_EXCEEDED/);
  assert.deepEqual(await s.getKnown("u1"), ["0,0"], "the mirror keeps the commit");
  await clock.tick(FLUSH);
  assert.equal(db.committed.length, 1);
  assert.deepEqual(db.docs.get("players/u1"), { known: ["0,0"] });
});

test("unreachable at start -> loadAll rejects", async () => {
  const { db, s } = setup();
  db.down = true;
  await assert.rejects(s.loadAll(), /UNAVAILABLE/);
  db.down = false;
  assert.deepEqual((await s.loadAll()).squares, [], "a later loadAll reads again");
});

test("a history entry with undefined x/y is written without them", async () => {
  const { db, clock, s } = setup();
  await s.putProfile("u1", profile({ history: [{ code: "R1", x: undefined, y: undefined, kind: "win", at: 9 }] }));
  await clock.tick(FLUSH);
  assert.equal(db.committed.length, 1);
  assert.deepEqual(db.docs.get("players/u1").profile.history, [{ code: "R1", kind: "win", at: 9 }]);
});

test("arrays in arrays survive the round trip", async () => {
  const { db, clock, s } = setup();
  const rec = { code: "R1", snap: { data: { grid: [[1, 2], [3, [4]]], list: [1, null] } } };
  await s.putRecord(rec);
  await clock.tick(FLUSH);
  assert.equal(db.committed.length, 1);
  const { s: s2 } = setup({ db });
  assert.deepEqual((await s2.loadAll()).records, [rec]);
});

test("write budget stops at FS_DAILY_WRITES, warns once at 80%, resets next UTC day", () => {
  const clock = fakeClock(), logs = [];
  const b = new WriteBudget({ max: N.FS_DAILY_WRITES, warnPct: N.FS_WARN_PCT, clock, log: (m) => logs.push(m) });
  assert.equal(b.take(15999), true);
  assert.equal(logs.length, 0);
  assert.equal(b.take(1), true);
  assert.equal(logs.length, 1, "80% reached");
  assert.equal(b.take(1), true);
  assert.equal(logs.length, 1, "warned once");
  assert.equal(b.take(3999), true);
  assert.equal(b.take(1), false, "at the cap");
  assert.equal(b.take(1), false);
  assert.equal(logs.length, 2, "one line for the cap");
  clock.set(6 * DAY);   // the next UTC midnight
  assert.equal(b.take(1), true);
  assert.equal(b.take(15999), true);
  assert.equal(logs.length, 3, "a new day warns again");
});

test("a spent budget keeps the docs dirty until the next day", async () => {
  const clock = fakeClock();
  const { db, s } = setup({ clock, max: 1 });
  await s.putSquare({ x: 0, y: 0 });
  await s.putSquare({ x: 1, y: 0 });
  await clock.tick(FLUSH);
  assert.equal(db.committed.length, 0, "2 writes do not fit in 1");
  clock.set(6 * DAY);
  await clock.tick(FLUSH);
  assert.equal(db.committed.length, 0, "still 2 > 1: they wait");
});

test("exportPage makes no db reads", async () => {
  const db = new FakeDb();
  db.seed("records", "R1", { code: "R1" });
  const { s } = setup({ db });
  await s.loadAll();
  const reads = db.reads;
  assert.deepEqual(await s.exportPage("records"), { items: [["R1", { code: "R1" }]], next: null });
  assert.equal(db.reads, reads);
});

test("flush writes now; close writes the rest and stops the timer", async () => {
  const { db, clock, s } = setup();
  await s.putSquare({ x: 0, y: 0 });
  await s.flush();
  assert.equal(db.committed.length, 1);
  await s.putSquare({ x: 1, y: 0 });
  await s.close();
  assert.equal(db.committed.length, 2);
  await clock.tick(FLUSH);
  assert.equal(db.committed.length, 2);
});

test("openStore chooses Firestore when db is given", async () => {
  const db = new FakeDb(), clock = fakeClock();
  db.seed("records", "R1", { code: "R1" });
  const s = openStore({ db, documentId: () => DOC_ID, clock, log: () => {} });
  assert.deepEqual((await s.loadAll()).records, [{ code: "R1" }]);
  await s.close();
});

test("firebaseOf: one Firebase app gives the auth port, the db and documentId", async () => {
  const { firebaseOf } = require("../server/compose/login-side.cjs");
  const { FirebaseAuth } = require("../server/auth/firebase-auth.cjs");
  const inits = [];
  const admin = {
    initializeApp: (o, name) => { inits.push(name); return { name }; },
    cert: () => ({}),
    getAuth: (app) => ({ authOf: app, verifyIdToken: async () => ({ uid: "u1", email_verified: true }) }),
    getFirestore: (app) => ({ dbOf: app }),
    FieldPath: { documentId: () => DOC_ID },
  };
  const noFile = { readFileSync: () => { throw new Error("no file should be read"); } };
  assert.equal(firebaseOf({ projectId: "", fs: noFile, loadAdmin: () => admin }), null);
  const fb = firebaseOf({ projectId: "demo-pac", credentialsPath: "", fs: noFile, loadAdmin: () => admin });
  assert.deepEqual(inits, ["pac-demo-pac"], "one app");
  assert.ok(fb.auth instanceof FirebaseAuth);
  assert.equal(fb.db.dbOf.name, "pac-demo-pac");
  assert.equal(fb.documentId(), DOC_ID);
  assert.deepEqual(await fb.auth.verify("tok"),
                   { uid: "u1", verified: true, email: "", emailVerified: true, firstName: "" });
});

// containers-login Task 9 fix round 1: a doc Firestore refuses for good
// (gRPC INVALID_ARGUMENT, code 3) must not stop the other docs
function refusing(db, key) {
  const batch = db.batch.bind(db);
  db.batch = () => {
    const b = batch(), keys = [];
    const set = b.set, del = b.delete, commit = b.commit;
    b.set = (ref, d) => { keys.push(ref.col + "/" + ref.id); set(ref, d); };
    b.delete = (ref) => { keys.push(ref.col + "/" + ref.id); del(ref); };
    b.commit = async () => {
      if (keys.includes(key)) throw Object.assign(new Error("3 INVALID_ARGUMENT: a reason"), { code: 3 });
      return commit();
    };
    return b;
  };
  return db;
}

test("a doc refused for good is set aside with one log line; the others are written", async () => {
  const db = refusing(new FakeDb(), "squares/0,9");
  const { clock, s, logs } = setup({ db });
  await s.putSquare({ x: 0, y: 9, secret: "s3cr3t" });   // first in the dirty order
  for (let i = 1; i < 700; i++) await s.putSquare({ x: i, y: 9 });
  await clock.tick(FLUSH);
  assert.equal([...db.docs.keys()].length, 699, "every other doc is saved");
  assert.ok(!db.docs.has("squares/0,9"));
  const lines = logs.filter((m) => /refused/.test(m));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /squares\/0,9 \(3\)/);
  assert.ok(!logs.join("\n").includes("s3cr3t"), "no doc content in the log");
  const writes = db.committed.length;
  await clock.tick(FLUSH);
  await clock.tick(FLUSH);
  assert.equal(db.committed.length, writes, "set aside: not retried while it does not change");
  await s.putSquare({ x: 0, y: 9 });
  await s.putSquare({ x: 1, y: 8 });
  await clock.tick(FLUSH);
  assert.ok(db.docs.has("squares/1,8"), "later docs keep being saved");
  assert.equal(logs.filter((m) => /refused/.test(m)).length, 1, "one line per doc");
  assert.equal(logs.filter((m) => /write failed/.test(m)).length, 0, "not a failure streak");
});

test("a commit with a refused doc writes the rest and rejects naming the doc", async () => {
  const db = refusing(new FakeDb(), "players/bad");
  const { s } = setup({ db });
  await assert.rejects(s.commit([{ k: "known", pid: "bad", cells: ["0,0"] },
                                 { k: "known", pid: "good", cells: ["1,1"] }]), /refused players\/bad/);
  assert.deepEqual(db.docs.get("players/good"), { known: ["1,1"] });
});

test("a doc the client refuses while building the batch is set aside too", async () => {
  const db = new FakeDb();
  const batch = db.batch.bind(db);
  db.batch = () => {
    const b = batch(), set = b.set;
    b.set = (ref, d) => { if (ref.id === "R-bad") throw new Error("not a valid Firestore document"); set(ref, d); };
    return b;
  };
  const { clock, s, logs } = setup({ db });
  await s.putRecord({ code: "R-bad" });
  await s.putRecord({ code: "R-ok" });
  await clock.tick(FLUSH);
  assert.ok(db.docs.has("records/R-ok"));
  assert.equal(logs.filter((m) => /refused records\/R-bad/.test(m)).length, 1);
});
