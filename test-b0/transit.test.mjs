// transit.test.mjs — world map (2026-11-19), Task 3: the paid transit's
// rules (plan Rulings R1, R6, R14). A seat that came in by portalIn with
// how "transit" holds the siege's entry shield open (shield[seat] =
// TRUCE_END): the ghosts leave it alone. The truce ends (shield[seat] =
// w.tick) when the owner sends truceOff, when the transit eats a ghost
// (siege row truceGhost) or when the seat leaves or dies (portalsLeave).
// The owner's powered pacman may eat a transit in truce (siege row
// truceHero). A tower gives the transit its energizer but never its flag
// (siegeFlag's guard), and a transit never takes the maze (win's guard,
// even by dots alone on a map with no towers). Attackers keep today's rows. Heroes and ghosts move
// through the real sim (stepTick -> advance -> killCheck).
import { test } from "node:test";
import assert from "node:assert/strict";

const Weave = (await import("./fixtures/core.mjs")).onMap("weave-50x70-portals");
const { SIEGE_SEATS, SHIELD_TICKS } = await import("../src/plugins/siege/index.js");
const { TRUCE_END } = await import("../src/plugins/portals/index.js");
const { DEFAULTS } = await import("../src/config/numbers.js");
const { POW_MS, POW_SHORT_MS, SCORE_DOT, SCORE_ENERG, SCORE_GHOST, TOWER_BACK } = DEFAULTS;

const OWNER = 0, TRANSIT = 1, OTHER = 2;
const N = 0;
const PORTAL = { x: 49, y: 35 };                 // weave's E portal (world.json)

const sg = w => w.layerState.siege;
const P = w => w.layerState.portals;
const keyOf = (x, y) => x * 1000 + y;
const cellOf = k => [(k / 1000) | 0, k % 1000];

// owned weave: SIEGE_SEATS seats, the owner (0) standing in its start
// spot, everyone else out, the ghosts standing still
function owned(){
  const G = Weave.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0;
  const w = Weave.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: SIEGE_SEATS, ghosts: G });
  for (const h of w.heroes) h.alive = false;
  w.heroes[OWNER].alive = true; w.heroes[OWNER].moving = false;
  for (const g of w.ghosts) g.rest = 1e9;
  return w;
}
// seat comes in (its "in") and through the E portal by `how`
function enter(w, seat, how){
  w.applySys(seat, { k: "in" });
  assert.equal(w.applyCmd(seat, { k: "portalIn", ...PORTAL, how }), true, how);
  return w.heroes[seat];
}
// the first open cell (row by row) with a wall to its north (a hero
// standing there facing north cannot start again: resumeCheck), no dot,
// energizer or tower, and no ghost or hero nearby, for a standing contact
function quietCell(w, skip = []){
  const busy = new Set([...w.dots, ...w.energ, ...w.towerCells, ...skip]);
  const far = (x, y) => w.ghosts.every(g => Math.abs(g.x / w.SCALE - x) + Math.abs(g.y / w.SCALE - y) > 6) &&
    w.heroes.every(h => !h.alive || Math.abs(h.x / w.SCALE - x) + Math.abs(h.y / w.SCALE - y) > 6);
  for (let y = 1; y < w.ROWS - 1; y++)
    for (let x = 1; x < w.COLS - 1; x++)
      if (w.cell(x, y) && !w.cell(x, y - 1) && !busy.has(keyOf(x, y)) && far(x, y)) return [x, y];
  throw new Error("no quiet cell");
}
// hero `seat` standing on (x, y), with power `pow`
function stand(w, seat, [x, y], pow = 0){
  const h = w.heroes[seat];
  h.alive = true; h.deadTo = null;
  w.setPos(seat, x, y, N);
  h.moving = false; h.pow = pow;
  return h;
}
// ghost 0 standing on (x, y)
function ghostOn(w, [x, y]){ w.ghostSet(0, x, y, N, 1e9); return w.ghosts[0]; }
// put hero `seat` (alive, moving) on the centre of cell `key`, heading
// into an open neighbour, and step one tick (siege-towers.test's visit)
function visit(w, seat, key){
  const h = w.heroes[seat];
  const [x, y] = cellOf(key);
  h.alive = true; h.moving = true; h.x = x * w.SCALE; h.y = y * w.SCALE;
  const d = w.DIRS.findIndex(([dx, dy]) => w.cell(x + dx, y + dy));
  h.h = d; h.want = d;
  w.stepTick();
  return h;
}
const steps = (w, n) => { for (let t = 0; t < n; t++) w.stepTick(); };

test("transit entry holds the shield open (the truce); attack and enter do not", () => {
  const w = owned();
  enter(w, TRANSIT, "transit");
  assert.equal(TRUCE_END, Number.MAX_SAFE_INTEGER);
  assert.equal(sg(w).shield[TRANSIT], TRUCE_END);
  // the snapshot takes it back (the siege restore accepts TRUCE_END)
  const c = Weave.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: SIEGE_SEATS,
    ghosts: Weave.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0 });
  c.restore(w.serialize());
  assert.equal(sg(c).shield[TRANSIT], TRUCE_END);
  assert.equal(c.wireHash(), w.wireHash());
  for (const how of ["attack", "enter"]){
    const a = owned();
    enter(a, OTHER, how);
    assert.equal(sg(a).shield[OTHER], a.tick + SHIELD_TICKS, how + ": today's entry shield");
  }
});

test("ghosts leave a transit alone", () => {
  const w = owned();
  enter(w, TRANSIT, "transit");
  const at = quietCell(w);
  const h = stand(w, TRANSIT, at);
  const g = ghostOn(w, at);
  for (let t = 0; t < 600; t++){
    w.stepTick();
    assert.equal(h.alive, true, "alive at tick " + t);
    assert.ok(!g.eaten, "the ghost not eaten at tick " + t);
  }
  assert.equal(sg(w).shield[TRANSIT], TRUCE_END, "the truce holds");
});

test("owner's truceOff ends it", () => {
  const w = owned();
  enter(w, TRANSIT, "transit");
  enter(w, OTHER, "attack");
  const before = w.wireHash();
  // not the owner's seat; not a transit seat; not a seat
  assert.equal(w.applyCmd(OTHER, { k: "truceOff", seat: TRANSIT }), false, "seat 2 is not the owner");
  assert.equal(w.applyCmd(OWNER, { k: "truceOff", seat: OTHER }), false, "seat 2 is not in transit");
  assert.equal(w.applyCmd(OWNER, { k: "truceOff", seat: OWNER }), false, "the owner is not in transit");
  assert.equal(w.applyCmd(OWNER, { k: "truceOff" }), false, "no seat");
  assert.equal(w.applyCmd(OWNER, { k: "truceOff", seat: -1 }), false, "bad seat");
  assert.equal(w.wireHash(), before, "nothing changed");
  // the owner's command
  assert.equal(w.applyCmd(OWNER, { k: "truceOff", seat: TRANSIT }), true);
  assert.equal(sg(w).shield[TRANSIT], w.tick);
  assert.equal(w.transit(TRANSIT), true, "still a transit (no flags)");
  assert.equal(w.applyCmd(OWNER, { k: "truceOff", seat: TRANSIT }), false, "the truce is already off");
  // the next contact with a normal ghost kills it by today's siege row
  const at = quietCell(w);
  const h = stand(w, TRANSIT, at);
  ghostOn(w, at);
  steps(w, 5);
  assert.equal(h.alive, false, "eaten");
  assert.deepEqual(h.deadTo, { key: "by.ghost" });
});

test("eating a ghost ends it", () => {
  const w = owned();
  enter(w, TRANSIT, "transit");
  const at = quietCell(w);
  const h = stand(w, TRANSIT, at, POW_MS);
  const g = ghostOn(w, at);
  const s0 = h.score, tick = w.tick;
  w.stepTick();
  assert.equal(g.eaten, true, "the ghost is eaten");
  assert.equal(h.score, s0 + SCORE_GHOST);
  assert.equal(h.alive, true);
  assert.equal(sg(w).shield[TRANSIT], tick, "the truce is off (shield = the eating tick)");
  assert.equal(w.applyCmd(OWNER, { k: "truceOff", seat: TRANSIT }), false, "nothing left to end");
  assert.equal(w.transit(TRANSIT), true);
});

test("a plain transit meeting a ghost keeps the truce; the steering probe never ends it", () => {
  // plain: pass (the ghost is not eaten, the truce stays)
  const w = owned();
  enter(w, TRANSIT, "transit");
  const at = quietCell(w);
  const h = stand(w, TRANSIT, at);
  ghostOn(w, at);
  steps(w, 20);
  assert.equal(h.alive, true);
  assert.equal(sg(w).shield[TRANSIT], TRUCE_END);
  // powered: a ghost's steering asks the same row from afar (w.blocksGhost,
  // the walls probe on copies of the pair, no touch): the truce stays and
  // the ghost is not eaten; only a real touch ends it (next test)
  const v = owned();
  enter(v, TRANSIT, "transit");
  const [x, y] = quietCell(v);
  const hv = stand(v, TRANSIT, [x, y], POW_MS);
  const g = v.ghosts[0];
  const s0 = hv.score;
  assert.equal(v.blocksGhost(g, x, y), false, "no wall: a transit eats the ghost it touches");
  assert.equal(sg(v).shield[TRANSIT], TRUCE_END, "the probe leaves the truce on");
  assert.equal(hv.score, s0, "and the score");
  assert.ok(!g.eaten);
});

test("owner eats a transit", () => {
  const w = owned();
  enter(w, TRANSIT, "transit");
  const at = quietCell(w);
  const t = stand(w, TRANSIT, at);
  const o = stand(w, OWNER, at, POW_MS);
  const tick = w.tick;
  w.stepTick();
  assert.equal(t.alive, false, "the transit is eaten");
  assert.deepEqual(t.deadTo, { key: "by.heroPowered", n: OWNER + 1 });
  assert.equal(o.alive, true);
  assert.equal(w.transit(TRANSIT), false, "its death ends the transit");
  assert.equal(sg(w).shield[TRANSIT], tick, "and the truce (shield = the death's tick)");

  // a powered owner meeting a plain attacker still in his entry shield:
  // both live, as today
  const v = owned();
  enter(v, OTHER, "attack");
  const at2 = quietCell(v);
  const a = stand(v, OTHER, at2);
  const o2 = stand(v, OWNER, at2, POW_MS);
  steps(v, 5);
  assert.ok(v.tick < sg(v).shield[OTHER], "still shielded");
  assert.equal(a.alive, true);
  assert.equal(o2.alive, true);
});

test("shielded attacker unchanged", () => {
  const w = owned();
  enter(w, OTHER, "attack");
  const at = quietCell(w);
  const h = stand(w, OTHER, at, POW_MS);
  const g = ghostOn(w, at);
  const s0 = h.score, shield = sg(w).shield[OTHER];
  steps(w, 5);
  assert.equal(h.alive, true);
  assert.ok(!g.eaten, "pass: the ghost is not eaten");
  assert.equal(h.score, s0);
  assert.equal(sg(w).shield[OTHER], shield, "the entry shield as it was");
});

test("transit eats dots and energizers", () => {
  const w = owned();
  const h = enter(w, TRANSIT, "transit");
  // owned starts with no energizer in w.energ (the towers hold theirs, the
  // random ones come later): one is put on a quiet cell, as a pickup would
  const dot = [...w.dots][0], en = keyOf(...quietCell(w));
  w.energ.add(en);
  let s0 = h.score;
  visit(w, TRANSIT, dot);
  assert.equal(w.dots.has(dot), false, "the dot eaten");
  assert.equal(h.score, s0 + SCORE_DOT);
  s0 = h.score;
  visit(w, TRANSIT, en);
  assert.equal(w.energ.has(en), false, "the energizer eaten");
  assert.equal(h.score, s0 + SCORE_ENERG);
  assert.ok(h.pow > 0, "powered");
});

test("transit cannot change a flag", () => {
  const w = owned();
  enter(w, TRANSIT, "transit");
  const s = sg(w);
  const key = w.towerCells[1];
  const flags = s.flags.slice();
  const h = visit(w, TRANSIT, key);
  // owner 2026-12-09: a transit is a foreigner, so the short window
  assert.ok(h.pow > POW_SHORT_MS - 100 && h.pow <= POW_SHORT_MS, "the tower's energizer: power POW_SHORT_MS");
  assert.notEqual(s.towerBack[1], -1, "the energizer is gone");
  assert.ok(s.towerBack[1] > w.tick && s.towerBack[1] <= w.tick + TOWER_BACK, "until TOWER_BACK");
  assert.deepEqual(s.flags, flags, "the flags unchanged");
  // again later: still no flag
  steps(w, 3);
  visit(w, TRANSIT, key);
  assert.deepEqual(s.flags, flags);

  // an attacker on the same tower changes the flag as today
  const a = owned();
  enter(a, OTHER, "attack");
  visit(a, OTHER, key);
  assert.equal(sg(a).flags[1], OTHER);
  assert.ok(a.heroes[OTHER].pow > 0);
});

test("attacker unchanged: the entry shield ends after SHIELD_TICKS", () => {
  const w = owned();
  enter(w, OTHER, "attack");
  assert.equal(w.transit(OTHER), false);
  const end = sg(w).shield[OTHER];
  assert.equal(end, w.tick + SHIELD_TICKS);
  const at = quietCell(w);
  const h = stand(w, OTHER, at);
  ghostOn(w, at);
  while (w.tick < end){ w.stepTick(); if (w.tick < end) assert.equal(h.alive, true); }
  steps(w, 3);
  assert.equal(h.alive, false, "eaten once the shield is off");
});

test("leaving or dying drops the seat from transit and ends the truce", () => {
  // out (the siege's leaf, as core-cmds' exit)
  const w = owned();
  enter(w, TRANSIT, "transit");
  w.applySys(TRANSIT, { k: "out" });
  assert.equal(w.transit(TRANSIT), false, "out: no longer a transit");
  assert.equal(sg(w).shield[TRANSIT], w.tick, "out: the truce over");
  assert.deepEqual(P(w).transit, []);
  // away past deadMs (siegeAwayOut)
  const v = owned();
  enter(v, TRANSIT, "transit");
  enter(v, OTHER, "attack");                     // an attack is on: away stays in
  v.applySys(TRANSIT, { k: "away" });
  steps(v, v.numbers.AWAY_TICKS + 1);
  assert.equal(v.heroes[TRANSIT].alive, false);
  assert.equal(v.transit(TRANSIT), false, "away out: no longer a transit");
  // a later entry by attack is an attacker, with today's shield
  enter(v, TRANSIT, "attack");
  assert.equal(v.transit(TRANSIT), false);
  assert.equal(sg(v).shield[TRANSIT], v.tick + SHIELD_TICKS);
  // a transit that comes in again by attack (its "in", then portalIn) is
  // no longer a transit and keeps the fresh entry shield of that "in"
  const r = owned();
  enter(r, TRANSIT, "transit");
  enter(r, TRANSIT, "attack");
  assert.equal(r.transit(TRANSIT), false);
  assert.equal(sg(r).shield[TRANSIT], r.tick + SHIELD_TICKS);
  // an attacker's out leaves its shield alone (no transit, nothing to end)
  const a = owned();
  enter(a, OTHER, "attack");
  const sh = sg(a).shield[OTHER];
  a.applySys(OTHER, { k: "out" });
  assert.equal(sg(a).shield[OTHER], sh);
});

test("rows: the two transit-aware siege rows", () => {
  const siege = Weave.STD_PLUGINS.find(p => p.id === "siege");
  const I = siege.tables.interaction.collide.hero;
  assert.deepEqual(I.ghost.owned.foreign.on.powered.normal["*"], [["truceGhost", "score.ghost"]]);
  assert.deepEqual(I.ghost.owned.foreign.on.plain.normal["*"], [["pass"]]);
  assert.deepEqual(I.hero.owned.foreign["off/on"].powered.plain["*"], [["truceHero", "b"]]);
  assert.deepEqual(I.hero.owned["*"]["off/on"], { "*": { "*": { "*": [["pass"]] } } });
});

// ---- fix round 1: a transit never takes the maze (owner's ruling) ---------

// weave with every T made a plain dot: no towers, so win() needs the dots only
const TOWERLESS = Weave.MAP.split("\n").map(r => (r.startsWith(";") ? r : r.replace(/T/g, "."))).join("\n");
function ownedTowerless(){
  const G = Weave.createWorld({ seed: 9, mode: "conquest", layout: TOWERLESS }).cq.start.n0;
  const w = Weave.createWorld({ seed: 9, mode: "conquest", owned: true, layout: TOWERLESS, nHeroes: SIEGE_SEATS, ghosts: G,
                               numbers: { NEED_PCT: 75 } });   // a tower-less map is taken by dots
  for (const h of w.heroes) h.alive = false;
  w.heroes[OWNER].alive = true; w.heroes[OWNER].moving = false;
  for (const g of w.ghosts) g.rest = 1e9;
  return w;
}
// seat visits every start dot still there and away from the ghosts and the
// owner, then one more tick (win runs at the start of a play tick)
function eatAll(w, seat){
  const near = (k, x, y) => Math.abs(x - ((k / 1000) | 0)) + Math.abs(y - (k % 1000)) <= 3;
  const clear = k => w.ghosts.every(g => !near(k, g.x / w.SCALE, g.y / w.SCALE)) &&
    !near(k, w.heroes[OWNER].x / w.SCALE, w.heroes[OWNER].y / w.SCALE);
  for (const k of w.cq.start.dots) if (w.dots.has(k) && clear(k)) visit(w, seat, k);
  w.stepTick();
}

test("a transit that eats every dot on a tower-less owned map does not take it; an attacker still does", () => {
  const w = ownedTowerless();
  assert.equal(w.towerCells.length ?? w.towerCells.size, 0);
  assert.deepEqual(sg(w).flags, []);
  enter(w, TRANSIT, "transit");
  eatAll(w, TRANSIT);
  assert.ok(w.heroes[TRANSIT].alive, "the transit lived");
  assert.equal(w.ownerSeat, OWNER, "a transit took the maze");
  assert.ok(sg(w).eaten[TRANSIT] >= sg(w).need, "the transit ate enough dots");
  steps(w, 3);
  assert.equal(w.ownerSeat, OWNER, "a transit took the maze");
  assert.notEqual(w.msg, "siege.mazeTaken");
  assert.deepEqual((w.out || []).filter(e => e.k === "owner"), []);

  const a = ownedTowerless();
  enter(a, OTHER, "attack");
  eatAll(a, OTHER);
  assert.ok(a.heroes[OTHER].alive, "the attacker lived");
  assert.equal(a.ownerSeat, OTHER, "the attacker took the maze as today");
});
