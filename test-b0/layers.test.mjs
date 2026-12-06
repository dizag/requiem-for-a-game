// layers.test.mjs — B0 Task 3: world state split into layers (spec §6).
// Each layer has serialize/restore/checksum; the registry orders them
// deps-first, then kind STATIC→DERIVED→EVENT→LIVE, then id (net-layers rule).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const Core = await import("./fixtures/core.mjs");
const { createLayerSet } = await import("../src/core/layers/registry.js");
const { scenarios } = require(path.join(ROOT, "tools/golden/scenarios.cjs"));
const { runScenario } = require(path.join(ROOT, "tools/golden/run.cjs"));

const IDS = ["terrain", "pickups", "actors", "effects", "ownership"];

for (const id of ["cl-pac-1", "cq-weave-9"]) {
  test("restore(serialize()) is exact after 500 ticks: " + id, () => {
    const sc = scenarios.find(s => s.id === id);
    const w = runScenario(Core, { ...sc, ticks: 500 }).world;
    const w2 = Core.createWorld(sc.opts);
    w2.restore(w.serialize());
    assert.equal(w2.tickHash(), w.tickHash());
    assert.deepEqual(w2.layerSums(), w.layerSums());
    assert.deepEqual(w2.layerChecksums(), w.layerChecksums());
    assert.equal(w2.serialize(), w.serialize());
    // B0 T7: a conquest world also has the towers plugin's layer;
    // siege Task 12: and the siege layer (conquest/owned family)
    // ambush-pincer Task 2: and ghost-orders' orders layer
    // bombs spec Ruling 1: STD carries the bombs layer (every mode)
    // world map Task 2: and the portals layer (every mode, like bombs)
    // artifacts Task 5: and the artifacts layer (every mode)
    // artifacts T7: the bombs layer is gone (the bombs live in artifacts)
    // owner 2026-11-29: and the spawn layer (conquest/owned family)
    const ids = sc.opts.mode === "conquest" ? [...IDS, "towers", "siege", "orders", "artifacts", "portals", "mission", "spawn", "tempo"] : [...IDS, "artifacts", "portals", "mission"];
    assert.deepEqual(Object.keys(w.layerSums()).sort(), [...ids].sort());
    // and the two keep running in step
    for (let t = 0; t < 200; t++) {
      w.stepTick(); w2.stepTick();
      assert.equal(w2.tickHash(), w.tickHash(), "tick " + t);
    }
    assert.deepEqual(w2.layerSums(), w.layerSums());
  });
}

test("changing one dot changes only the pickups sum", () => {
  const w = Core.createWorld({ seed: 1 });
  const a = w.layerSums();
  const k = w.dots.values().next().value;
  w.dots.delete(k);
  const b = w.layerSums();
  for (const id of IDS) {
    if (id === "pickups") assert.notEqual(b[id], a[id], id);
    else assert.equal(b[id], a[id], id);
  }
});

test("facade: reassigning w.dots stores into the pickups layer", () => {
  const w = Core.createWorld({ seed: 1 });
  const s = new Set([1001]);
  w.dots = s;
  assert.equal(w.dots, s);
  assert.equal(w.layerState.pickups.dots, s);
});

test("registry order: deps first, then kind, then id (fake dep layer)", () => {
  const fake = { id: "zz", kind: "STATIC", deps: ["actors"],
    init() {}, serialize() { return 0; }, restore() {}, checksum() { return 0; } };
  const set = createLayerSet([fake]);
  assert.deepEqual(set.list.map(l => l.id),
    ["terrain", "ownership", "pickups", "actors", "zz", "effects"]);
  assert.equal(set.byId.zz, fake);
  assert.deepEqual(createLayerSet().list.map(l => l.id),
    ["terrain", "ownership", "pickups", "actors", "effects"]);
  assert.throws(() => createLayerSet([{ ...fake, deps: ["nope"] }]), /непознат/);
  assert.throws(() => createLayerSet([{ ...fake, id: "actors" }]), /дуплиран/);
});

test("layer kinds are the spec's", () => {
  const k = Object.fromEntries(createLayerSet().list.map(l => [l.id, l.kind]));
  assert.deepEqual(k, { terrain: "STATIC", pickups: "LIVE", actors: "LIVE",
                        effects: "LIVE", ownership: "EVENT" });
});

// maps are data: another maze is another map (was: another generator seed)
test("restore refuses a snapshot from another maze", () => {
  const a = Core.createWorld({ seed: 1 }), b = Core.createWorld({ seed: 2, layout: Core.layoutOf("weave") });
  const h = b.tickHash();
  assert.throws(() => b.restore(a.serialize()), /terrain/);
  assert.equal(b.tickHash(), h);
});

test("R7: createWorld without a seed throws", () => {
  assert.throws(() => Core.createWorld({}), { message: "createWorld: seed required" });
  assert.throws(() => Core.createWorld(), { message: "createWorld: seed required" });
});

test("restore refuses a broken conquest snapshot before touching the world", () => {
  const w = Core.createWorld({ seed: 9, mode: "conquest" });
  const d = JSON.parse(w.serialize());
  delete d.layers.ownership.cq.start;
  w.dots.delete(w.dots.values().next().value);
  const h = w.tickHash(), sums = w.layerSums();
  assert.throws(() => w.restore(JSON.stringify(d)), /conquest-снап без cq\.start/);
  assert.equal(w.tickHash(), h);
  assert.deepEqual(w.layerSums(), sums);
});
