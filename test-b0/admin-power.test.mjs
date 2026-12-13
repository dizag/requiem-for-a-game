// test-b0/admin-power.test.mjs — the admin's restart and world wipe (owner
// 2026-12-13): the wipe empties the world in the store in one commit, then the
// relay saves and exits; a refused commit keeps it up; only sure:true wipes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { AdminPower, wipeOps } = require("../server/admin/admin-power.cjs");
const { AdminFeed } = require("../server/admin/admin-feed.cjs");
const { openStore } = require("../relay-store.cjs");

const fakeClock = () => { const due = []; return { due, setTimeout: (f) => due.push(f), run(){ due.splice(0).forEach((f) => f()); } }; };

test("wipeOps frees every square, drops every record, empties every known list", () => {
  const ops = wipeOps({ squares: [{ x: 1, y: 2 }], records: [{ code: "A" }], known: { p1: ["1,2"] }, wallets: { p1: 5 } });
  assert.deepEqual(ops, [{ k: "dropSquare", x: 1, y: 2 }, { k: "dropRecord", code: "A" }, { k: "known", pid: "p1", cells: [] }]);
  assert.deepEqual(wipeOps({}), []);
});

test("the wipe on a real memory store: the world is empty, wallets stay, then exit(0)", async () => {
  const store = openStore({});
  await store.putSquare({ x: 0, y: 0, owner: "p1", code: "Q" });
  await store.putRecord({ code: "Q", cid: "p1", x: 0, y: 0 });
  await store.commit([{ k: "known", pid: "p1", cells: ["0,0"] }, { k: "points", pid: "p1", delta: 7, why: "t" }]);
  const clock = fakeClock(); const exits = [];
  const p = new AdminPower({ store, clock, downMs: 1, log: () => {}, exit: (c) => exits.push(c) });
  assert.deepEqual(await p.wipe(), { squares: 1, records: 1 });
  assert.equal(await p.wipe(), null, "a second press while going");
  const all = await store.loadAll();
  assert.deepEqual([all.squares, all.records, all.known.p1, all.wallets.p1], [[], [], [], 7]);
  clock.run(); await new Promise((r) => setImmediate(r));
  assert.deepEqual(exits, [0]);
});

test("a refused commit keeps the relay up and lets a later press try again", async () => {
  const store = { loadAll: async () => ({ squares: [] }), commit: async () => { throw new Error("no"); }, close: async () => {} };
  const clock = fakeClock();
  const p = new AdminPower({ store, clock, downMs: 1, log: () => {}, exit: () => assert.fail("exit") });
  await assert.rejects(p.wipe());
  assert.equal(clock.due.length, 0);
  assert.equal(p.restart(), true);
  assert.equal(p.restart(), false);
});

function feedWith(power){
  const sent = [];
  const ws = { readyState: 1, send: (s) => sent.push(JSON.parse(s)) };
  const feed = new AdminFeed({ pass: "x", relayNums: {}, std: "", registry: new Map(), records: {}, power });
  return { feed, ws, sent };
}

test("adminRestart and adminWipe answer adminDown; the wipe needs sure:true", async () => {
  const calls = [];
  const power = { restart: () => (calls.push("r"), true), wipe: async () => (calls.push("w"), { squares: 3, records: 2 }) };
  const { feed, ws, sent } = feedWith(power);
  assert.equal(feed.handles("adminRestart") && feed.handles("adminWipe"), true);
  feed.handle(ws, { t: "adminRestart" });
  await feed.handle(ws, { t: "adminWipe" });
  await feed.wipe(ws, { t: "adminWipe", sure: true });
  assert.deepEqual(calls, ["r", "w"]);
  assert.deepEqual(sent, [{ t: "adminDown", what: "restart", ok: true },
                          { t: "adminDown", what: "wipe", ok: false, why: "sure" },
                          { t: "adminDown", what: "wipe", ok: true, squares: 3, records: 2 }]);
});

test("a store refusal answers why:store", async () => {
  const { feed, ws, sent } = feedWith({ restart: () => false, wipe: async () => { throw new Error("x"); } });
  await feed.wipe(ws, { sure: true });
  feed.restart(ws);
  assert.deepEqual(sent, [{ t: "adminDown", what: "wipe", ok: false, why: "store" },
                          { t: "adminDown", what: "restart", ok: false, why: "busy" }]);
});
