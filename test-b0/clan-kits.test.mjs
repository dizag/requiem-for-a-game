// clan-kits.test.mjs — ClanKits: the relay's backpacks as the clan desk's
// kits port (clans part 2d, the store). The clans name players by pseudonym;
// the port turns one into the CID and reads / changes that KitBook kit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { ClanKits } = require("../server/clans/clan-kits.cjs");
const { CATALOG } = require("../src/plugins/artifacts/catalog.js");

// a KitBook stand-in: kitOf / save / takeOne / seatOf over a Map
function book(kits = {}, seated = []) {
  const m = new Map(Object.entries(kits));
  return {
    m,
    kitOf: (pid) => m.get(pid) || null,
    save: (pid, kit) => m.set(pid, kit),
    takeOne: (pid, type) => {
      const kit = m.get(pid), i = kit.pack.findIndex((s) => s.type === type);
      kit.pack[i].count -= 1;
      if (kit.pack[i].count === 0) kit.pack.splice(i, 1);
      return { type };
    },
    seatOf: (pid) => (seated.includes(pid) ? { r: {}, seat: 0 } : null),
  };
}
const ids = { cidOf: (p) => ({ "p-ana": "cid-ana", "p-bob": "cid-bob" })[p] || null };
const slot = (type, count, left = 5) => ({ type, count, left, hp: null, on: false });

test("pieceOf: the last piece keeps its wear, one of many is fresh; none -> null", () => {
  const k = new ClanKits({ kits: book({ "cid-ana": { pack: [slot("dash", 1, 2), slot("speed", 2, 2)], hp: 3, rescue: 0 } }), ids });
  assert.deepEqual(k.pieceOf("p-ana", "dash"), { type: "dash", left: 2, hp: null });
  const fresh = k.pieceOf("p-ana", "speed");
  assert.equal(fresh.type, "speed");
  assert.equal(fresh.left, CATALOG.types.speed.durTicks ?? null);
  assert.equal(k.pieceOf("p-ana", "shield"), null);
  assert.equal(k.pieceOf("p-bob", "dash"), null);
  assert.equal(k.pieceOf("p-zed", "dash"), null);
});

test("held, busy, fits", () => {
  const kits = book({ "cid-ana": { pack: [slot("dash", 1)], hp: 3, rescue: 0 } }, ["cid-bob"]);
  const k = new ClanKits({ kits, ids });
  assert.deepEqual(k.held("p-ana"), [{ type: "dash", count: 1 }]);
  assert.deepEqual(k.held("p-bob"), []);
  assert.equal(k.busy("p-bob"), true);
  assert.equal(k.busy("p-ana"), false);
  assert.equal(k.fits("p-bob", "dash"), true);
  const max = CATALOG.types.bombs.max;
  kits.save("cid-ana", { pack: [slot("bombs", max)], hp: 3, rescue: 0 });
  assert.equal(k.fits("p-ana", "bombs"), false);
  assert.equal(k.fits("p-ana", "dash"), true);
  assert.equal(k.fits("p-zed", "dash"), false, "no CID, no backpack");
});

test("give takes one piece out; take adds the piece with its wear", () => {
  const kits = book({ "cid-ana": { pack: [slot("dash", 1, 2)], hp: 3, rescue: 1 } });
  const k = new ClanKits({ kits, ids });
  k.give("p-ana", "dash");
  assert.deepEqual(kits.m.get("cid-ana").pack, []);
  k.take("p-bob", { type: "dash", left: 2, hp: null });
  const bob = kits.m.get("cid-bob");
  assert.deepEqual(bob.pack.map((s) => [s.type, s.count, s.left]), [["dash", 1, 2]]);
  k.take("p-ana", { type: "dash", left: 2, hp: null });
  assert.equal(kits.m.get("cid-ana").rescue, 1, "the rest of the kit stays");
});
