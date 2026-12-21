// import-db.test.mjs — final fix wave I4: tools/import-db.cjs loads an
// export-db file into Firestore through the Firestore store's own commit
// path (openStore with a db: its WriteBudget, its batches). The backup is
// the truth: its squares, records and players are written exactly (a
// wallet with its ledger: the store port's "wallet" op), records and
// players not in it are dropped. Without --confirm it only says what it
// would write. A restore over today's import share of the write budget is
// refused before anything is written. Secrets never reach the output.
// The fake Firestore below is the db the real store writes to; the gated
// case at the end runs against the emulator (FIRESTORE_EMULATOR_HOST).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { importDb, firestoreSides, EXIT } = require("../tools/import-db.cjs");
const { dailyBudget } = require("../server/store/daily-budget.cjs");
const { openStore } = require("../relay-store.cjs");
const N = require("../src/config/relay-numbers.cjs");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pac-import-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// ---- a fake Firestore: docs in a Map "col/id" -> data; paged reads; batches
function fakeDb() {
  const docs = new Map(), stats = { batches: 0, writes: 0 };
  const query = (col, after, n) => ({
    orderBy: () => query(col, after, n),
    startAfter: (a) => query(col, a, n),
    limit: (k) => query(col, after, k),
    get: async () => {
      const ids = [...docs.keys()].filter((k) => k.startsWith(col + "/")).map((k) => k.slice(col.length + 1))
        .sort().filter((id) => after === null || id > after).slice(0, n);
      return { docs: ids.map((id) => ({ id, data: () => structuredClone(docs.get(col + "/" + id)) })) };
    },
  });
  const db = { docs, stats,
    collection: (col) => ({ ...query(col, null, Infinity),
                           doc: (id) => ({ col, id,   // T7: a lone set (the side records' put)
                                           set: async (d) => { stats.writes++; docs.set(col + "/" + id, structuredClone(d)); } }) }),
    batch: () => {
      const ops = [];
      return { set: (r, d) => ops.push([r, structuredClone(d)]), delete: (r) => ops.push([r, null]),
               commit: async () => {
                 stats.batches++; stats.writes += ops.length;
                 for (const [r, d] of ops) { if (d === null) docs.delete(r.col + "/" + r.id); else docs.set(r.col + "/" + r.id, d); }
               } };
    } };
  return db;
}
const quiet = () => {};
const storeOn = (db) => openStore({ db, documentId: () => "__name__", log: quiet });
// players-admin T7: the target is {store, sides, budget}, the store and the sides on one budget
const targetOn = (db, budget = dailyBudget({ clock: { now: () => 0 }, log: quiet })) =>
  ({ store: openStore({ db, documentId: () => "__name__", budget, log: quiet }),
     sides: firestoreSides({ db, documentId: () => "__name__" }), budget });
const run = async (argv, { db = fakeDb(), env = { PAC_FIREBASE_PROJECT: "demo-x" }, opened = [], target = targetOn } = {}) => {
  const lines = [];
  let code = EXIT.OK;
  try {
    await importDb({ argv, env, fs, log: (m) => lines.push(m),
                     openTarget: (settings) => { opened.push(settings); return target(db); } });
  } catch (e) {
    code = e.code; lines.push(e.message);
  }
  return { code, out: lines.join("\n"), db };
};

const BACKUP = {
  v: 1,
  squares: { "0,0": { x: 0, y: 0, owner: "uid-a", code: "A", fee: null },
             "1,0": { x: 1, y: 0, owner: "g-b", code: "B", fee: 3 } },
  records: { A: { code: "A", cid: "uid-a", snap: { data: [[1, 2], [3]] } },
             B: { code: "B", cid: "g-b" } },
  known: { "uid-a": ["0,0", "1,0"], "g-b": ["1,0"] },
  wallets: { "uid-a": { points: 7, ledger: [{ delta: 7, why: "win", ref: "A", at: 5 }] } },
  profiles: { "uid-a": { lastSeen: 9, stats: { games: 1, wins: 1, deaths: 0, conquests: 0, defended: 0,
                                              transitsPaid: 0, transitsEarned: 0 },
                         history: [], achievements: [] } },
};
const fileOf = (name, data) => { const f = path.join(dir, name); fs.writeFileSync(f, JSON.stringify(data)); return f; };

test("the store port sets a wallet exactly (points and ledger)", async () => {
  const s = openStore();
  await s.addPoints("p", 3, "old");
  await s.commit([{ k: "wallet", pid: "p", w: { points: 9, ledger: [{ delta: 9, why: "x", ref: null, at: 1 }] } }]);
  assert.deepEqual(await s.getWallet("p"), { points: 9 });
  assert.deepEqual(await s.getLedger("p"), [{ delta: 9, why: "x", ref: null, at: 1 }]);
  await assert.rejects(s.commit([{ k: "wallet", pid: "p", w: { points: -1, ledger: [] } }]), /bad op 0/);
});

test("without --confirm nothing is written; it says what it would write", async () => {
  const r = await run(["--in", fileOf("a.json", BACKUP)]);
  assert.equal(r.code, EXIT.OK);
  assert.equal(r.db.stats.writes, 0);
  assert.match(r.out, /2 squares, 2 records, 2 players/);
  assert.match(r.out, /--confirm/);
});

test("--confirm writes the backup; a store over the same db reads it back equal", async () => {
  const db = fakeDb();
  const r = await run(["--in", fileOf("b.json", BACKUP), "--confirm"], { db });
  assert.equal(r.code, EXIT.OK, r.out);
  const back = storeOn(db);
  const d = await back.loadAll();
  assert.deepEqual(d.squares.sort((a, b) => a.x - b.x), Object.values(BACKUP.squares));
  assert.deepEqual(d.records.map((x) => x.code).sort(), ["A", "B"]);
  assert.deepEqual(d.known, BACKUP.known);
  assert.deepEqual(d.wallets, { "uid-a": 7 });
  assert.deepEqual(await back.getLedger("uid-a"), BACKUP.wallets["uid-a"].ledger);
  assert.deepEqual(await back.loadProfiles(), BACKUP.profiles);
  const snap = (await back.exportPage("records", null, 10)).items.find(([k]) => k === "A")[1].snap;
  assert.deepEqual(snap, { data: [[1, 2], [3]] });
});

test("records and players not in the backup are dropped; the wallet is replaced, not added", async () => {
  const db = fakeDb();
  const old = storeOn(db);
  await old.loadAll();
  await old.commit([{ k: "record", rec: { code: "OLD", cid: "uid-z" } }, { k: "known", pid: "uid-z", cells: ["5,5"] },
                    { k: "points", pid: "uid-a", delta: 100, why: "old" }]);
  await old.close();
  const r = await run(["--in", fileOf("c.json", BACKUP), "--confirm"], { db });
  assert.equal(r.code, EXIT.OK, r.out);
  assert.equal(db.docs.has("records/OLD"), false);
  assert.equal(db.docs.has("players/uid-z"), false);
  const d = await storeOn(db).loadAll();
  assert.deepEqual(d.wallets, { "uid-a": 7 });
  assert.match(r.out, /dropped 1 records, 1 players/);
});

test("the writes go in batches through the budget; over today's import share nothing is written", async () => {
  const many = { v: 1, squares: {}, records: {}, known: {}, wallets: {} };
  const share = N.FS_DAILY_WRITES - Math.ceil(N.FS_DAILY_WRITES * N.FS_ACCOUNT_RESERVE_PCT / 100);
  for (let i = 0; i <= share; i++) many.squares[i + ",0"] = { x: i, y: 0, owner: null };
  const r = await run(["--in", fileOf("d.json", many), "--confirm"]);
  assert.equal(r.code, EXIT.BUDGET);
  assert.equal(r.db.stats.writes, 0);
  assert.match(r.out, new RegExp((share + 1) + " writes"));
  const ok = { v: 1, squares: {}, records: {}, known: {}, wallets: {} };
  for (let i = 0; i < N.FS_BATCH_MAX + 10; i++) ok.squares[i + ",0"] = { x: i, y: 0, owner: null };
  const r2 = await run(["--in", fileOf("e.json", ok), "--confirm"]);
  assert.equal(r2.code, EXIT.OK, r2.out);
  assert.equal(r2.db.stats.writes, N.FS_BATCH_MAX + 10);
  assert.ok(r2.db.stats.batches >= 2);
});

test("a bad file, a missing project or a bad flag is refused; nothing is opened", async () => {
  const opened = [];
  const broken = path.join(dir, "broken.json");
  fs.writeFileSync(broken, '{"v":1, "squares": SECRETISH');
  let r = await run(["--in", broken, "--confirm"], { opened });
  assert.equal(r.code, EXIT.FAIL);
  assert.doesNotMatch(r.out, /SECRETISH/);
  r = await run(["--in", fileOf("v2.json", { ...BACKUP, v: 2 }), "--confirm"], { opened });
  assert.equal(r.code, EXIT.FAIL);
  assert.match(r.out, /version/);
  r = await run(["--in", fileOf("f.json", BACKUP), "--confirm"], { env: {}, opened });
  assert.equal(r.code, EXIT.NO_PROJECT);
  r = await run(["--in", fileOf("g.json", BACKUP), "--pass", "hunter2"], { opened });
  assert.equal(r.code, EXIT.FAIL);
  assert.doesNotMatch(r.out, /hunter2/);
  assert.deepEqual(opened, []);
});

test("the project and the credential path come from the env, like the relay's; the path's content is never read here", async () => {
  const opened = [];
  const r = await run(["--in", fileOf("h.json", BACKUP)],
                      { env: { PAC_FIREBASE_PROJECT: "demo-x", PAC_FIREBASE_CREDENTIALS: "/run/secrets/firebase_sa" }, opened });
  assert.equal(r.code, EXIT.OK);
  assert.deepEqual(opened, [{ projectId: "demo-x", credentialsPath: "/run/secrets/firebase_sa" }]);
  assert.doesNotMatch(r.out, /firebase_sa/);
});

test("players-admin T7: directory and bans go one put per row to their collections, booked on the budget", async () => {
  const db = fakeDb();
  db.docs.set("directory/p-old", { nick: "Old", kind: "guest" });
  const withSides = { ...BACKUP,
    directory: { "uid-a": { nick: "Ann", kind: "account", visits: 2 }, "g-b": { nick: "Bo", kind: "guest", visits: 1 } },
    bans: { b1: { id: "b1", pid: "g-b", ip: null, until: null, at: 3 } } };
  const look = await run(["--in", fileOf("s0.json", withSides)], { db });
  assert.equal(look.code, EXIT.OK, look.out);
  assert.equal(db.docs.has("directory/uid-a"), false, "nothing without --confirm");
  assert.match(look.out, /3 directory rows and bans/);
  let budget;
  const r = await run(["--in", fileOf("s1.json", withSides), "--confirm"],
                      { db, target: (d) => { const t = targetOn(d); budget = t.budget; return t; } });
  assert.equal(r.code, EXIT.OK, r.out);
  assert.deepEqual(db.docs.get("directory/uid-a"), withSides.directory["uid-a"]);
  assert.deepEqual(db.docs.get("directory/g-b"), withSides.directory["g-b"]);
  assert.deepEqual(db.docs.get("bans/b1"), withSides.bans.b1);
  assert.ok(db.docs.has("directory/p-old"), "a directory row not in the backup stays (history)");
  assert.equal(budget.used, db.stats.writes, "every write, the side puts too, booked on the one budget");
  // a key unfit for a doc id is refused before anything is opened
  const opened = [];
  const bad = await run(["--in", fileOf("s2.json", { ...BACKUP, directory: { "a/b": { nick: "x" } } }), "--confirm"], { opened });
  assert.equal(bad.code, EXIT.FAIL);
  assert.deepEqual(opened, []);
});

test("players-admin T7: a side row refused by the budget stops the import", async () => {
  const db = fakeDb();
  const full = (d) => { const t = targetOn(d); const take = t.budget.take.bind(t.budget);
                        let left = 1; t.budget.take = (n, k) => (k === "account" && n === 1 && left-- <= 0 ? false : take(n, k));
                        return t; };
  const r = await run(["--in", fileOf("s3.json", { ...BACKUP, directory: { p1: { nick: "a" }, p2: { nick: "b" } } }), "--confirm"],
                      { db, target: full });
  assert.equal(r.code, EXIT.BUDGET);
  assert.ok(db.docs.has("directory/p1"));
  assert.equal(db.docs.has("directory/p2"), false);
});

test("players-admin T7 fix 1: a side put that fails gives its booked write back (refund), like the store", async () => {
  let budget;
  const failing = (d) => { const t = targetOn(d); budget = t.budget;
                           t.sides.directory = { put: async () => { throw Object.assign(new Error("x"), { code: "UNAVAILABLE" }); } };
                           return t; };
  const db = fakeDb();
  const r = await run(["--in", fileOf("s4.json", { ...BACKUP, directory: { p1: { nick: "a" } } }), "--confirm"],
                      { db, target: failing });
  assert.equal(r.code, EXIT.FAIL);
  assert.match(r.out, /UNAVAILABLE/);
  assert.equal(budget.used, db.stats.writes, "the failed put is not counted");
});

// ---- the emulator (gated): the CLI's own Firebase wiring, end to end
const on = !!process.env.FIRESTORE_EMULATOR_HOST;
test("emulator: import-db writes a backup a relay store reads back", { skip: on ? false : "set FIRESTORE_EMULATOR_HOST" }, async () => {
  const { openFirebase, loadFirebaseAdmin } = require("../server/firebase/firebase-app.cjs");
  const project = (process.env.GCLOUD_PROJECT || "demo-pacman") + "-import" + Date.now() % 100000;
  const lines = [];
  await importDb({ argv: ["--in", fileOf("emu.json", BACKUP), "--confirm"], env: { PAC_FIREBASE_PROJECT: project },
                   fs, log: (m) => lines.push(m) });
  const fb = openFirebase({ projectId: project, fs, admin: loadFirebaseAdmin() });
  const s = openStore({ db: fb.db, documentId: fb.documentId, log: quiet });
  const d = await s.loadAll();
  assert.deepEqual(d.known, BACKUP.known);
  assert.deepEqual(d.wallets, { "uid-a": 7 });
  assert.deepEqual(await s.loadProfiles(), BACKUP.profiles);
  await s.close();
});

test("docs/server.md restores into Firestore with import-db (look, then --confirm)", () => {
  const docs = fs.readFileSync(new URL("../docs/server.md", import.meta.url), "utf8");
  assert.match(docs, /relay node tools\/import-db\.cjs --in \/in\.json\n/);
  assert.match(docs, /relay node tools\/import-db\.cjs --in \/in\.json --confirm/);
  assert.doesNotMatch(docs, /not a tool yet/);
});
