// artifacts-catalog.test.mjs — artifacts T1: the catalog file
// (src/config/artifacts.json) and its loader (src/plugins/artifacts/catalog.js):
// the default loads, a bad row throws "artifacts: <type>.<field> ...",
// pickType draws a type weighted by spawnChance.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCatalog, CATALOG, pickType, EFFECTS_KNOWN, cleanPack } from "../src/plugins/artifacts/catalog.js";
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

// artifacts T9: one rule for a pack from outside the world (the relay's
// kit, an old store; Task 10's relay check calls the same function)
test("cleanPack strips unknown types and clamps to the catalog", () => {
  const HERO = { hp: 5, hpMax: 10 };
  const S = CATALOG.types.shield, P = CATALOG.types.speed;
  const slot = (type, count, left = null, hp = null) => ({ type, count, left, hp });
  const { pack, hp } = cleanPack(CATALOG, [
    slot("sword", 1),                         // unknown type: dropped
    slot("bombs", 99, 4, 4),                  // count to max; no left/hp: null
    slot("shield", 2, 9999, 99),              // left and hp to full
    slot("speed", 1, 0, 3),                   // left 0 or less: full; no hp: null
    slot("jump", -1), slot("life", 1.5), slot("dash", 0),   // bad counts: dropped
    null, "bombs", { count: 2 },              // not a slot: dropped
    slot("bombs", 1),                         // a second slot of a type: dropped
    slot("dash", 3, 2, null),                 // no max: kept; left kept
  ], 99, HERO);
  assert.deepEqual(pack, [slot("bombs", 10), slot("shield", 2, S.durTicks, S.hp),
                          slot("speed", 1, P.durTicks, null), slot("dash", 3, 2, null)]);
  assert.equal(hp, 10);
  assert.equal(cleanPack(CATALOG, [], 0, HERO).hp, 1);
  assert.equal(cleanPack(CATALOG, [], undefined, HERO).hp, 5);
  assert.equal(cleanPack(CATALOG, [], 2.5, HERO).hp, 5);
  assert.deepEqual(cleanPack(CATALOG, "x", 3, HERO), { pack: [], hp: 3 });
  // a fresh copy: the input is not changed
  const input = [slot("shield", 1, 1, 1)];
  cleanPack(CATALOG, input, 5, HERO).pack[0].count = 7;
  assert.deepEqual(input, [slot("shield", 1, 1, 1)]);
});
