// bombs-hits.test.mjs — bombs spec (2026-11-18) Task 5: what the flame hits
// (Rulings 12–14). Checked once per play tick, at the tick's start (timers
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
const { bombsOf } = await import("../src/plugins/bombs/index.js");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");
const { keyOf, cellOf } = await import("../src/core/machine/util.js");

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
// a flame on (x, y) lit by hero `by`, burning for the whole tick
const burn = (w, x, y, by) =>
  bombsOf(w).flames.push({ key: keyOf(x, y), left: w.numbers.BOMB_FLAME, by });
// the death passes through the shared path (w.killHeroes: killCheck's and
// the flame's): `passes` with a victim, `ends` that set a new end state
function countEnds(w){
  const seen = { ends: 0, passes: 0 };
  const kill = w.killHeroes;
  w.killHeroes = (victims, cool) => {
    const before = w.state;
    kill(victims, cool);
    seen.passes += victims.length ? 1 : 0;
    seen.ends += w.state !== before ? 1 : 0;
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

test("conquest: a bomb death fails the attempt (cool), reset clears bombs, flames, boxes and stock", () => {
  const w = started(Base, { seed: 2, mode: "conquest" });
  const v = w.heroes[0];
  const [x, y] = freeCell(w, 4);
  const [bx, by] = freeCell(w, 4, [[x, y]]);
  w.setPos(0, x, y, v.h);
  burn(w, x, y, v.id);
  const s = bombsOf(w);
  s.stock[v.id] = 2;
  s.bombs.push({ key: keyOf(bx, by), fuse: w.numbers.BOMB_FUSE, by: v.id });
  w.bombBox.add(keyOf(bx, by + 1));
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
  assert.deepEqual(after.stock, {});
  assert.deepEqual(after.bombs, []);
  assert.deepEqual(after.flames, []);
  assert.equal(w.bombBox.size, 0);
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

test("conquest: two heroes in one flame resolve the attempt once", () => {
  const w = started(Base, { seed: 2, mode: "conquest", nHeroes: 2 });
  const [a, b] = w.heroes;
  const [x, y] = freeCell(w, 4);
  w.setPos(0, x, y, a.h); w.setPos(1, x, y, b.h);
  burn(w, x, y, a.id);
  const seen = countEnds(w);
  w.stepTick();
  assert.equal(a.alive || b.alive, false);
  assert.equal(seen.passes, 1);
  assert.equal(seen.ends, 1);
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
// energizer and the bomb box are both due) must not draw a new energizer or
// box, nor take a w.rnd() draw, in the dead tick.
test("classic solo: a flame death ends the tick before the schedule (no energizer, no box, no rnd draw)", () => {
  const w = Weave.createWorld({ seed: 3 });
  w.start();
  const [x, y] = freeCell(w);
  const v = w.heroes[0];
  w.setPos(0, x, y, v.h);
  burn(w, x, y, v.id);
  const energ = w.energ.size, boxes = w.bombBox.size, rn = w.serialize().rn;
  w.stepTick();
  assert.equal(w.state, "over");
  assert.equal(w.energ.size, energ);
  assert.equal(w.bombBox.size, boxes);
  assert.equal(w.serialize().rn, rn);
});
