// layer-ghost-behavior.test.mjs — state machine Task 8: the ghostBehavior
// layer (src/config/layers/ghostBehavior.json) says which target method
// turns a ghost at a cell center:
//   ghostBehavior[state].ghost.target -> [[method, ...args], ...]
// The states are exclusive (one key per ghost, no first match): owned —
// obeying (an order it can follow) → templated (a template that aims) →
// defending (no template at all and an intruder in sight: the default defence,
// owner 2026-12-06) → roaming; classic — panicking (fright) → fleeing / straying (scatter) →
// chasing (a hero within CHASE_MC and a BFS step to it) → wandering (on a
// dot or in the open: the chance numbers ghosts.default.wanderChance).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const Core = await import("./fixtures/core.mjs");
const { BASE_TABLES } = await import("../src/config/layers/index.js");
const { NUMBERS, DEFAULTS } = await import("../src/config/numbers.js");
const { stepToward, steerAway } = await import("../src/core/controllers/ghost-steer.js");
const Orders = await import("../src/plugins/ghost-orders/index.js");

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => x * 1000 + y;
const cellOf = (m) => ({ x: Math.round(m.x / 1000), y: Math.round(m.y / 1000) });
const rnOf = (w) => JSON.parse(w.serialize()).rn;
const leaf = (state) => BASE_TABLES.ghostBehavior[state].ghost.target;
const behave = (w, g) => w.machine.value("ghostBehavior", "ghost", "target", w, g);
const BEHAVIOR = Object.keys(BASE_TABLES.ghostBehavior);
const active = (w, g) => w.machine.states(w, g).filter((s) => BEHAVIOR.includes(s));

// an open cell with at least 3 open neighbours (a junction), not a dot
// unless `dot` says so
function junction(w, dot = false){
  for (let y = 1; y < w.ROWS - 1; y++)
    for (let x = 1; x < w.COLS - 1; x++){
      const exits = DIRS.filter(([dx, dy]) => w.cell(x + dx, y + dy)).length;
      if (w.cell(x, y) && exits >= 3 && w.reach.has(y * w.COLS + x)
          && w.dots.has(key(x, y)) === dot) return [x, y];
    }
  throw new Error("no junction");
}

function classicWorld(numbers){
  const w = Core.createWorld({ seed: 3, numbers });
  w.frt = false; w.sct = false;
  return w;
}
const place = (g, [x, y], h = 0) => { g.x = x * 1000; g.y = y * 1000; g.h = h; g.rest = 0; g.eaten = false; };
const noHeroes = (w) => { for (const h of w.heroes) h.alive = false; };

test("ghostBehavior: owned order → template → walk precedence", () => {
  assert.deepEqual(leaf("obeying"), [["orderTarget"]]);
  assert.deepEqual(leaf("templated"), [["templateTarget"]]);
  assert.deepEqual(leaf("roaming"), [["walkTarget"]]);
  const w = Core.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: 4 });
  const g = w.ghosts[0];
  for (const h of w.heroes) h.alive = false;
  assert.deepEqual(active(w, g), ["roaming"], "no order, no template");
  w.tplSet(0, { kind: "ghost.hunt" });
  const intruder = w.heroes[(w.ownerSeat + 1) % 4];
  intruder.alive = true;
  assert.deepEqual(active(w, g), ["templated"], "a hunt template with an intruder");
  const ev = Orders.newEvent(w, { kind: "test", by: 0, hero: intruder.id });
  Orders.give(w, 0, { ev, act: "chase", cell: null, hero: intruder.id });
  assert.deepEqual(active(w, g), ["obeying"], "the order beats the template");
  Orders.endEvent(w, ev);
  w.tplSet(0, null);
  intruder.alive = false;
  assert.deepEqual(active(w, g), ["roaming"]);
});

// owner 2026-12-06 ("they don't chase you at all"): an owned maze nobody set
// up was only random walkers. A ghost with no template goes for the nearest
// intruder it sees (DEFEND_MC, a way within SEARCH_DEPTH), never the owner.
function ownedWorld(numbers){
  const w = Core.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: 4, numbers });
  noHeroes(w);
  const at = junction(w);
  place(w.ghosts[0], at);
  const [dx, dy] = DIRS.find(([ddx, ddy]) => [1, 2, 3].every((n) => w.cell(at[0] + n * ddx, at[1] + n * ddy)));
  // seat `i` alive, n cells from the ghost (a straight open run)
  const near = (i, n = 2) => { w.heroes[i].alive = true; w.setPos(i, at[0] + n * dx, at[1] + n * dy, 0); return w.heroes[i]; };
  return { w, g: w.ghosts[0], near, foe: (w.ownerSeat + 1) % 4, dir: DIRS.findIndex((d) => d[0] === dx && d[1] === dy) };
}

test("ghostBehavior: owned, no template = defend against an intruder in sight", () => {
  assert.deepEqual(leaf("defending"), [["chaseIntruder"]]);
  const { w, g, near, foe, dir } = ownedWorld();
  assert.deepEqual(active(w, g), ["roaming"], "nobody in the maze");
  near(foe);
  assert.deepEqual(active(w, g), ["defending"]);
  g.h = (dir + 1) % 4;
  const rn = rnOf(w);
  assert.equal(behave(w, g), false, "no stay");
  assert.equal(g.h, dir, "it heads for the intruder");
  assert.equal(g.rest, 0);
  assert.equal(rnOf(w), rn, "no draw");
  w.tplSet(0, { kind: "ghost.hunt" });
  assert.deepEqual(active(w, g), ["templated"], "the owner's template rules");
  w.tplSet(0, null);
  assert.deepEqual(active(w, g), ["defending"]);
});

test("ghostBehavior: the default defence spares the owner and sees only DEFEND_MC far", () => {
  const own = ownedWorld();
  own.near(own.w.ownerSeat);
  assert.deepEqual(active(own.w, own.g), ["roaming"], "the owner is no intruder");
  const rn = rnOf(own.w);
  behave(own.w, own.g);
  assert.equal(rnOf(own.w) - rn, 1, "the random walk: one draw");
  const far = ownedWorld({ DEFEND_MC: 1000 });
  far.near(far.foe);
  assert.deepEqual(active(far.w, far.g), ["roaming"], "two cells away is past a 1-cell sight");
  assert.equal(NUMBERS.DEFEND_MC.at, "ghosts.default.defendDistance");
  assert.equal(DEFAULTS.DEFEND_MC, 12000);
  const deep = ownedWorld({ SEARCH_DEPTH: 1 });
  deep.near(deep.foe, 3);
  assert.deepEqual(active(deep.w, deep.g), ["roaming"], "no exit of the ghost is within one step of it");
});

test("ghostBehavior: classic fright = random walk", () => {
  assert.deepEqual(leaf("panicking"), [["walkTarget"]]);
  const w = classicWorld();
  const g = w.ghosts[0];
  place(g, junction(w));
  w.frt = true;
  assert.deepEqual(active(w, g), ["panicking"]);
  const rn = rnOf(w);
  assert.equal(behave(w, g), false, "no stay");
  assert.equal(rnOf(w) - rn, 1, "one draw: the random exit");
  assert.equal(g.rest, 0);
});

test("ghostBehavior: classic scatter = flee", () => {
  assert.deepEqual(leaf("fleeing"), [["fleeFrom"]]);
  assert.deepEqual(leaf("straying"), [["walkTarget"]]);
  const w = classicWorld();
  const g = w.ghosts[0];
  const at = junction(w);
  place(g, at);
  noHeroes(w);
  const h = w.heroes[0];
  h.alive = true;
  const [dx, dy] = DIRS.find(([ddx, ddy]) => w.cell(at[0] + ddx, at[1] + ddy));
  w.setPos(0, at[0] + dx, at[1] + dy, 0);
  w.sct = true;
  assert.deepEqual(active(w, g), ["fleeing"]);
  const want = steerAway(g, cellOf(h), { open: w.cell }, DEFAULTS.SEARCH_DEPTH);
  const rn = rnOf(w);
  behave(w, g);
  assert.equal(g.h, want);
  assert.equal(rnOf(w), rn, "no draw");
  noHeroes(w);
  assert.deepEqual(active(w, g), ["straying"], "nobody to flee: a random walk");
});

test("ghostBehavior: within CHASE_MC = BFS chase", () => {
  assert.deepEqual(leaf("chasing"), [["chaseNearest"]]);
  const w = classicWorld();
  const g = w.ghosts[0];
  const at = junction(w);
  place(g, at);
  noHeroes(w);
  const h = w.heroes[0];
  h.alive = true;
  const [dx, dy] = DIRS.find(([ddx, ddy]) => w.cell(at[0] + ddx, at[1] + ddy) && w.cell(at[0] + 2 * ddx, at[1] + 2 * ddy));
  w.setPos(0, at[0] + 2 * dx, at[1] + 2 * dy, 0);
  assert.deepEqual(active(w, g), ["chasing"]);
  const want = stepToward(g, cellOf(h), { open: w.cell }, DEFAULTS.SEARCH_DEPTH);
  const rn = rnOf(w);
  behave(w, g);
  assert.equal(g.h, want);
  assert.equal(rnOf(w), rn, "no draw");
  const far = classicWorld({ CHASE_MC: 1000 });
  const fg = far.ghosts[0];
  place(fg, at);
  noHeroes(far);
  far.heroes[0].alive = true;
  far.setPos(0, at[0] + 2 * dx, at[1] + 2 * dy, 0);
  assert.ok(!active(far, fg).includes("chasing"), "two cells away is past a 1-cell sight");
});

test("ghostBehavior: wander chance 60 on dot / 85 elsewhere from numbers", () => {
  assert.equal(NUMBERS.WANDER_DOT.at, "ghosts.default.wanderChance.dot");
  assert.equal(NUMBERS.WANDER_OPEN.at, "ghosts.default.wanderChance.open");
  assert.equal(DEFAULTS.WANDER_DOT, 60);
  assert.equal(DEFAULTS.WANDER_OPEN, 85);
  assert.equal(NUMBERS.WANDER_REST_MIN.at, "ghosts.default.wanderRest.min");
  assert.equal(NUMBERS.WANDER_REST_SPAN.at, "ghosts.default.wanderRest.span");
  assert.equal(DEFAULTS.WANDER_REST_MIN, 500);
  assert.equal(DEFAULTS.WANDER_REST_SPAN, 700);
  const REST = ["pickWithDelay", "ghosts.default.wanderRest.min", "ghosts.default.wanderRest.span"];
  assert.deepEqual(leaf("wanderDot"), [["randomPick", "ghosts.default.wanderChance.dot"], REST]);
  assert.deepEqual(leaf("wanderOpen"), [["randomPick", "ghosts.default.wanderChance.open"], REST]);
  // chance 100: never rests (two draws: chance, exit); chance 0: always
  // rests (three draws: chance, exit, rest)
  const run = (numbers, dot) => {
    const w = classicWorld(numbers);
    const g = w.ghosts[0];
    place(g, junction(w, dot));
    noHeroes(w);
    assert.deepEqual(active(w, g), [dot ? "wanderDot" : "wanderOpen"]);
    const rn = rnOf(w);
    behave(w, g);
    return { draws: rnOf(w) - rn, rest: g.rest };
  };
  assert.deepEqual(run({ WANDER_OPEN: 100, WANDER_DOT: 0 }, false), { draws: 2, rest: 0 });
  assert.deepEqual(run({ WANDER_OPEN: 0, WANDER_DOT: 100 }, true), { draws: 2, rest: 0 });
  const rested = run({ WANDER_OPEN: 0, WANDER_DOT: 100 }, false);
  assert.equal(rested.draws, 3);
  assert.ok(rested.rest > 0, "a rest");
  assert.equal(run({ WANDER_OPEN: 100, WANDER_DOT: 0 }, true).draws, 3);
});

// the world's rnd position after every tick of cl-pac-1. The layer's first
// step drew exactly as 5fcb113 (the last decideGhost; that fixture is in
// commit abaeea9); re-recorded for the second step, where the wander rest is
// per mille of the ghost's own pace instead of w.ct: the same draws per
// decision, the decisions come at other ticks (first change at tick 43).
// Maps are data: re-recorded on cl-pac-1 (was cl-gen-1, a generated maze)
test("rnd order: classic ghost wander draws the recorded sequence", async () => {
  const fix = JSON.parse(fs.readFileSync(
    path.join(ROOT, "test-b0", "fixtures", "rnd-trace-cl-pac-1.json"), "utf8"));
  const { scenarios } = require(path.join(ROOT, "tools/golden/scenarios.cjs"));
  const { runScenario } = require(path.join(ROOT, "tools/golden/run.cjs"));
  const sc = { ...scenarios.find((s) => s.id === fix.id), ticks: fix.ticks };
  const rn = [];
  const spy = { ...Core, createWorld(o) {
    const w = Core.createWorld(o), step = w.stepTick;
    w.stepTick = (...a) => { const r = step(...a); rn.push(rnOf(w)); return r; };
    return w;
  } };
  runScenario(spy, sc);
  assert.ok(new Set(fix.rn).size > 10, "the fixture has ghost decisions");
  assert.deepEqual(rn, fix.rn);
});

// final review: a template with no target throws (it no longer draws a
// wander step from rnd).
test("templateTarget with no target throws", async () => {
  const { GHOST_AIM_METHODS } = await import("../src/core/machine/ghost-aim.js");
  const world = { machine: { value: () => undefined } };
  assert.throws(() => GHOST_AIM_METHODS.templateTarget(null, { world, subject: {} }), /templateTarget: no target/);
});
