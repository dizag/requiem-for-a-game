// store-port.test.mjs — containers-login Task 1: the storage port grows
// player profiles, an all-or-nothing commit(ops) and a paged exportPage.
// Every case runs on the memory store and on a JSON-file store in a temp dir.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { openStore } = require("../relay-store.cjs");
const N = require("../src/config/relay-numbers.cjs");

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pac-port-")), "world.json");
const sqAt = (x, y) => ({ x, y, code: "MAZE-0000000" + (x + 1), form: "f1", owner: null, seed: 7, gen: 0, idx: x, fee: null });
const sq = sqAt(0, 0);
const profile = (extra = {}) => ({
  lastSeen: 1000,
  stats: { games: 1, wins: 0, deaths: 2, conquests: 0, defended: 0, transitsPaid: 0, transitsEarned: 0 },
  history: [{ code: "MAZE-00000001", x: 0, y: 0, kind: "won", at: 900 }],
  achievements: [{ id: "first", at: 950 }],
  ...extra,
});
const P = profile();

const KINDS = {
  memory: () => openStore({}),
  file: () => openStore({ path: tmpFile(), flushMs: 5 }),
};

for (const [kind, open] of Object.entries(KINDS)) {
  test(kind + ": profiles round-trip and stay out of loadAll", async () => {
    const s = open();
    assert.equal(await s.getProfile("u1"), null);
    await s.putProfile("u1", P);
    assert.deepEqual(await s.getProfile("u1"), P);
    assert.deepEqual(await s.loadProfiles(), { u1: P });
    assert.deepEqual(Object.keys(await s.loadAll()).sort(), ["known", "records", "squares", "wallets"]);
    await assert.rejects(s.putProfile("u2", { lastSeen: 1 }), Error);
    await assert.rejects(s.putProfile("", P), Error);
    await s.close();
  });

  test(kind + ": commit applies all ops", async () => {
    const s = open();
    await s.commit([{ k: "square", sq }, { k: "points", pid: "u1", delta: 5, why: "login", ref: "g-x" },
                    { k: "record", rec: { code: "MAZE-00000001", owner: "u1" } },
                    { k: "known", pid: "u1", cells: ["0,0"] }, { k: "profile", pid: "u1", p: P }]);
    assert.equal((await s.getWallet("u1")).points, 5);
    assert.equal((await s.getLedger("u1")).at(-1).why, "login");
    assert.equal((await s.getLedger("u1")).at(-1).ref, "g-x");
    const all = await s.loadAll();
    assert.deepEqual(all.squares, [sq]);
    assert.deepEqual(all.records, [{ code: "MAZE-00000001", owner: "u1" }]);
    assert.deepEqual(await s.getKnown("u1"), ["0,0"]);
    assert.deepEqual(await s.getProfile("u1"), P);
    await s.commit([{ k: "dropRecord", code: "MAZE-00000001" }]);
    assert.deepEqual((await s.loadAll()).records, []);
    await s.close();
  });

  test(kind + ": commit with one bad op changes nothing", async () => {
    const s = open();
    await assert.rejects(s.commit([{ k: "points", pid: "u1", delta: 1, why: "w", ref: "r" }, { k: "nope" }]), /bad op 1/);
    assert.equal((await s.getWallet("u1")).points, 0);
    assert.deepEqual(await s.getLedger("u1"), []);
    // a later op that would take the balance below 0 also refuses the whole commit
    await s.addPoints("u1", 3, "earned", null);
    await assert.rejects(s.commit([{ k: "square", sq }, { k: "points", pid: "u1", delta: -2, why: "w", ref: null },
                                   { k: "points", pid: "u1", delta: -2, why: "w", ref: null }]), /bad op 2/);
    assert.deepEqual((await s.loadAll()).squares, []);
    assert.equal((await s.getWallet("u1")).points, 3);
    // a bad shape in any kind is refused before anything is applied
    for (const bad of [{ k: "square", sq: { x: 0 } }, { k: "record", rec: {} }, { k: "dropRecord", code: 1 },
                       { k: "known", pid: "u1", cells: [1] }, { k: "points", pid: "u1", delta: 1.5, why: "w" },
                       { k: "dropPlayer", pid: "" }, { k: "profile", pid: "u1", p: {} }, null, "x"])
      await assert.rejects(s.commit([{ k: "profile", pid: "u9", p: P }, bad]), /bad op 1/, JSON.stringify(bad));
    assert.equal(await s.getProfile("u9"), null);
    await assert.rejects(s.commit("nope"), Error);
    await s.close();
  });

  test(kind + ": dropPlayer removes known, wallet and profile", async () => {
    const s = open();
    await s.commit([{ k: "known", pid: "g1", cells: ["0,0"] }, { k: "points", pid: "g1", delta: 7, why: "earned", ref: null },
                    { k: "profile", pid: "g1", p: P }, { k: "profile", pid: "u2", p: P }]);
    await s.commit([{ k: "points", pid: "u2", delta: 7, why: "login", ref: "g1" }, { k: "dropPlayer", pid: "g1" }]);
    assert.deepEqual(await s.getKnown("g1"), []);
    assert.deepEqual(await s.getWallet("g1"), { points: 0 });
    assert.deepEqual(await s.getLedger("g1"), []);
    assert.equal(await s.getProfile("g1"), null);
    assert.deepEqual(Object.keys(await s.loadProfiles()), ["u2"]);
    assert.deepEqual((await s.loadAll()).wallets, { u2: 7 });
    await s.close();
  });

  test(kind + ": exportPage pages in key order", async () => {
    const s = open();
    for (const x of [4, 2, 0, 3, 1]) await s.putSquare(sqAt(x, 0));
    const a = await s.exportPage("squares", null, 2);
    assert.equal(a.items.length, 2);
    assert.ok(a.next);
    const b = await s.exportPage("squares", a.next, 2);
    const c = await s.exportPage("squares", b.next, 2);
    assert.equal(c.items.length, 1);
    assert.equal(c.next, null);
    assert.deepEqual([...a.items, ...b.items, ...c.items].map(([k]) => k), ["0,0", "1,0", "2,0", "3,0", "4,0"]);
    assert.deepEqual(a.items[0], ["0,0", sqAt(0, 0)]);
    await s.commit([{ k: "points", pid: "u1", delta: 2, why: "earned", ref: null }, { k: "profile", pid: "u1", p: P }]);
    const w = await s.exportPage("wallets", null, 10);
    assert.equal(w.items[0][1].points, 2);
    assert.equal(w.items[0][1].ledger.length, 1);
    assert.deepEqual(await s.exportPage("profiles", null, 10), { items: [["u1", P]], next: null });
    assert.deepEqual(await s.exportPage("records", null, 10), { items: [], next: null });
    await s.close();
  });

  test(kind + ": exportPage caps limit at EXPORT_PAGE_MAX and refuses unknown sections", async () => {
    const s = open();
    const ops = [];
    for (let i = 0; i <= N.EXPORT_PAGE_MAX; i++) ops.push({ k: "record", rec: { code: "C" + String(i).padStart(5, "0") } });
    await s.commit(ops);
    const a = await s.exportPage("records", null, N.EXPORT_PAGE_MAX * 10);
    assert.equal(a.items.length, N.EXPORT_PAGE_MAX);
    assert.equal(a.next, "C" + String(N.EXPORT_PAGE_MAX - 1).padStart(5, "0"));
    const b = await s.exportPage("records", a.next, N.EXPORT_PAGE_MAX * 10);
    assert.equal(b.items.length, 1);
    assert.equal(b.next, null);
    for (const section of ["nope", "__proto__", "v"]) await assert.rejects(s.exportPage(section, null, 5), /section/);
    await assert.rejects(s.exportPage("records", null, 0), Error);
    await s.close();
  });

  test(kind + ": profile history is capped at HISTORY_KEEP, achievements at ACHIEVEMENTS_KEEP", async () => {
    const s = open();
    const history = [], achievements = [];
    for (let i = 0; i < N.HISTORY_KEEP + 5; i++) history.push({ code: "C" + i, x: i, y: 0, kind: "lost", at: i });
    for (let i = 0; i < N.ACHIEVEMENTS_KEEP + 3; i++) achievements.push({ id: "a" + i, at: i });
    await s.putProfile("u1", profile({ history, achievements }));
    let p = await s.getProfile("u1");
    assert.equal(p.history.length, N.HISTORY_KEEP);
    assert.equal(p.history[0].at, 5, "the newest are kept");
    assert.equal(p.history.at(-1).at, N.HISTORY_KEEP + 4);
    assert.equal(p.achievements.length, N.ACHIEVEMENTS_KEEP);
    assert.equal(p.achievements[0].at, 3);
    await s.commit([{ k: "profile", pid: "u2", p: profile({ history, achievements }) }]);
    p = await s.getProfile("u2");
    assert.equal(p.history.length, N.HISTORY_KEEP);
    assert.equal(p.achievements.length, N.ACHIEVEMENTS_KEEP);
    assert.equal(history.length, N.HISTORY_KEEP + 5, "the caller's profile is not changed");
    await s.close();
  });
}

test("relay numbers carry the store caps", () => {
  assert.equal(N.HISTORY_KEEP, 200);
  assert.equal(N.ACHIEVEMENTS_KEEP, 500);
  assert.equal(N.EXPORT_PAGE_MAX, 1000);
});

test("file without profiles loads; file written without profiles has no profiles key", async () => {
  const p = tmpFile();
  fs.writeFileSync(p, '{"v":1,"squares":{},"records":{},"known":{},"wallets":{}}');
  const a = openStore({ path: p, flushMs: 5 });
  assert.deepEqual(await a.loadProfiles(), {});
  await a.putSquare(sq);
  await a.close();
  // byte-identical to the format before profiles
  assert.equal(fs.readFileSync(p, "utf8"),
               JSON.stringify({ v: 1, squares: { "0,0": sq }, records: {}, known: {}, wallets: {} }));
  // a profile is written as the last section and survives a reopen
  const b = openStore({ path: p, flushMs: 5 });
  await b.putProfile("u1", P);
  await b.close();
  const j = JSON.parse(fs.readFileSync(p, "utf8"));
  assert.deepEqual(Object.keys(j), ["v", "squares", "records", "known", "wallets", "profiles"]);
  const c = openStore({ path: p, flushMs: 5 });
  assert.deepEqual(await c.getProfile("u1"), P);
  // the last profile gone: the key goes too
  await c.commit([{ k: "dropPlayer", pid: "u1" }]);
  await c.close();
  assert.equal("profiles" in JSON.parse(fs.readFileSync(p, "utf8")), false);
});

test("a file with a malformed profile is refused and left untouched", async () => {
  const p = tmpFile();
  const text = '{"v":1,"squares":{},"records":{},"known":{},"wallets":{},"profiles":{"u1":{"lastSeen":"x"}}}';
  fs.writeFileSync(p, text);
  const s = openStore({ path: p, flushMs: 5 });
  await assert.rejects(s.loadProfiles(), /profile/);
  await assert.rejects(s.loadAll(), /profile/);
  await s.close();
  assert.equal(fs.readFileSync(p, "utf8"), text);
});

test("client-chosen pids stay plain keys in profiles", async () => {
  const s = openStore({});
  await s.putProfile("__proto__", P);
  const all = await s.loadProfiles();
  assert.ok(Object.prototype.hasOwnProperty.call(all, "__proto__"));
  assert.deepEqual(all["__proto__"], P);
  assert.equal(({}).lastSeen, undefined);
  await s.commit([{ k: "dropPlayer", pid: "constructor" }]);
  assert.deepEqual(await s.getProfile("__proto__"), P);
});
