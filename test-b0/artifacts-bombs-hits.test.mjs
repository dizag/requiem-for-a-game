// artifacts-bombs-hits.test.mjs — what the flame hits. Ported from
// bombs-hits.test.mjs (bombs spec 2026-11-18 Task 5, Rulings 12–14) by
// artifacts Task 7: the bombs live in the artifacts layer, a hero is hurt
// through w.hurtHero once per (bomb, hero) (spec §6.5). The original note: Checked once per play tick, at the tick's start (timers
// world.tick, after detonate): a non-eaten ghost on a burning cell goes home
// as eyes (spawn ghost.repel, no score); every alive hero on a burning cell
// dies, power or not, through the shared core path w.killHeroes (lifecycle
// hero.die, the onHeroDie hooks, resolveEnd once), deadTo {key:"by.bomb",
// n: dropper + 1} or {key:"by.ownBomb"}.
//   Controller ruling (Task 5, deviation from the brief's cool = true): bomb
// deaths pass cool = false, exactly like a classic ghost death. Conquest
// still fails the attempt through attemptFails (!!w.cq); with cool = true a
// classic world would pick attemptLost and throw on w.cq = null.
// The flames are put straight into the layer (Task 4 covers the blast).
import { test } from "node:test";
import assert from "node:assert/strict";

const Weave = (await import("./fixtures/core.mjs")).onMap("weave");
const Base = await import("./fixtures/core.mjs");
const Gen9 = Base.onMap("test:gen9-50x70");
const { artOf, packOf } = await import("../src/plugins/artifacts/layer.js");
const { addTo, turnOn } = await import("../src/plugins/artifacts/pack.js");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const artifacts = (await import("../src/plugins/artifacts/index.js")).default;
const { INTENT } = await import("../src/core/units.js");
const USE = INTENT.indexOf("use");
const bombsOf = artOf;
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");
const { keyOf, cellOf, cellKey } = await import("../src/core/machine/util.js");

const FAR = 1e9;
// a started world, every ghost resting where it is, no box queued
function started(Core, opts){
  const w = Core.createWorld(opts);
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = FAR;
  w.spawnQueue = [];
  return w;
}
// an open cell in the top half, at least `gap` cells (Manhattan) from every
// hero, every ghost and every nest cell
function freeCell(w, gap = 6, skip = []){
  const far = (x, y, m) => Math.abs(cellOf(m).x - x) + Math.abs(cellOf(m).y - y) > gap;
  for (let y = 1; y < w.ROWS / 2; y++)
    for (let x = 1; x < w.COLS - 1; x++){
      const ok = w.cell(x, y) && w.heroes.every(h => far(x, y, h)) && w.ghosts.every(g => far(x, y, g)) &&
        w.gsawns.every(([nx, ny]) => Math.abs(nx - x) + Math.abs(ny - y) > gap) &&
        skip.every(([sx, sy]) => Math.abs(sx - x) + Math.abs(sy - y) > gap);
      if (ok) return [x, y];
    }
  throw new Error("no free cell");
}
// a flame on (x, y) of a new bomb of hero `by`, burning for `left` ticks
function burn(w, x, y, by, left = w.numbers.BOMB_FLAME){
  const s = artOf(w);
  s.flames.push({ id: s.nextBomb, key: keyOf(x, y), left, by });
  s.nextBomb += 1;
}
// the death passes through the shared path (w.killHeroes: killCheck's and
// the flame's): `passes` with a victim, `ends` that set a new end state
function countEnds(w){
  const seen = { ends: 0, passes: 0 };
  const kill = w.killHeroes;
  w.killHeroes = (victims, cool) => {
    const before = w.state;
    const out = kill(victims, cool);
    seen.passes += victims.length ? 1 : 0;
    seen.ends += w.state !== before ? 1 : 0;
    return out;
  };
  return seen;
}

test("killCheck still kills by ghost exactly as before (deadTo by.ghost, cool)", () => {
  const w = started(Base, { seed: 2, mode: "conquest" });
  const h = w.heroes[0];
  h.pow = 0;
  const { x, y } = cellOf(h);
  w.ghostSet(0, x, y, 0, FAR);
  w.stepTick();
  assert.equal(h.alive, false);
  assert.deepEqual(h.deadTo, { key: "by.ghost" });
  assert.equal(w.state, "cool");
  assert.equal(w.cq.coolUntil, w.tick - 1 + w.cq.coolTicks);
});

test("a ghost in the flame becomes eyes at the nest; nobody scores", () => {
  const w = started(Weave, { seed: 3 });
  const [x, y] = freeCell(w);
  const g = w.ghosts[0];
  w.ghostSet(0, x, y, 0, FAR);
  burn(w, x, y, w.heroes[0].id);
  const score = w.heroes.map(h => h.score);
  w.stepTick();
  assert.equal(g.eaten, true, "eyes");
  const c = cellOf(g);
  assert.ok(w.gsawns.some(([nx, ny]) => nx === c.x && ny === c.y), "at the nest");
  assert.deepEqual(w.heroes.map(h => h.score), score, "no score");
  assert.ok(w.heroes[0].alive);
});

test("eyes in the flame are not hit again", () => {
  const w = started(Weave, { seed: 3 });
  const [x, y] = freeCell(w);
  const g = w.ghosts[0];
  w.ghostSet(0, x, y, 0, FAR);
  g.eaten = true;
  burn(w, x, y, w.heroes[0].id);
  const rn = w.serialize().rn;
  w.stepTick();
  assert.deepEqual(cellOf(g), { x, y }, "not sent home again");
  assert.equal(g.eaten, true);
  assert.equal(w.serialize().rn, rn, "no draw for a repel");
});

// owner 2026-11-18: the nest is untouchable, like a hero's first seconds
test("a ghost on a nest cell is not hit by the flame", () => {
  const w = started(Weave, { seed: 3 });
  const [x, y] = w.gsawns[0];
  const g = w.ghosts[0];
  w.ghostSet(0, x, y, 0, FAR);
  burn(w, x, y, w.heroes[0].id);
  const rn = w.serialize().rn;
  w.stepTick();
  assert.ok(!g.eaten, "not eyes");
  assert.deepEqual(cellOf(g), { x, y }, "stays in the nest");
  assert.equal(w.serialize().rn, rn, "no draw for a repel");
});

test("a hero in the flame dies with deadTo {key:'by.bomb', n: dropper+1}", () => {
  const w = started(Weave, { seed: 3, nHeroes: 2 });
  const [x, y] = freeCell(w);
  const v = w.heroes[0];
  w.setPos(0, x, y, v.h);
  burn(w, x, y, w.heroes[1].id);
  w.stepTick();
  assert.equal(v.alive, false);
  assert.equal(v.moving, false);
  assert.deepEqual(v.deadTo, { key: "by.bomb", n: w.heroes[1].id + 1 });
  assert.ok(w.heroes[1].alive, "the dropper is elsewhere");
});

test("the dropper dies by its own bomb: deadTo {key:'by.ownBomb'}", () => {
  const w = started(Weave, { seed: 3, nHeroes: 2 });
  const [x, y] = freeCell(w);
  const v = w.heroes[1];
  w.setPos(1, x, y, v.h);
  burn(w, x, y, v.id);
  w.stepTick();
  assert.equal(v.alive, false);
  assert.deepEqual(v.deadTo, { key: "by.ownBomb" });
});

test("power does not save a hero from the flame", () => {
  const w = started(Weave, { seed: 3 });
  const [x, y] = freeCell(w);
  const v = w.heroes[0];
  w.setPos(0, x, y, v.h);
  v.pow = 8000;
  burn(w, x, y, v.id);
  w.stepTick();
  assert.equal(v.alive, false);
  assert.deepEqual(v.deadTo, { key: "by.ownBomb" });
});

// controller ruling (Task 5): cool = false, so classic ends as from a ghost
test("classic solo: own-bomb death ends the game (over), no throw", () => {
  const w = started(Weave, { seed: 3 });
  const [x, y] = freeCell(w);
  const v = w.heroes[0];
  w.setPos(0, x, y, v.h);
  burn(w, x, y, v.id);
  assert.doesNotThrow(() => w.stepTick());
  assert.equal(v.alive, false);
  assert.equal(w.state, "over");
});

// artifacts T7: reset clears the bombs, flames and hits; the pack stays (§6.12)
// (T8: a victim's own pack fell at death, §6.8)
test("conquest: a bomb death fails the attempt (cool), reset clears bombs, flames, hits and the dropped pack", () => {
  const w = started(Base, { seed: 2, mode: "conquest" });
  const v = w.heroes[0];
  const [x, y] = freeCell(w, 4);
  const [bx, by] = freeCell(w, 4, [[x, y]]);
  w.setPos(0, x, y, v.h);
  burn(w, x, y, v.id);
  const s = bombsOf(w);
  addTo(packOf(w, w.heroes[0]), CATALOG, "bombs", 2);
  s.bombs.push({ id: s.nextBomb++, key: keyOf(bx, by), fuse: w.numbers.BOMB_FUSE, by: v.id });
  w.stepTick();
  assert.equal(v.alive, false);
  assert.deepEqual(v.deadTo, { key: "by.ownBomb" });
  assert.equal(w.state, "cool", "the attempt failed");
  assert.equal(w.cq.attempt, 1);
  const frozen = JSON.stringify(bombsOf(w));
  for (let t = 0; t < w.cq.coolTicks * 2 && w.state === "cool"; t++){
    w.stepTick();
    if (w.state === "cool") assert.equal(JSON.stringify(bombsOf(w)), frozen, "nothing burns in cool");
  }
  assert.equal(w.state, "ready", "the attempt starts over");
  assert.equal(w.cq.attempt, 2);
  const after = bombsOf(w);
  assert.deepEqual(after.bombs, []);
  assert.deepEqual(after.flames, []);
  assert.deepEqual(after.hit, {});
  // artifacts T8 (spec §6.8): the victim's pack fell at death; the reset
  // clears those piles (§6.12; the onReset test below: the packs stay)
  assert.deepEqual(after.pack[v.id], [], "the pack fell at death");
  assert.deepEqual(after.floor, [], "the reset cleared the piles");
});

test("onReset and onOwned clear bombs, flames and hits; the pack stays", () => {
  for (const hook of ["onReset", "onOwned"]){
    const w = started(Weave, { seed: 3 });
    const s = artOf(w);
    addTo(packOf(w, w.heroes[0]), CATALOG, "bombs", 2);
    s.bombs.push({ id: 0, key: 1001, fuse: 5, by: 0 });
    s.flames.push({ id: 1, key: 1002, left: 5, by: 0 });
    s.hit[1] = [0];
    artifacts.hooks[hook](w);
    assert.deepEqual(artOf(w).bombs, [], hook);
    assert.deepEqual(artOf(w).flames, [], hook);
    assert.deepEqual(artOf(w).hit, {}, hook);
    assert.equal(artOf(w).pack[0][0].count, 2, hook);
  }
});

// The flame runs at the tick's start (timers world.tick), the collisions in
// the substeps. Two heroes: the flame kills hero 0, a ghost kills hero 1 in
// the same tick's substeps; the attempt is resolved once (one end state, one
// coolUntil, the attempt number goes up by one).
test("conquest: a bomb death and a ghost death in one tick resolve the attempt once", () => {
  const w = started(Base, { seed: 2, mode: "conquest", nHeroes: 2 });
  const [a, b] = w.heroes;
  a.pow = 0; b.pow = 0;
  const [x, y] = freeCell(w, 4);
  w.setPos(0, x, y, a.h);
  burn(w, x, y, b.id);
  const cb = cellOf(b);
  w.ghostSet(0, cb.x, cb.y, 0, FAR);
  const seen = countEnds(w);
  const t0 = w.tick;
  w.stepTick();
  assert.deepEqual(a.deadTo, { key: "by.bomb", n: b.id + 1 });
  assert.deepEqual(b.deadTo, { key: "by.ghost" });
  assert.equal(w.state, "cool");
  assert.equal(seen.ends, 1, "one end state");
  assert.equal(seen.passes, 2, "the flame's pass, then killCheck's");
  assert.equal(w.cq.coolUntil, t0 + w.cq.coolTicks);
  while (w.state === "cool") w.stepTick();
  assert.equal(w.cq.attempt, 2, "one attempt lost");
});

// artifacts T7: each hero is hurt through w.hurtHero, one killHeroes pass per
// victim (was one pass for the flame); the end state is still set once
test("conquest: two heroes in one flame resolve the attempt once", () => {
  const w = started(Base, { seed: 2, mode: "conquest", nHeroes: 2 });
  const [a, b] = w.heroes;
  const [x, y] = freeCell(w, 4);
  w.setPos(0, x, y, a.h); w.setPos(1, x, y, b.h);
  burn(w, x, y, a.id);
  const seen = countEnds(w);
  const t0 = w.tick;
  w.stepTick();
  assert.equal(a.alive || b.alive, false);
  assert.equal(seen.passes, 2, "one pass per hurt hero");
  assert.equal(seen.ends, 1);
  assert.equal(w.cq.coolUntil, t0 + w.cq.coolTicks);
  while (w.state === "cool") w.stepTick();
  assert.equal(w.cq.attempt, 2, "one attempt lost");
});

test("onHeroDie hooks run for bomb deaths (siege counter in owned)", () => {
  const OWNER = 0, FOE = 3;
  const G = Gen9.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0;
  const w = Gen9.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: SIEGE_SEATS, ghosts: G });
  for (const h of w.heroes) h.alive = false;
  for (const g of w.ghosts) g.rest = FAR;
  const s = w.layerState.siege;
  const f = w.heroes[FOE];
  const [x, y] = freeCell(w, 4);
  f.alive = true; f.deadTo = null;
  w.setPos(FOE, x, y, 0);
  s.eaten[FOE] = 5;
  burn(w, x, y, w.heroes[OWNER].id);
  w.stepTick();
  assert.equal(f.alive, false);
  assert.deepEqual(f.deadTo, { key: "by.bomb", n: OWNER + 1 });
  assert.equal(s.reenter[FOE], 1, "may re-enter");
  assert.equal(s.eaten[FOE], 0, "the siege counter fell");
});

test("owned: a hero in its entry shield is not hit by the flame", () => {
  const OWNER = 0, FOE = 3;
  const G = Gen9.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0;
  const w = Gen9.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: SIEGE_SEATS, ghosts: G });
  for (const h of w.heroes) h.alive = false;
  for (const g of w.ghosts) g.rest = FAR;
  const f = w.heroes[FOE];
  const [x, y] = freeCell(w, 4);
  f.alive = true; f.deadTo = null;
  w.setPos(FOE, x, y, 0);
  w.layerState.siege.shield[FOE] = w.tick + 100;
  burn(w, x, y, w.heroes[OWNER].id);
  w.stepTick();
  assert.equal(f.alive, true, "shielded");
  assert.equal(f.deadTo, null);
});

// Controller ruling (Task 8): the world schedule runs only while the tick is
// still in play. A flame death inside timers world.tick ends a classic solo
// game (over); the schedule of that tick (here attempt tick 0, where the
// energizer is due) must not draw a new energizer, nor take a w.rnd() draw,
// in the dead tick (artifacts T7: the bomb box is gone; Task 8 floor spawns).
test("classic solo: a flame death ends the tick before the schedule (no energizer, no rnd draw)", () => {
  const w = Weave.createWorld({ seed: 3 });
  w.start();
  const [x, y] = freeCell(w);
  const v = w.heroes[0];
  w.setPos(0, x, y, v.h);
  burn(w, x, y, v.id);
  const energ = w.energ.size, rn = w.serialize().rn;
  w.stepTick();
  assert.equal(w.state, "over");
  assert.equal(w.energ.size, energ);
  assert.equal(w.serialize().rn, rn);
});

// ---- artifacts Task 7: hurt once per (bomb, hero) ------------------------

// a shield in hero h's pack, selected and on (follow-up 2026-11-22: a
// timed slot runs only once turned on); its slot
function shielded(w, h){
  const p = packOf(w, h);
  addTo(p, CATALOG, "shield", 1);
  artOf(w).sel[h.id] = p.findIndex(s => s.type === "shield");
  turnOn(p, artOf(w).sel[h.id]);
  return p.find(s => s.type === "shield");
}
// the first open cell (row by row, top half) where every [dx, open] of
// `pattern` holds for the cell dx to the east, away from every ghost
function findRow(w, pattern){
  for (let y = 1; y < w.ROWS / 2; y++)
    for (let x = 1; x < w.COLS - 8; x++)
      if (w.cell(x, y) && pattern.every(([dx, open]) => w.cell(x + dx, y) === open) &&
          w.ghosts.every(g => Math.abs(cellOf(g).x - x) + Math.abs(cellOf(g).y - y) > 8)) return [x, y];
  throw new Error("no cell for the pattern");
}
const SHIELD_HP = CATALOG.types.shield.hp;

test("one bomb hurts once: a shielded hero standing in its flame loses one damage", () => {
  const w = started(Weave, { seed: 3 });
  const h = w.heroes[0];
  const [x, y] = freeCell(w);
  const slot = shielded(w, h);
  burn(w, x, y, h.id);
  for (let t = 0; t < w.numbers.BOMB_FLAME; t++){
    w.setPos(0, x, y, h.h);
    w.stepTick();
  }
  assert.deepEqual(artOf(w).flames, [], "the flame is out");
  assert.equal(slot.hp, SHIELD_HP - w.numbers.BOMB_SHIELD_DAMAGE, "shield 5 -> 3, not 1");
  assert.equal(h.alive, true);
  assert.equal(h.hp, w.numbers.HERO_HP, "the shield took it all");
  assert.deepEqual(artOf(w).hit, {}, "the bomb's hits go with its last flame");
});

test("walking into a live flame hurts, once", () => {
  const w = started(Weave, { seed: 3 });
  const h = w.heroes[0];
  // the hero two cells west of a long-burning flame, heading east
  const [x, y] = findRow(w, [[1, true], [2, true], [3, true], [4, true], [5, true]]);
  const slot = shielded(w, h);
  const EAST = w.DIRS.findIndex(([dx, dy]) => dx === 1 && dy === 0);
  w.setPos(0, x, y, EAST);
  h.want = EAST;
  burn(w, x + 2, y, 1, 1000);
  const fire = keyOf(x + 2, y);
  w.stepTick();
  assert.equal(slot.hp, SHIELD_HP, "not hurt next to the flame");
  let t = 0;
  for (; t < 200 && cellKey(h) !== fire; t++) w.stepTick();
  assert.equal(cellKey(h), fire, "the hero walked into the flame");
  assert.equal(slot.hp, SHIELD_HP, "the move comes after this tick's flame check");
  w.setPos(0, x + 2, y, EAST);
  w.stepTick();
  assert.equal(slot.hp, SHIELD_HP - w.numbers.BOMB_SHIELD_DAMAGE, "hit on entering");
  for (let i = 0; i < 5; i++){ w.setPos(0, x + 2, y, EAST); w.stepTick(); }
  assert.equal(slot.hp, SHIELD_HP - w.numbers.BOMB_SHIELD_DAMAGE, "hit once");
  assert.deepEqual(Object.values(artOf(w).hit), [[h.id]]);
});

test("chain bombs hurt separately: two bombs on a shielded hero leave the shield at 1", () => {
  const w = started(Weave, { seed: 3 });
  const h = w.heroes[0];
  // A at x (blows now), B at x+2 (lit by A's flame), the hero between them
  const [x, y] = findRow(w, [[1, true], [2, true], [3, true]]);
  const slot = shielded(w, h);
  const s = artOf(w);
  s.bombs.push({ id: s.nextBomb++, key: keyOf(x, y), fuse: 1, by: h.id });
  s.bombs.push({ id: s.nextBomb++, key: keyOf(x + 2, y), fuse: 30, by: h.id });
  w.setPos(0, x + 1, y, h.h);
  w.stepTick();
  assert.deepEqual(s.bombs, [], "the chain blew in one tick");
  assert.equal(slot.hp, SHIELD_HP - 2 * w.numbers.BOMB_SHIELD_DAMAGE, "5 -> 3 -> 1");
  assert.equal(h.alive, true);
  for (let t = 0; t < 5; t++){ w.setPos(0, x + 1, y, h.h); w.stepTick(); }
  assert.equal(slot.hp, SHIELD_HP - 2 * w.numbers.BOMB_SHIELD_DAMAGE, "no more hits from the same bombs");
});

test("a third bomb breaks the shield and kills (5 hp: 2 + 2 + 2)", () => {
  const w = started(Weave, { seed: 3 });
  const h = w.heroes[0];
  const [x, y] = freeCell(w);
  shielded(w, h);
  for (let i = 0; i < 3; i++){
    burn(w, x, y, h.id);
    w.setPos(0, x, y, h.h);
    w.stepTick();
    if (i < 2) assert.equal(h.alive, true, "bomb " + (i + 1));
  }
  assert.equal(h.alive, false);
  assert.deepEqual(h.deadTo, { key: "by.ownBomb" });
});

test("a bomb kills an unshielded hero", () => {
  const w = started(Weave, { seed: 3, nHeroes: 2 });
  const v = w.heroes[0];
  const [x, y] = freeCell(w);
  const s = artOf(w);
  s.bombs.push({ id: s.nextBomb++, key: keyOf(x, y), fuse: 1, by: w.heroes[1].id });
  w.setPos(0, x, y, v.h);
  w.stepTick();
  assert.equal(v.alive, false);
  assert.deepEqual(v.deadTo, { key: "by.bomb", n: w.heroes[1].id + 1 });
});

test("use with bombs selected drops a bomb and spends one", () => {
  const w = started(Weave, { seed: 3 });
  const h = w.heroes[0];
  const [x, y] = freeCell(w);
  w.setPos(0, x, y, h.h);
  addTo(packOf(w, h), CATALOG, "bombs", 2);
  const want0 = h.want, key = cellKey(h);
  w.stepTick([USE]);
  assert.deepEqual(artOf(w).bombs, [{ id: 0, key, fuse: w.numbers.BOMB_FUSE, by: h.id }]);
  assert.equal(artOf(w).nextBomb, 1);
  assert.equal(packOf(w, h)[0].count, 1);
  assert.equal(h.want, want0, "no turn");
});

test("use on a bombed cell turns back; nothing is spent", () => {
  const w = started(Weave, { seed: 3 });
  const h = w.heroes[0];
  const [x, y] = freeCell(w);
  w.setPos(0, x, y, h.h);
  addTo(packOf(w, h), CATALOG, "bombs", 2);
  const s = artOf(w);
  s.bombs.push({ id: s.nextBomb++, key: cellKey(h), fuse: 50, by: h.id });
  const back = (h.h + 2) % 4;
  w.stepTick([USE]);
  assert.equal(s.bombs.length, 1, "no second bomb");
  assert.equal(packOf(w, h)[0].count, 2);
  assert.equal(h.want, back);
});
