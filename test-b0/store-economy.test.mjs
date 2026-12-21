// store-economy.test.mjs — economy Task 8: the store keeps the paid kits
// ({k:"kit"}) and the missions ({k:"mission"}, {k:"dropMission"}); they are
// read with loadKits() / loadMissions() (coordinator ruling: like profiles,
// loadAll keeps its keys). PlayerMove adds a guest's kit to the account's,
// capped by the shop limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { openStore } = require("../relay-store.cjs");
const { checkOp } = require("../server/store/store-data.cjs");
const { refsOfOps, toDoc, dataOf } = require("../server/store/firestore-layout.cjs");
const { PlayerMove } = require("../server/identity/player-move.cjs");

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pac-eco-")), "world.json");
// artifacts T10: a kit is {pack, hp, rescue}; a bombs slot is capped at the catalog row's max
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const BOMB_MAX = CATALOG.types.bombs.max;
const KIT = (bombs, rescue, hp = 5) => ({
  pack: bombs ? [{ type: "bombs", count: bombs, left: null, hp: null }] : [], hp, rescue });

test("memory store round-trips kits and missions", async () => {
  const s = openStore({});
  const m = { kind: "parcel", from: "MAZE-1", to: "MAZE-2", pay: 40, nested: { a: [1, 2] } };
  await s.commit([{ k: "kit", pid: "u1", kit: KIT(2, 1) },
                  { k: "mission", id: "m-1", m }, { k: "mission", id: "m-2", m: { kind: "x" } }]);
  assert.deepEqual(await s.loadKits(), { u1: KIT(2, 1) });
  assert.deepEqual(await s.loadMissions(), { "m-1": m, "m-2": { kind: "x" } });
  await s.commit([{ k: "dropMission", id: "m-2" }]);
  assert.deepEqual(Object.keys(await s.loadMissions()), ["m-1"]);
  assert.deepEqual(Object.keys(await s.loadAll()).sort(), ["known", "records", "squares", "wallets"]);
  // the file adapter keeps them too
  const p = tmpFile();
  const f = openStore({ path: p, flushMs: 5 });
  await f.commit([{ k: "kit", pid: "u1", kit: KIT(1, 0) }, { k: "mission", id: "m-1", m }]);
  await f.close();
  const g = openStore({ path: p });
  assert.deepEqual(await g.loadKits(), { u1: KIT(1, 0) });
  assert.deepEqual(await g.loadMissions(), { "m-1": m });
  await g.close();
});

test("JSON file without the sections loads", async () => {
  const p = tmpFile();
  const old = { v: 1, squares: {}, records: {}, known: { a: ["0,0"] }, wallets: {} };
  fs.writeFileSync(p, JSON.stringify(old));
  const s = openStore({ path: p, flushMs: 5 });
  assert.deepEqual(await s.loadKits(), {});
  assert.deepEqual(await s.loadMissions(), {});
  assert.deepEqual((await s.loadAll()).known, { a: ["0,0"] });
  await s.putKnown("a", ["1,1"]);
  await s.close();
  const j = JSON.parse(fs.readFileSync(p, "utf8"));
  assert.equal("kits" in j, false, "empty sections are not written");
  assert.equal("missions" in j, false);
});

test("bad kit op is refused by checkOp", async () => {
  const kit = (k) => ({ k: "kit", pid: "u1", kit: k });
  assert.equal(checkOp(kit(KIT(1, 0))), null);
  // artifacts T10: a kit op is {pack, hp, rescue}; the old {bombs, rescue} is refused
  for (const bad of [{ bombs: 1, rescue: 0 }, { pack: [{ type: "bombs", count: -1 }], hp: 5, rescue: 0 },
                     { pack: [{ type: 3, count: 1 }], hp: 5, rescue: 0 }, { pack: [], hp: 1.5, rescue: 0 },
                     { pack: [], hp: 5, rescue: -2 }, { pack: "x", hp: 5, rescue: 0 }, { pack: [], hp: 5 },
                     null, [1, 0]]) {
    assert.notEqual(checkOp(kit(bad)), null, JSON.stringify(bad));
  }
  assert.notEqual(checkOp({ k: "kit", pid: "", kit: KIT(0, 0) }), null);
  assert.equal(checkOp({ k: "mission", id: "m_1-A", m: {} }), null);
  for (const id of ["", "a/b", "a b", "x".repeat(65), 7, null, "__proto__.x"]) {
    assert.notEqual(checkOp({ k: "mission", id, m: {} }), null, String(id));
    assert.notEqual(checkOp({ k: "dropMission", id }), null, String(id));
  }
  for (const m of [null, [], "m", 3, new Map()]) assert.notEqual(checkOp({ k: "mission", id: "m1", m }), null);
  const s = openStore({});
  await assert.rejects(s.commit([{ k: "kit", pid: "u1", kit: KIT(1, 0) }, kit({ pack: [], hp: 5, rescue: -1 })]),
                       /bad op 1/);
  assert.deepEqual(await s.loadKits(), {}, "all or nothing");
});

test("dropPlayer removes the kit", async () => {
  const s = openStore({});
  await s.commit([{ k: "kit", pid: "g-a", kit: KIT(1, 1) },
                  { k: "kit", pid: "u1", kit: KIT(2, 0) }]);
  await s.commit([{ k: "dropPlayer", pid: "g-a" }]);
  assert.deepEqual(await s.loadKits(), { u1: KIT(2, 0) });
});

// PlayerMove over fakes: nothing to move but the kit
function mover({ store, kits }) {
  const none = () => [];
  const rooms = { values: () => [], nickRoom: () => undefined };
  return new PlayerMove({
    grid: { moveOwner: none }, records: { moveOwner: none }, knowledge: { moveList: none },
    wallets: { moveAll: () => 0 }, homes: { homeSq: () => null }, vacancy: { forget() {} },
    store, rooms, clients: none, tagOf: (c) => "tag-" + c, onStoreErr: () => (e) => { throw e; },
    kits, nums: { SHOP_RESCUE_MAX: 2, HERO_HP_MAX: 8 },
  });
}
function fakeKits(seed) {
  const m = new Map(Object.entries(seed));
  return { m, kitOf: (pid) => (m.has(pid) ? { ...m.get(pid) } : null),
           moveKit: (from, to, kit) => { m.delete(from); m.set(to, kit); } };
}

test("PlayerMove adds the guest kit to the account's, capped", async () => {
  const store = openStore({});
  const seed = { "g-a": KIT(6, 1), u1: KIT(6, 0) };
  await store.commit(Object.entries(seed).map(([pid, kit]) => ({ k: "kit", pid, kit })));
  const kits = fakeKits(seed);
  await mover({ store, kits }).move("g-a", "u1");
  // the kits are summed: hp 5 + 5 capped at HERO_HP_MAX (8 here)
  assert.deepEqual(kits.kitOf("u1"), KIT(BOMB_MAX, 1, 8));
  assert.equal(kits.kitOf("g-a"), null);
  assert.deepEqual(await store.loadKits(), { u1: KIT(BOMB_MAX, 1, 8) });
  // rescue capped by SHOP_RESCUE_MAX; an account with no kit takes the guest's
  // (its hp as it is: NO_KIT adds nothing)
  const k2 = fakeKits({ "g-b": KIT(1, 5) });
  await mover({ store, kits: k2 }).move("g-b", "u2");
  assert.deepEqual(k2.kitOf("u2"), KIT(1, 2));
  // no collaborator: no kit op
  const ops = mover({ store, kits: undefined }).opsOf("g-c", "u3", { squares: [], recs: [], cells: [], delta: 0 });
  assert.equal(ops.some((op) => op.k === "kit"), false);
});

test("firestore layout puts kit on the player doc", () => {
  const read = { players: [["u1", { known: ["0,0"], kit: KIT(2, 1) }]],
                 missions: [["m-1", { kind: "parcel", path: { $a: [1, 2] } }]] };
  const data = dataOf(read);
  assert.deepEqual({ ...data.kits }, { u1: KIT(2, 1) });
  assert.deepEqual(data.missions["m-1"], { kind: "parcel", path: [1, 2] });
  const refs = refsOfOps([{ k: "kit", pid: "u1", kit: KIT(0, 0) },
                          { k: "mission", id: "m-1", m: {} }, { k: "dropMission", id: "m-2" }]);
  assert.deepEqual(refs.map((r) => r.key), ["players/u1", "missions/m-1", "missions/m-2"]);
  assert.deepEqual(toDoc(data, refs[0]), { known: ["0,0"], kit: KIT(2, 1) });
  assert.deepEqual(toDoc(data, refs[1]), { kind: "parcel", path: [1, 2] });
  assert.equal(toDoc(data, refs[2]), null, "a missing mission deletes its doc");
  // a player with only a kit still has a doc; without it, none
  data.known = Object.create(null);
  assert.deepEqual(toDoc(data, refs[0]), { kit: KIT(2, 1) });
  delete data.kits.u1;
  assert.equal(toDoc(data, refs[0]), null);
});

// ---- a fake Firestore (docs "col/id" -> data; paged reads; batches)
function fakeDb() {
  const docs = new Map(), stats = { reads: 0 };
  const query = (col, after, n) => ({
    orderBy: () => query(col, after, n),
    startAfter: (a) => query(col, a, n),
    limit: (k) => query(col, after, k),
    get: async () => {
      stats.reads++;
      const ids = [...docs.keys()].filter((k) => k.startsWith(col + "/")).map((k) => k.slice(col.length + 1))
        .sort().filter((id) => after === null || id > after).slice(0, n);
      return { docs: ids.map((id) => ({ id, data: () => structuredClone(docs.get(col + "/" + id)) })) };
    },
  });
  return { docs, stats,
    collection: (col) => ({ ...query(col, null, Infinity), doc: (id) => ({ col, id }) }),
    batch: () => {
      const ops = [];
      return { set: (r, d) => ops.push([r, structuredClone(d)]), delete: (r) => ops.push([r, null]),
               commit: async () => {
                 for (const [r, d] of ops) { if (d === null) docs.delete(r.col + "/" + r.id); else docs.set(r.col + "/" + r.id, d); }
               } };
    } };
}
const fsOn = (db) => openStore({ db, documentId: () => "__name__", log: () => {} });

test("firestore store: kit on the player doc, missions in their own collection, read on demand", async () => {
  const db = fakeDb();
  const a = fsOn(db);
  await a.loadAll();
  await a.loadMissions();
  await a.commit([{ k: "kit", pid: "u1", kit: KIT(2, 1) }, { k: "mission", id: "m-1", m: { kind: "p" } },
                  { k: "mission", id: "m-2", m: { kind: "q" } }]);
  await a.commit([{ k: "dropMission", id: "m-2" }]);
  assert.deepEqual(db.docs.get("players/u1"), { kit: KIT(2, 1) });
  assert.deepEqual([...db.docs.keys()].filter((k) => k.startsWith("missions/")), ["missions/m-1"]);
  await a.close();
  const b = fsOn(db);
  await b.loadAll();
  const reads = db.stats.reads;
  assert.deepEqual(await b.loadKits(), { u1: KIT(2, 1) });
  assert.equal(db.stats.reads, reads, "loadKits reads the mirror");
  assert.deepEqual(await b.loadMissions(), { "m-1": { kind: "p" } });
  assert.equal(db.stats.reads, reads + 1, "loadMissions reads its collection once");
  await b.loadMissions();
  assert.equal(db.stats.reads, reads + 1);
  await b.close();
});

test("import-db restores kits and missions and drops missions not in the backup", async () => {
  const { importDb } = require("../tools/import-db.cjs");
  const db = fakeDb();
  const old = fsOn(db);
  await old.loadAll();
  await old.commit([{ k: "mission", id: "gone", m: {} }]);
  await old.close();
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pac-eco-")), "b.json");
  fs.writeFileSync(file, JSON.stringify({ v: 1, squares: {}, records: {}, known: {}, wallets: {},
                                          kits: { u1: KIT(1, 2) }, missions: { "m-1": { kind: "p" } } }));
  const lines = [];
  await importDb({ argv: ["--in", file, "--confirm"], env: { PAC_FIREBASE_PROJECT: "demo-x" }, fs,
                   log: (m) => lines.push(m), openTarget: () => ({ store: fsOn(db) }) });   // T7: the target is {store, sides, budget}
  assert.match(lines.join("\n"), /1 players, 1 missions; dropped 0 records, 0 players, 1 missions/);
  const back = fsOn(db);
  await back.loadAll();
  assert.deepEqual(await back.loadKits(), { u1: KIT(1, 2) });
  assert.deepEqual(await back.loadMissions(), { "m-1": { kind: "p" } });
  await back.close();
});
