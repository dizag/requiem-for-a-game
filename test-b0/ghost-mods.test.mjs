// ghost-mods.test.mjs — ghost modifiers Task 1: the ghost-mods plugin and its
// {k:"mod", ghost, mod:"stealth"|"rush"|null} command. The modifier is a
// `mod` key in the ghost's template entry (w.tpl[ghost]), present only when
// set, so a world with no modifier hashes exactly as before.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("../src/core/index.js");
const { loadPlugins } = await import("../src/core/plugins.js");

const HUNT = { k: "tpl", ghost: 0, kind: "ghost.hunt" };

function ownedWorld(seed = 5, nHeroes = 2){
  const w = Core.createWorld({ seed, mode: "conquest", owned: true, nHeroes });
  assert.equal(w.mode, "owned");
  return w;
}

test("ghost-mods is in STD_PLUGINS right after siege", () => {
  const ids = Core.STD_PLUGINS.map(p => p.id);
  assert.ok(ids.indexOf("ghost-mods") >= 0);
  assert.equal(ids.indexOf("ghost-mods"), ids.indexOf("siege") + 1);
  assert.deepEqual([...loadPlugins(Core.STD_PLUGINS).mods], ["stealth", "rush"]);
  assert.ok(Object.isFrozen(loadPlugins(Core.STD_PLUGINS).mods));
});

test("mod needs a template", () => {
  const w = ownedWorld();
  assert.equal(w.tpl[0], null);
  const before = w.serialize();
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: "rush" }), false);
  assert.equal(w.serialize(), before);
});

test("mod is set and cleared", () => {
  const w = ownedWorld();
  assert.equal(w.applyCmd(w.ownerSeat, HUNT), true);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: "stealth" }), true);
  assert.equal(w.tpl[0].mod, "stealth");
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: "rush" }), true);
  assert.equal(w.tpl[0].mod, "rush");
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: null }), true);
  assert.equal("mod" in w.tpl[0], false);
  assert.deepEqual(w.tpl[0], { kind: "ghost.hunt" });
});

test("mod refuses others", () => {
  const w = ownedWorld();
  assert.equal(w.applyCmd(w.ownerSeat, HUNT), true);
  const other = w.ownerSeat === 0 ? 1 : 0;
  const before = w.serialize();
  for (const [seat, c] of [
    [w.ownerSeat, { k: "mod", ghost: 0, mod: "bait" }],
    [w.ownerSeat, { k: "mod", ghost: 0 }],                    // undefined is not null
    [w.ownerSeat, { k: "mod", ghost: 0, mod: "toString" }],   // not an own key
    [other, { k: "mod", ghost: 0, mod: "rush" }],
    [w.ownerSeat, { k: "mod", ghost: -1, mod: "rush" }],
    [w.ownerSeat, { k: "mod", ghost: w.ghosts.length, mod: "rush" }],
    [w.ownerSeat, { k: "mod", ghost: 0.5, mod: "rush" }],
  ]) assert.equal(w.applyCmd(seat, c), false, JSON.stringify(c));
  assert.equal(w.serialize(), before);
});

test("mod is refused outside owned mode", () => {
  const w = Core.createWorld({ seed: 5, mode: "conquest", nHeroes: 2 });
  assert.notEqual(w.mode, "owned");
  assert.equal(w.applyCmd(0, { k: "mod", ghost: 0, mod: "rush" }), false);
});

test("tpl replaces the entry and drops mod", () => {
  const w = ownedWorld();
  assert.equal(w.applyCmd(w.ownerSeat, HUNT), true);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: "stealth" }), true);
  assert.equal(w.applyCmd(w.ownerSeat, HUNT), true);
  assert.equal("mod" in w.tpl[0], false);
});

test("no modifier, same hash", () => {
  const a = ownedWorld(11), b = ownedWorld(11);
  for (const w of [a, b]){
    assert.equal(w.applyCmd(w.ownerSeat, HUNT), true);
    assert.equal(w.applyCmd(w.ownerSeat, { ...HUNT, ghost: 1 }), true);
  }
  assert.equal(a.applyCmd(a.ownerSeat, { k: "mod", ghost: 0, mod: "stealth" }), true);
  assert.equal(a.applyCmd(a.ownerSeat, { k: "mod", ghost: 1, mod: "rush" }), true);
  assert.notEqual(a.serialize(), b.serialize());
  assert.equal(a.applyCmd(a.ownerSeat, { k: "mod", ghost: 0, mod: null }), true);
  assert.equal(a.applyCmd(a.ownerSeat, { k: "mod", ghost: 1, mod: null }), true);
  assert.equal(a.serialize(), b.serialize());
  for (let t = 0; t < 300; t++){ a.stepTick(); b.stepTick(); }
  assert.equal(a.serialize(), b.serialize());
  assert.equal(a.wireHash(), b.wireHash());
});

test("restore refuses an unknown mod", () => {
  const w = ownedWorld();
  assert.equal(w.applyCmd(w.ownerSeat, HUNT), true);
  const snap = JSON.parse(w.serialize());
  const entry = snap.layers.ownership.tpl[0];
  assert.deepEqual(entry, { kind: "ghost.hunt" });
  assert.equal(w.templateValid(entry), null);
  entry.mod = "bait";
  assert.equal(w.templateValid(entry), "bad mod");
  entry.mod = null;
  assert.equal(w.templateValid(entry), "bad mod");   // a present key must name a mod
  entry.mod = "rush";
  assert.equal(w.templateValid(entry), null);
  // the mod is checked before the template's own valid()
  assert.equal(w.templateValid({ kind: "ghost.patrol", mod: "bait" }), "bad mod");
  // a whole restore: refused with the why, never a crash; a known mod restores
  const r = ownedWorld();
  const bad = JSON.parse(w.serialize());
  bad.layers.ownership.tpl[0].mod = "bait";
  assert.throws(() => r.restore(JSON.stringify(bad)), /bad mod/);
  const good = JSON.parse(w.serialize());
  good.layers.ownership.tpl[0].mod = "rush";
  const r2 = ownedWorld();
  r2.restore(JSON.stringify(good));
  assert.equal(r2.tpl[0].mod, "rush");
});

test("mod draws no w.rnd()", () => {
  const w = ownedWorld();
  assert.equal(w.applyCmd(w.ownerSeat, HUNT), true);
  const rn0 = JSON.parse(w.serialize()).rn;
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: "rush" }), true);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: null }), true);
  assert.equal(JSON.parse(w.serialize()).rn, rn0);
});

test("MODS and modOf", async () => {
  const { MODS, modOf } = await import("../src/plugins/ghost-mods/index.js");
  assert.deepEqual(Object.keys(MODS), ["stealth", "rush"]);
  const w = ownedWorld();
  const g = w.ghosts.find(x => x.ci === 0);
  assert.equal(modOf(w, g), null);
  assert.equal(w.applyCmd(w.ownerSeat, HUNT), true);
  assert.equal(modOf(w, g), null);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: "stealth" }), true);
  assert.equal(modOf(w, g), "stealth");
});
