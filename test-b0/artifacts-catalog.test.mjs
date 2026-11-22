// artifacts-catalog.test.mjs — artifacts T1: the catalog file
// (src/config/artifacts.json) and its loader (src/plugins/artifacts/catalog.js):
// the default loads, a bad row throws "artifacts: <type>.<field> ...",
// pickType draws a type weighted by spawnChance.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCatalog, CATALOG, pickType, EFFECTS_KNOWN } from "../src/plugins/artifacts/catalog.js";
import ART from "../src/config/artifacts.json" with { type: "json" };

const clone = (o) => JSON.parse(JSON.stringify(o));
const ok = clone(ART);
// the default catalog with one field of one type changed
const withField = (type, field, v) => {
  const j = clone(ART);
  j.types[type][field] = v;
  return j;
};

test("default catalog loads", () => {
  assert.equal(CATALOG.types.bombs.max, 10);
  assert.equal(CATALOG.types.bombs.count, 3);
  assert.equal(CATALOG.types.shield.durTicks, 600);   // 30 s x 20
  assert.equal(CATALOG.types.dash.durTicks, 40);
  assert.equal(CATALOG.bomb.killsHero, true);
  assert.deepEqual(CATALOG.names, ["bombs", "dash", "jump", "life", "shield", "speed"]);
  assert.ok(Object.isFrozen(CATALOG));
  assert.ok(Object.isFrozen(CATALOG.types.shield));
  assert.ok(Object.isFrozen(CATALOG.types.shield.blocks));
  assert.deepEqual(EFFECTS_KNOWN, ["bombs", "shield", "speed", "dash", "jump", "life"]);
});

test("unknown effect throws", () => {
  assert.throws(() => loadCatalog({ ...ok, types: { x: { effect: "fly" } } }), /artifacts: x\.effect/);
});

test("bad numbers throw", () => {
  const cases = [
    [withField("bombs", "count", -1), /artifacts: bombs\.count/],
    [withField("shield", "duration", 0), /artifacts: shield\.duration/],
    [withField("speed", "speed", 0), /artifacts: speed\.speed/],
    [withField("life", "spawnChance", -1), /artifacts: life\.spawnChance/],
    [withField("bombs", "max", 2), /artifacts: bombs\.max/],          // max < count (3)
  ];
  for (const [j, re] of cases) assert.throws(() => loadCatalog(j), re, String(re));
});

test("a missing or unknown field throws", () => {
  const j = clone(ART);
  delete j.types.shield.duration;
  assert.throws(() => loadCatalog(j), /artifacts: shield\.duration/);
  assert.throws(() => loadCatalog(withField("jump", "wings", 1)), /artifacts: jump\.wings/);
});

test("pickType is weighted and seeded", () => {
  const cat = loadCatalog({ ...ok, types: {
    a: { ...ART.types.jump, spawnChance: 0 },
    b: { ...ART.types.jump, spawnChance: 1 },
    c: { ...ART.types.jump, spawnChance: 3 },
    d: { ...ART.types.jump, spawnChance: 0 },
  } });
  assert.equal(pickType(cat, () => 0), "b");
  assert.equal(pickType(cat, () => 0.999), "c");
  assert.equal(pickType(cat, () => 0.25), "c");        // 0.25 x 4 = 1: past b's 1
  const none = loadCatalog({ ...ok, types: { a: { ...ART.types.jump, spawnChance: 0 } } });
  assert.equal(pickType(none, () => 0.5), null);
});

// fix round 1: the type rows are rules, so the catalog carries their hash
// (`sum`, fnv1a of the canonical rows) for the session's rules identity
test("sum: uint32 of the type rows; same rows same sum, one value changes it", () => {
  assert.equal(CATALOG.sum, CATALOG.sum >>> 0);
  assert.equal(loadCatalog(clone(ART)).sum, CATALOG.sum);
  assert.notEqual(loadCatalog(withField("bombs", "max", 9)).sum, CATALOG.sum);
  assert.notEqual(loadCatalog(withField("shield", "duration", 31)).sum, CATALOG.sum);
  const moved = clone(ART);
  moved.spawn.every = 46;               // spawn/hero/bomb are numbers rows, hashed there
  assert.equal(loadCatalog(moved).sum, CATALOG.sum);
});
