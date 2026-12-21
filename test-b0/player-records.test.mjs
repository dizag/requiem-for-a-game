// player-records.test.mjs — players-admin Task 4: the three player records
// behind small ports, each with a Firestore, a file and a memory adapter:
// directory (pid -> row), visits (append; page by pid newest first; since by
// end with a composite "<end>|<id>" cursor), bans (id -> ban). And docSafe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fakeFirestore, DOC_ID } from "./helpers/fake-firestore.mjs";

const require = createRequire(import.meta.url);
const { pickDirectoryRecord } = require("../server/players/directory-record.cjs");
const { pickVisitRecord } = require("../server/players/visit-record.cjs");
const { visitId, START_MAX, sinceCursor, parseCursor } = require("../server/players/visit-keys.cjs");
const { pickBanRecord } = require("../server/players/ban-record.cjs");
const { docSafe, pidGate } = require("../server/players/pid-safe.cjs");

const tmpData = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pac-players-")), "data.json");
const documentId = () => DOC_ID;
const ROW = (n) => ({ nick: "N" + n, kind: "guest", first: 1, last: 2, ip: "10.0.0." + n,
                      country: "", city: "", totalMs: 1000 * n, visits: n });
const VISIT = (pid, start, end, tab = "tabAAAAA") => ({ pid, kind: "account", nick: "n", ip: "10.0.0.1",
  country: "BG", city: "", start, end, ms: end - start, tab });
const BAN = (id, extra = {}) => ({ id, pid: "g-x", ip: null, until: null, at: 5, ...extra });

const ADAPTERS = {
  memory: () => ({}),
  file: () => ({ dataPath: tmpData(), fs }),
  firestore: () => ({ db: fakeFirestore(), documentId }),
};

test("each pick: Firestore with a db, a file with a data path, else memory", () => {
  for (const pick of [pickDirectoryRecord, pickVisitRecord, pickBanRecord]) {
    assert.equal(pick({ db: fakeFirestore(), documentId, dataPath: "/x/d.json", fs }).kind, "firestore");
    assert.equal(pick({ db: null, dataPath: "/x/d.json", fs }).kind, "file");
    assert.equal(pick({}).kind, "memory");
  }
  assert.equal(pickDirectoryRecord({ dataPath: "/x/d.json", fs }).path, "/x/d.json.directory.json");
  assert.equal(pickVisitRecord({ dataPath: "/x/d.json", fs }).path, "/x/d.json.visits.jsonl");
  assert.equal(pickBanRecord({ dataPath: "/x/d.json", fs }).path, "/x/d.json.bans.json");
});

// a fresh adapter on the same place (memory has no place: the same one)
const reopen = (name, r, pick, o) => (name === "memory" ? r : pick(o));

for (const [name, opts] of Object.entries(ADAPTERS)) {
  test(`directory (${name}): put then readAll round-trips; a put replaces the row`, async () => {
    const o = opts();
    const r = pickDirectoryRecord(o);
    assert.deepEqual(await r.readAll(), new Map());
    await r.put("g-a", ROW(1));
    await Promise.all([r.put("uid1", ROW(2)), r.put("g-a", ROW(3))]);
    const again = reopen(name, r, pickDirectoryRecord, o);
    const all = await again.readAll();
    assert.deepEqual([...all.keys()].sort(), ["g-a", "uid1"]);
    assert.deepEqual(all.get("g-a"), ROW(3));
    assert.deepEqual(all.get("uid1"), ROW(2));
  });

  test(`bans (${name}): put then readAll round-trips; lifting keeps the record`, async () => {
    const o = opts();
    const r = pickBanRecord(o);
    assert.deepEqual(await r.readAll(), []);
    await r.put(BAN("b1"));
    await r.put(BAN("b2", { pid: null, ip: "10.0.0.9", until: 99 }));
    await r.put(BAN("b1", { lifted: 7 }));
    const all = (await reopen(name, r, pickBanRecord, o).readAll()).sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(all, [BAN("b1", { lifted: 7 }), BAN("b2", { pid: null, ip: "10.0.0.9", until: 99 })]);
  });

  test(`visits (${name}): page newest first by "before"; since only end > endMs, by end then id`, async () => {
    const o = opts();
    const r = pickVisitRecord(o);
    const vs = [VISIT("p1", 100, 500), VISIT("p1", 200, 300), VISIT("p1", 300, 400),
                VISIT("p2", 150, 400), VISIT("p1x", 50, 60)];
    for (const v of vs) await r.append(v);
    await r.append(VISIT("p1", 200, 300));           // the same visit again: one doc
    const rr = reopen(name, r, pickVisitRecord, o);
    const ids = (page) => page.items.map((v) => v.id);
    const p1 = await rr.page("p1", null, 2);
    assert.deepEqual(ids(p1), [visitId(vs[2]), visitId(vs[1])]);
    assert.equal(p1.next, visitId(vs[1]));
    const { tab, ...kept } = vs[2];
    assert.deepEqual(p1.items[0], { id: visitId(vs[2]), ...kept }, "the tab token is kept only as its tag in the id");
    const p2 = await rr.page("p1", p1.next, 2);
    assert.deepEqual(ids(p2), [visitId(vs[0])]);
    assert.equal(p2.next, null, "fewer than n: no next");
    // since: end > 300, ordered by end then id; ties at end 400 broken by id
    const s1 = await rr.since(300, null, 2);
    const tie = [visitId(vs[2]), visitId(vs[3])].sort();
    assert.deepEqual(ids(s1), tie);
    assert.equal(s1.next, sinceCursor(400, tie[1]));
    assert.equal(s1.next, "400|" + tie[1]);
    const s2 = await rr.since(300, s1.next, 2);
    assert.deepEqual(ids(s2), [visitId(vs[0])]);
    assert.equal(s2.next, null);
    // a cursor in the middle of a tie resumes after its id
    const s3 = await rr.since(0, "400|" + tie[0], 10);
    assert.deepEqual(ids(s3), [tie[1], visitId(vs[0])]);
    // an arbitrary lower bound below the cursor's end (F7: re-read window)
    const s4 = await rr.since(50, null, 10);
    assert.deepEqual(ids(s4), [visitId(vs[4]), visitId(vs[1]), ...tie, visitId(vs[0])]);
  });
}

test("visits (firestore): page and since are single-field / documentId queries", async () => {
  const db = fakeFirestore();
  const r = pickVisitRecord({ db, documentId });
  await r.append(VISIT("p1", 100, 200));
  assert.ok(db.docs.has("visits/" + visitId(VISIT("p1", 100, 200))));
  db.stats.queries.length = 0;
  await r.page("p1", null, 5);
  const [pq] = db.stats.queries;
  assert.ok(pq.wheres.every(([f]) => f === DOC_ID));
  assert.deepEqual(pq.orders, [[DOC_ID, "asc"]]);
  await r.since(10, "150|x", 5);
  const sq = db.stats.queries[1];
  assert.deepEqual(sq.wheres, [["end", ">", 10]]);
  assert.deepEqual(sq.orders, [["end", "asc"], [DOC_ID, "asc"]]);
  assert.deepEqual(sq.after, [150, "x"]);
});

test("directory (firestore): readAll pages through more than one page", async () => {
  const db = fakeFirestore();
  const r = pickDirectoryRecord({ db, documentId, pageSize: 2 });
  for (let i = 0; i < 5; i++) await r.put("g-" + i, ROW(i));
  db.stats.reads = 0;
  assert.equal((await r.readAll()).size, 5);
  assert.equal(db.stats.reads, 3);
});

test("visitId: pid ~ inverted base36 start (9 wide) ~ tab tag; ascending ids are newest first", () => {
  const v = VISIT("g-abc", 1700000000000, 1700000001000, "t-a.b/c_d9xyz");
  assert.equal(visitId(v), "g-abc~" + (START_MAX - 1700000000000).toString(36).padStart(9, "0") + "~tabcd9");
  assert.equal(START_MAX, 36 ** 9 - 1);
  const starts = [5, 40, 1000, 1700000000000, 36 ** 8, 36 ** 8 + 1];
  const ids = starts.map((s) => visitId(VISIT("p", s, s + 1)));
  for (const id of ids) assert.equal(id.split("~")[1].length, 9, "fixed width");
  assert.deepEqual([...ids].sort(), [...ids].reverse(), "newest start has the smallest id");
});

for (const name of ["memory", "file"]) {
  test(`visits (${name}): page is newest first over two pages then next null; u-ab does not see u-abc`, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vis-"));
    const o = name === "file" ? { dataPath: path.join(dir, "w.json"), fs } : {};
    const r = pickVisitRecord(o);
    for (const [pid, s] of [["u-ab", 100], ["u-ab", 300], ["u-ab", 200], ["u-abc", 250]]) await r.append(VISIT(pid, s, s + 10));
    const p1 = await r.page("u-ab", null, 2);
    assert.deepEqual(p1.items.map((x) => x.start), [300, 200]);
    const p2 = await r.page("u-ab", p1.next, 2);
    assert.deepEqual(p2.items.map((x) => x.start), [100]);
    assert.equal(p2.next, null);
    assert.deepEqual((await r.page("u-abc", null, 5)).items.map((x) => x.pid), ["u-abc"]);
    assert.ok((await r.page("u-ab", null, 9)).items.every((x) => x.pid === "u-ab"));
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

test("docSafe: letters, digits, _ and -, 1 to 128 long", () => {
  assert.equal(docSafe("g-AbC_09"), true);
  assert.equal(docSafe("x".repeat(128)), true);
  for (const bad of ["", "x".repeat(129), "a/b", "a~b", "a.b", "a b", null, 5]) assert.equal(docSafe(bad), false, String(bad));
});

test("pidGate: an unsafe pid is refused and logged once, masked", () => {
  const lines = [];
  const safe = pidGate({ log: (m) => lines.push(m) });
  assert.equal(safe("g-ok"), true);
  assert.equal(safe("bad/pid-secret-tail"), false);
  assert.equal(safe("bad/other"), false);
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /secret-tail/);
});

test("parseCursor: a broken cursor (no \"|\", an end not finite) is no cursor, never a NaN position", async () => {
  assert.deepEqual(parseCursor("400|p~x~t"), { end: 400, id: "p~x~t" });
  for (const bad of [null, undefined, "", "abc", "|x", "NaN|x", "Infinity|x", "x|y"]) assert.equal(parseCursor(bad), null, String(bad));
  const r = pickVisitRecord({});
  await r.append(VISIT("p1", 100, 500));
  assert.equal((await r.since(0, "garbage", 10)).items.length, 1, "read from the start");
});
