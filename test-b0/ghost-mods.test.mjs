// ghost-mods.test.mjs — ghost modifiers Task 1: the ghost-mods plugin and its
// {k:"mod", ghost, mod:"stealth"|"rush"|null} command. The modifier is a
// `mod` key in the ghost's template entry (w.tpl[ghost]), present only when
// set, so a world with no modifier hashes exactly as before.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("weave"); // size matters: the 50x70 map
// maps are data: an owned world on a map starts 1 ghost (the generated
// mazes started 2), so the worlds that use two ghosts pass ghosts: 2
const { loadPlugins } = await import("../src/core/plugins.js");

const HUNT = { k: "tpl", ghost: 0, kind: "ghost.hunt" };

function ownedWorld(seed = 5, nHeroes = 2){
  const w = Core.createWorld({ seed, mode: "conquest", owned: true, ghosts: 2, nHeroes });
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

// ---- Task 2: RUSH --------------------------------------------------------
// A RUSH ghost runs at RUSH_GSPD ‰ (instead of its type's speed) while an
// intruder (alive hero, id !== w.ownerSeat) is within RUSH_RANGE BFS steps of
// its cell. An ordered ghost keeps the normal speed (the core asks no hook).

const GM = (await import("../src/plugins/ghost-mods/index.js")).default;
const { bfs: pBfs } = await import("../src/plugins/ghost-patrol/index.js");
const { give, newEvent } = await import("../src/plugins/ghost-orders/index.js");
const { NUMBERS, DEFAULTS } = await import("../src/config/numbers.js");

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const cellOf = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const reachable = (w, x, y) => w.cell(x, y) && w.reach.has(y * w.COLS + x);

// owned, 2 heroes, ghost 0 a HUNT ghost at a reachable cell, every dot gone;
// spots[d] = a reachable cell exactly d BFS steps from it, facing a wall
// (the hero parked there does not move), for each d in `ds`
function rushSetup(ds, numbers, seed0 = 1){
  for (let seed = seed0; seed < 120; seed++){
    const w = Core.createWorld({ seed, mode: "conquest", owned: true, ghosts: 2, nHeroes: 2, numbers });
    const g = w.ghosts[0];
    const [gx, gy] = cellOf(g);
    if (g.ci !== 0 || !reachable(w, gx, gy)) continue;
    const dist = pBfs(w, gx, gy, null, Infinity);
    const spots = {};
    for (const d of ds)
      for (const [k, v] of dist){
        const x = (k / 1000) | 0, y = k % 1000;
        if (v !== d || !reachable(w, x, y)) continue;
        const h = DIRS.findIndex(([dx, dy]) => !w.cell(x + dx, y + dy));
        if (h >= 0){ spots[d] = [x, y, h]; break; }
      }
    if (ds.some(d => !spots[d])) continue;
    w.energ.clear();
    w.ghostSet(0, gx, gy, g.h, 0);
    assert.equal(w.applyCmd(w.ownerSeat, HUNT), true);
    const intr = w.heroes.find(h => h.id !== w.ownerSeat);
    const owner = w.heroes.find(h => h.id === w.ownerSeat);
    return { w, g, spots, intr, owner, seed };
  }
  throw new Error("no rush setup found");
}
const park = (w, h, s) => w.setPos(h.id, s[0], s[1], s[2]);
// state machine Task 5: rush is the machine's "rush" state (ghost-mods'
// tables), no longer a ghostSpeed hook. RUSH_GSPD while the state is on, else
// null (the old hook's "no opinion")
const rushOf = (w, g) => (w.machine.states(w, g).includes("rush") ? w.numbers.RUSH_GSPD : null);

// final review fix 2: a world with a RUSH and a STEALTH ghost, snapshotted
// mid-game and restored, runs in lockstep with the original (the modifiers
// travel in the snapshot and act the same after it). The control world, the
// same snapshot with the modifiers stripped, must drift: the 300 ticks do
// exercise them.
// (rushSetup: ghost 0 HUNT, the intruder parked 3 steps from it.)
test("a restored world with RUSH and STEALTH ghosts steps in lockstep", () => {
  const { w, g: g0, spots, intr, seed } = rushSetup([3]);
  const fresh = () => Core.createWorld({ seed, mode: "conquest", owned: true, ghosts: 2, nHeroes: 2 });
  park(w, intr, spots[3]);
  assert.equal(w.applyCmd(w.ownerSeat, { ...HUNT, ghost: 1 }), true);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: "rush" }), true);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 1, mod: "stealth" }), true);
  for (let t = 0; t < 5; t++) w.stepTick();
  const snap = w.serialize();
  const r = fresh();
  r.restore(snap);
  assert.equal(r.serialize(), snap);
  assert.equal(r.wireHash(), w.wireHash());
  assert.deepEqual({ ...r.tpl[0] }, { kind: "ghost.hunt", mod: "rush" });
  assert.deepEqual({ ...r.tpl[1] }, { kind: "ghost.hunt", mod: "stealth" });
  const plain = JSON.parse(snap);
  for (const e of plain.layers.ownership.tpl) if (e) delete e.mod;
  const c = fresh();
  c.restore(JSON.stringify(plain));
  let rushed = 0;
  for (let t = 0; t < 300; t++){
    if (rushOf(w, g0) !== null) rushed++;
    w.stepTick(); r.stepTick(); c.stepTick();
  }
  assert.ok(rushed > 0, "RUSH never acted in the 300 ticks");
  assert.equal(r.wireHash(), w.wireHash());
  assert.equal(r.serialize(), w.serialize());
  assert.notEqual(c.serialize(), w.serialize(), "the modifiers changed nothing");
});

test("rush ghost is faster with an intruder within RUSH_RANGE", () => {
  const { w, g, spots, intr } = rushSetup([3, 4]);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: "rush" }), true);
  park(w, intr, spots[3]);
  assert.equal(rushOf(w, g), w.numbers.RUSH_GSPD);
  park(w, intr, spots[4]);
  assert.equal(rushOf(w, g), null);
  // a dead intruder does not count
  park(w, intr, spots[3]);
  intr.alive = false;
  assert.equal(rushOf(w, g), null);
  intr.alive = true;
  // owner's ruling (17 Nov): RUSH is for live ghosts only. An eaten ghost,
  // a world-wide fright, or an intruder on power (the ghost is frightened of
  // it, render's frightFor) -> no rush
  g.eaten = true;
  assert.equal(rushOf(w, g), null);
  g.eaten = false;
  w.frt = true;
  assert.equal(rushOf(w, g), null);
  w.frt = false;
  intr.pow = 5000;
  assert.equal(rushOf(w, g), null);
  intr.pow = 0;
  assert.equal(rushOf(w, g), w.numbers.RUSH_GSPD);
  // no modifier (or another one) -> no opinion
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: null }), true);
  assert.equal(rushOf(w, g), null);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: "stealth" }), true);
  assert.equal(rushOf(w, g), null);
});

test("the owner's own hero does not trigger rush", () => {
  const { w, g, spots, intr, owner } = rushSetup([1, 3, 12]);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: "rush" }), true);
  park(w, owner, spots[1]);
  park(w, intr, spots[12]);
  assert.equal(rushOf(w, g), null);
  park(w, intr, spots[3]);
  assert.equal(rushOf(w, g), w.numbers.RUSH_GSPD);
});

// ground (milli-cells) ghost 0 covers per tick over `ticks` ticks; the owner
// roams on its own LCG, the intruder is
// parked at spots[8] (RUSH_RANGE 10 keeps it in range for the whole window)
function rushRun(mod, order, ticks){
  const { w, g, spots, intr } = rushSetup([8], { RUSH_RANGE: 10 });
  park(w, intr, spots[8]);
  if (mod) assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod }), true);
  if (order){
    const ev = newEvent(w, { kind: "test", by: w.ownerSeat, hero: intr.id });
    give(w, 0, { ev, act: "chase", cell: null, hero: intr.id });
  }
  let s = 99 >>> 0;
  const lcg = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0);
  const path = [];
  let sum = 0;
  for (let t = 0; t < ticks && intr.alive; t++){
    const x0 = g.x, y0 = g.y;
    w.setWant(w.ownerSeat, lcg() % 4);
    w.stepTick();
    sum += Math.abs(g.x - x0) + Math.abs(g.y - y0);
    path.push(g.x * 1e6 + g.y);
  }
  assert.equal(w.loopErr, "");
  return { sum, path };
}

test("rush beats the type's speed", () => {
  const hunt = rushRun(null, false, 12), rush = rushRun("rush", false, 12);
  assert.ok(hunt.sum > 0, "the hunter did not move");
  const r = rush.sum / hunt.sum, want = DEFAULTS.RUSH_GSPD / DEFAULTS.HUNT_GSPD;
  assert.ok(Math.abs(r - want) < 0.15, "rush/hunt = " + r + ", want ~" + want);
});

test("an ordered RUSH ghost has normal speed", () => {
  const plain = rushRun(null, true, 12), rush = rushRun("rush", true, 12);
  assert.ok(plain.sum > 0, "the ordered ghost did not move");
  assert.deepEqual(rush.path, plain.path);
  // and the normal speed is not HUNT's: an unordered hunter is slower
  const hunt = rushRun(null, false, 12);
  assert.ok(plain.sum > hunt.sum, "ordered " + plain.sum + " vs hunt " + hunt.sum);
});

test("numbers: RUSH_RANGE and RUSH_GSPD", () => {
  assert.equal(DEFAULTS.RUSH_RANGE, 3);
  assert.deepEqual([NUMBERS.RUSH_RANGE.at, NUMBERS.RUSH_RANGE.unit,
                    NUMBERS.RUSH_RANGE.min, NUMBERS.RUSH_RANGE.max],
                   ["ghosts.rush.range", "cells", 1, 10]);
  assert.equal(NUMBERS.RUSH_GSPD.at, "ghosts.rush.speed");
  for (const f of ["conv", "unit", "min", "max"])
    assert.equal(NUMBERS.RUSH_GSPD[f], NUMBERS.HUNT_GSPD[f], f);
  // about 1.3x the normal ghost speed
  assert.ok(Math.abs(DEFAULTS.RUSH_GSPD / 1000 - 1.3) < 0.02, "RUSH_GSPD " + DEFAULTS.RUSH_GSPD);
  for (const k of ["RUSH_RANGE", "RUSH_GSPD"])
    assert.ok(NUMBERS[k].note.trim().length > 0, k + " note");
});
