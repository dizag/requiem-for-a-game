// store.test.mjs — the storage controller (relay-store.cjs, world-map Task 4):
// one async port, a memory adapter (no PAC_DATA) and a JSON-file adapter
// (temp dir only; never the repo's data or a real PAC_DATA path).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { openStore } = require("../relay-store.cjs");

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pac-store-")), "world.json");
const sq = (x, y, extra = {}) =>
  ({ x, y, code: "MAZE-0000000" + (x + 1), form: "f1", owner: null, seed: 7, gen: 0, idx: x, fee: null, ...extra });
const rec = { code: "MAZE-00000001", owner: "cid-a", snap: { dots: [1, 2] } };

// a real fs whose promise-side calls go through `wrap` (counting, stalling, failing)
function fakeFs(wrap = {}) {
  const promises = {
    open: async (p, flags) => {
      const h = await fs.promises.open(p, flags);
      return {
        writeFile: wrap.writeFile ? (d) => wrap.writeFile(h, d) : (d) => h.writeFile(d),
        sync: () => h.sync(),
        close: () => h.close(),
      };
    },
    rename: wrap.rename || ((a, b) => fs.promises.rename(a, b)),
  };
  return { readFileSync: (...a) => fs.readFileSync(...a), promises };
}

test("memory store round-trips", async () => {
  const s = openStore({});
  await s.putSquare(sq(0, 0));
  await s.putSquare(sq(1, 0, { owner: "cid-a" }));
  await s.putRecord(rec);
  await s.putKnown("cid-a", ["0,0", "1,0"]);
  const all = await s.loadAll();
  assert.deepEqual(all.squares, [sq(0, 0), sq(1, 0, { owner: "cid-a" })]);
  assert.deepEqual(all.records, [rec]);
  assert.deepEqual(all.known, { "cid-a": ["0,0", "1,0"] });
  assert.deepEqual(await s.getKnown("cid-a"), ["0,0", "1,0"]);
  assert.deepEqual(await s.getKnown("cid-b"), []);
  await s.dropRecord(rec.code);
  assert.deepEqual((await s.loadAll()).records, []);
  await s.close();
});

test("a square without a fee gets the null fee slot", async () => {
  const s = openStore({});
  const { fee, ...bare } = sq(2, 3);
  await s.putSquare(bare);
  assert.equal((await s.loadAll()).squares[0].fee, null);
});

test("wallet adds and refuses below zero", async () => {
  const s = openStore({});
  assert.deepEqual(await s.getWallet("cid-a"), { points: 0 });
  assert.equal(await s.addPoints("cid-a", 150, "earned", "MAZE-00000001"), 150);
  assert.equal(await s.addPoints("cid-a", -100, "fee", "MAZE-00000002"), 50);
  await assert.rejects(s.addPoints("cid-a", -60, "fee", "MAZE-00000002"), Error);
  assert.deepEqual(await s.getWallet("cid-a"), { points: 50 });
  const led = await s.getLedger("cid-a");
  assert.equal(led.length, 2);
  assert.deepEqual(led.map(({ delta, why, ref }) => ({ delta, why, ref })), [
    { delta: 150, why: "earned", ref: "MAZE-00000001" },
    { delta: -100, why: "fee", ref: "MAZE-00000002" },
  ]);
  assert.ok(led.every((e) => Number.isInteger(e.at)));
  await assert.rejects(s.addPoints("cid-a", 1.5, "earned", null), Error);
});

test("ledger keeps the last N", async () => {
  const s = openStore({ ledgerKeep: 3 });
  for (let i = 1; i <= 5; i++) await s.addPoints("cid-a", i, "earned", "r" + i);
  assert.deepEqual((await s.getLedger("cid-a")).map((e) => e.delta), [3, 4, 5]);
  assert.deepEqual(await s.getWallet("cid-a"), { points: 15 });
});

test("json store survives reopen", async () => {
  const p = tmpFile();
  const a = openStore({ path: p, flushMs: 20 });
  await a.putSquare(sq(0, 0));
  await a.putSquare(sq(1, 0, { owner: "cid-a", fee: 250 }));
  await a.putRecord(rec);
  await a.putKnown("cid-a", ["0,0"]);
  await a.addPoints("cid-a", 300, "earned", "MAZE-00000001");
  await a.addPoints("cid-a", -100, "fee", "MAZE-00000002");
  const put = await a.loadAll();
  const led = await a.getLedger("cid-a");
  await a.close();
  const j = JSON.parse(fs.readFileSync(p, "utf8"));
  assert.equal(j.v, 1);
  assert.deepEqual(Object.keys(j.squares), ["0,0", "1,0"]);
  assert.equal(j.wallets["cid-a"].points, 200);
  assert.ok(!fs.existsSync(p + ".tmp"));
  const b = openStore({ path: p, flushMs: 20 });
  assert.deepEqual(await b.loadAll(), put);
  assert.deepEqual(await b.getWallet("cid-a"), { points: 200 });
  assert.deepEqual(await b.getLedger("cid-a"), led);
  await b.close();
});

test("puts coalesce", async () => {
  const p = tmpFile();
  let renames = 0;
  const s = openStore({ path: p, flushMs: 40, fs: fakeFs({
    rename: (a, b) => { renames++; return fs.promises.rename(a, b); } }) });
  for (let i = 0; i < 100; i++) await s.putSquare(sq(i, 0));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(renames, 1);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(p, "utf8")).squares).length, 100);
  await s.close();
  assert.equal(renames, 1, "close with nothing dirty writes nothing");
});

test("put does not wait for the disk", async () => {
  const p = tmpFile();
  const s = openStore({ path: p, flushMs: 1, fs: fakeFs({ writeFile: () => new Promise(() => {}) }) });
  await s.putSquare(sq(0, 0));
  await new Promise((r) => setTimeout(r, 10));   // a write is now stuck in flight
  const t0 = Date.now();
  await s.putSquare(sq(1, 0));
  await s.addPoints("cid-a", 5, "earned", null);
  assert.ok(Date.now() - t0 < 50);
});

test("crash mid-write keeps the old file", async () => {
  const p = tmpFile();
  const old = openStore({ path: p, flushMs: 10 });
  await old.putSquare(sq(0, 0));
  await old.close();
  const before = fs.readFileSync(p);
  const s = openStore({ path: p, flushMs: 10, fs: fakeFs({
    rename: async () => { throw new Error("power cut"); } }) });
  await s.putSquare(sq(5, 5));
  await assert.rejects(s.flush(), /power cut/);
  assert.ok(fs.existsSync(p + ".tmp"), "the .tmp was written");
  assert.deepEqual(fs.readFileSync(p), before);
  await s.close().catch(() => {});
  const again = openStore({ path: p });
  assert.deepEqual((await again.loadAll()).squares, [sq(0, 0)]);
  await again.close();
});

test("corrupt file refuses and keeps bytes", async () => {
  const p = tmpFile();
  fs.writeFileSync(p, "{");
  const s = openStore({ path: p, flushMs: 1 });
  await assert.rejects(s.loadAll(), (e) => e instanceof Error && e.message.includes(p));
  await assert.rejects(s.putSquare(sq(0, 0)), (e) => e.message.includes(p));
  await assert.rejects(s.flush(), (e) => e.message.includes(p));
  await new Promise((r) => setTimeout(r, 20));
  await s.close();
  assert.equal(fs.readFileSync(p, "utf8"), "{");
  assert.ok(!fs.existsSync(p + ".tmp"));
});

test("no PAC_DATA, no disk", async () => {
  const touch = new Proxy({}, { get: (_, k) => { throw new Error("fs touched: " + String(k)); } });
  const s = openStore({ flushMs: 1, fs: touch });
  await s.putSquare(sq(0, 0));
  await s.putRecord(rec);
  await s.putKnown("cid-a", ["0,0"]);
  await s.addPoints("cid-a", 10, "earned", null);
  await new Promise((r) => setTimeout(r, 10));
  await s.flush();
  await s.close();
  assert.equal((await s.loadAll()).squares.length, 1);
});

// fix round 1: a player id or a code comes from the client; "__proto__" and
// "constructor" are plain keys, never a way to Object.prototype
const EVIL = ["__proto__", "constructor", "hasOwnProperty", "toString"];

test("client-chosen keys stay plain keys (memory)", async () => {
  const s = openStore({});
  for (const pid of EVIL) {
    assert.deepEqual(await s.getWallet(pid), { points: 0 }, pid + " unknown wallet");
    assert.deepEqual(await s.getKnown(pid), [], pid + " unknown known");
    assert.deepEqual(await s.getLedger(pid), [], pid + " unknown ledger");
    assert.equal(await s.addPoints(pid, 5, "earned", null), 5, pid);
    await s.putKnown(pid, ["1,2"]);
    assert.deepEqual(await s.getKnown(pid), ["1,2"], pid);
    await s.putRecord({ code: pid, owner: pid });
  }
  assert.equal(({}).points, undefined, "Object.prototype untouched");
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, "points"), false);
  const all = await s.loadAll();
  assert.deepEqual(Object.keys(all.known).sort(), [...EVIL].sort());
  assert.ok(Object.prototype.hasOwnProperty.call(all.known, "__proto__"));
  assert.deepEqual(all.known["__proto__"], ["1,2"]);
  assert.equal(Object.getPrototypeOf(all.known), Object.prototype);
  assert.deepEqual(all.records.map((r) => r.code).sort(), [...EVIL].sort());
  await s.dropRecord("__proto__");
  assert.equal((await s.loadAll()).records.length, EVIL.length - 1);
});

test("client-chosen keys survive a reopen; a file cannot reach Object.prototype", async () => {
  const p = tmpFile();
  const a = openStore({ path: p, flushMs: 10 });
  await a.addPoints("__proto__", 7, "earned", null);
  await a.putKnown("__proto__", ["0,0"]);
  await a.close();
  const b = openStore({ path: p });
  assert.deepEqual(await b.getWallet("__proto__"), { points: 7 });
  assert.deepEqual(await b.getKnown("__proto__"), ["0,0"]);
  await b.close();
  // a hand-written file with "__proto__" / "constructor" keys in every section
  const q = tmpFile();
  fs.writeFileSync(q, '{"v":1,"squares":{"__proto__":{"x":0,"y":0,"fee":null}},' +
    '"records":{"constructor":{"code":"constructor"}},"known":{"__proto__":["0,0"]},' +
    '"wallets":{"__proto__":{"points":3,"ledger":[]},"constructor":{"points":4,"ledger":[]}}}');
  const c = openStore({ path: q });
  assert.deepEqual(await c.getWallet("__proto__"), { points: 3 });
  assert.deepEqual(await c.getWallet("constructor"), { points: 4 });
  assert.deepEqual(await c.getKnown("__proto__"), ["0,0"]);
  assert.equal(await c.addPoints("__proto__", 1, "earned", null), 4);
  assert.deepEqual((await c.loadAll()).records, [{ code: "constructor" }]);
  assert.equal(({}).points, undefined, "Object.prototype untouched");
  await c.close();
});

test("every method returns a Promise; a throw inside becomes a rejection", async () => {
  const s = openStore({});
  const bad = { x: 0, y: 0, f: () => {} };   // structuredClone cannot copy a function
  const r = s.putSquare(bad);
  assert.ok(r instanceof Promise);
  await assert.rejects(r, Error);
  for (const call of [() => s.putRecord({ code: "c", f: () => {} }), () => s.addPoints(null, 1, "earned", null),
                      () => s.getWallet(""), () => s.putKnown(42, []), () => s.getLedger(undefined)]) {
    const q = call();
    assert.ok(q instanceof Promise);
    await assert.rejects(q, Error);
  }
  assert.ok(s.close() instanceof Promise);
});
