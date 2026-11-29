// portals.test.mjs — world map (2026-11-19), Task 2: the portals plugin
// (src/plugins/portals; plan Rulings R2, R3, R5). Nobody stands on a portal:
// the hero that reaches a portal cell's centre is parked off the board on
// that tick (no seat event, no death); portalBack puts it back just inside,
// portalOut takes the seat out, portalIn places an entrant just inside the
// portal on the tick of its "in". The conquest dot / tower rows note the
// seat that took them (finisher). Heroes and ghosts move through the real sim.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const Pac = (await import("./fixtures/core.mjs")).onMap("pacman-28x31-portals");
const Weave = Pac.onMap("weave-50x70-portals");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");
const { keyOf, cellOf } = await import("../src/core/machine/util.js");
const { DIRS } = await import("../src/core/units.js");

const WORLD = JSON.parse(fs.readFileSync(new URL("../src/config/world.json", import.meta.url), "utf8"));
const FORM = Object.fromEntries(WORLD.forms.map(f => [f.map, f.portals]));
const PAC = FORM["pacman-28x31-portals"], WEAVE = FORM["weave-50x70-portals"];
const N = 0, E = 1, S = 2, W = 3;
const NO_PORTALS = Pac.STD_PLUGINS.filter(p => p.id !== "portals");

const P = w => w.layerState.portals;
const sg = w => w.layerState.siege;
const still = w => { for (const g of w.ghosts) g.rest = 1e9; };   // ghosts stay put
const at = (h, [x, y]) => h.x === x * Pac.SCALE && h.y === y * Pac.SCALE;
// the portal's one floor neighbour [x, y] and the heading from the portal to it
function inside(w, [x, y]){
  const c = DIRS.map(([dx, dy], h) => ({ x: x + dx, y: y + dy, h }))
    .filter(c => w.at(c.x, c.y).some(([l, k]) => l === "terrain" && k === "floor"));
  assert.equal(c.length, 1, "one floor neighbour");
  return { cell: [c[0].x, c[0].y], away: c[0].h, toward: (c[0].h + 2) % 4 };
}

function conquest(opts = {}){
  const w = Pac.createWorld({ seed: 1, mode: "conquest", ...opts });
  still(w);
  w.start();
  return w;
}
function ownedWeave(){
  const G = Weave.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0;
  const w = Weave.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: SIEGE_SEATS, ghosts: G });
  for (const h of w.heroes) h.alive = false;
  still(w);
  return w;
}
// seat walks into portal p from its inside; returns the tick it parked
function walkIn(w, seat, p, max = 200){
  const ins = inside(w, p);
  w.setPos(seat, ins.cell[0], ins.cell[1], ins.toward);
  for (let t = 0; t < max; t++){
    w.stepTick();
    const h = w.heroes[seat];
    if (at(h, p)) return { t, h };
  }
  throw new Error("never reached the portal");
}

test("reaching a portal parks the hero", () => {
  const w = conquest();
  const h = w.heroes[0];
  w.setPos(0, 14, 3, N);                       // the corridor up to the N portal
  let parked = -1;
  for (let t = 0; t < 100 && parked < 0; t++){
    w.stepTick();
    assert.ok(!(h.alive && at(h, PAC.N)), "never alive on the portal centre (tick " + t + ")");
    if (at(h, PAC.N)) parked = t;
  }
  assert.ok(parked >= 0, "reached the portal");
  assert.equal(h.alive, false);
  assert.equal(h.moving, false);
  assert.deepEqual(P(w).parked, { 0: "N" });
});

test("parking is not a death", () => {
  const w = conquest();
  walkIn(w, 0, PAC.N);
  for (let t = 0; t < 600; t++){
    w.stepTick();
    assert.deepEqual(w.out, [], "no outcome");
  }
  assert.equal(w.state, "play", "not failed, not won");
  assert.equal(w.cq.attempt, 1);
  assert.equal(w.cq.coolUntil, -1);
  assert.equal(w.heroes[0].deadTo, null, "no death marker");
  assert.deepEqual(P(w).parked, { 0: "N" });

  // owned, with the siege: the owner (0) and an attacker (1) park; no
  // siegeOut (fall) and no siegeAway effect
  const o = ownedWeave();
  o.heroes[0].alive = true;
  o.applySys(1, { k: "in" });
  walkIn(o, 0, WEAVE.W);
  walkIn(o, 1, WEAVE.E);
  const eaten = sg(o).eaten[1];   // the dots it ate on the way in
  for (let t = 0; t < 600; t++){
    o.stepTick();
    assert.deepEqual(o.out, [], "no outcome");
  }
  assert.deepEqual(P(o).parked, { 0: "W", 1: "E" });
  assert.deepEqual([sg(o).away[0], sg(o).away[1]], [-1, -1], "no away");
  assert.deepEqual([sg(o).reenter[0], sg(o).reenter[1]], [0, 0], "no fall");
  assert.equal(sg(o).eaten[1], eaten, "the attacker's counter kept");
  assert.equal(o.ownerSeat, 0);
  assert.deepEqual([o.heroes[0].deadTo, o.heroes[1].deadTo], [null, null]);
});

test("cancel puts it back inside", () => {
  const w = conquest();
  walkIn(w, 0, PAC.N);
  assert.equal(w.applyCmd(0, { k: "portalBack" }), true);
  const h = w.heroes[0];
  assert.ok(at(h, [14, 1]), "on the floor neighbour");
  assert.equal(h.h, S, "heading away");
  assert.equal(h.alive, true);
  assert.equal(h.moving, false);
  assert.deepEqual(P(w).parked, {});
  for (let t = 0; t < 60; t++){
    w.stepTick();
    const c = cellOf(h);
    assert.notDeepEqual([c.x, c.y], PAC.N, "never re-enters the portal (tick " + t + ")");
    assert.equal(h.alive, true);
  }
  assert.deepEqual(P(w).parked, {});
  // not parked any more: a second cancel is refused
  assert.equal(w.applyCmd(0, { k: "portalBack" }), false);
});

// owner 2026-11-28 (one ENTER, Task 1): a closed exit is the classic tunnel:
// portalWrap brings the parked hero out of the opposite portal, heading away
function wrapsTo(from, to){
  const w = conquest();
  walkIn(w, 0, from);
  assert.equal(w.applyCmd(0, { k: "portalWrap" }), true);
  const h = w.heroes[0], ins = inside(w, to);
  assert.ok(at(h, ins.cell), "on the opposite portal's floor neighbour");
  assert.equal(h.h, ins.away, "heading away from that portal");
  assert.equal(h.alive, true);
  assert.equal(h.moving, false);
  assert.equal(P(w).parked[0], undefined);
}

test("portalWrap: parked at W comes out inside E, heading away", () => {
  wrapsTo(PAC.W, PAC.E);
});

test("portalWrap: N comes out at S", () => {
  wrapsTo(PAC.N, PAC.S);
});

test("portalWrap: not parked is refused", () => {
  const w = conquest();
  assert.equal(w.applyCmd(0, { k: "portalWrap" }), false);
});

// a single W portal (0, 1): no E portal to come out of
const ONE_PORTAL = [
  "#########",
  "@..P....#",
  "#.......#",
  "#...G...#",
  "#.......#",
  "#########"].join("\n");

test("portalWrap: no opposite portal falls back to its own side", () => {
  const w = conquest({ layout: ONE_PORTAL, numbers: { CQ_NEED_PCT: 100 } });
  walkIn(w, 0, [0, 1]);
  assert.equal(w.applyCmd(0, { k: "portalWrap" }), true);
  const h = w.heroes[0], ins = inside(w, [0, 1]);
  assert.ok(at(h, ins.cell), "on W's floor neighbour");
  assert.equal(h.h, ins.away);
  assert.equal(h.alive, true);
  assert.deepEqual(P(w).parked, {});
});

test("portalWrap is deterministic", () => {
  const run = () => {
    const w = conquest();
    walkIn(w, 0, PAC.W);
    assert.equal(w.applyCmd(0, { k: "portalWrap" }), true);
    for (let t = 0; t < 20; t++) w.stepTick();
    return w.wireHash();
  };
  assert.equal(run(), run());
});

test("portalOut takes the parked seat out", () => {
  const w = conquest({ nHeroes: 2 });
  const before = w.wireHash();
  assert.equal(w.applyCmd(1, { k: "portalOut" }), false, "not parked");
  assert.equal(w.wireHash(), before, "nothing changed");
  assert.equal(w.heroes[1].alive, true);
  walkIn(w, 0, PAC.N);
  assert.equal(w.applyCmd(0, { k: "portalOut" }), true);
  assert.equal(w.heroes[0].alive, false, "the seat is out");
  assert.deepEqual(P(w).parked, {});
  assert.equal(w.applyCmd(0, { k: "portalBack" }), false, "out, not parked");
});

// world-map Task 12 (the browser gate): a seat that went out by a portal
// must not come back standing on it (spec "В портала не се стои"; "Смърт →
// своя квадрат, на началното място"). The owner's later entry with no
// portalIn (MY MAZE again, home after a death or a refused join: the
// relay's out+in leaves the hero where the snapshot has it) found it alive
// on the portal centre, never parked again. portalOut sets it at its entry
// spot, standing, off the scene.
test("portalOut leaves the hero at its entry spot, not on the portal", () => {
  for (const [side, p] of Object.entries(WEAVE)){
    const w = ownedWeave();
    w.applySys(0, { k: "in" });
    walkIn(w, 0, p);
    const spot = w.entrySpot(0);
    assert.equal(w.applyCmd(0, { k: "portalOut" }), true, side);
    const h = w.heroes[0];
    assert.equal(h.alive, false, side + ": out");
    assert.ok(at(h, spot), side + ": at the entry spot " + spot + ", not " + [h.x / Weave.SCALE, h.y / Weave.SCALE]);
    assert.equal(h.moving, false, side);
    w.applySys(0, { k: "out" });            // the relay's tick-0 out+in (a fresh room)
    w.applySys(0, { k: "in" });
    assert.equal(h.alive, true, side);
    assert.ok(!at(h, p), side + ": not on the portal again");
    w.stepTick();
    assert.deepEqual(P(w).parked, {}, side + ": not parked");
  }
});

test("portalIn places the hero just inside on the same tick as in", () => {
  for (const [side, p] of Object.entries(WEAVE)){
    const w = ownedWeave();
    w.heroes[0].alive = true;
    w.applySys(1, { k: "out" });
    w.applySys(1, { k: "in" });
    assert.equal(w.applyCmd(1, { k: "portalIn", x: p[0], y: p[1], how: "transit" }), true);
    const h = w.heroes[1], ins = inside(w, p);
    assert.ok(at(h, ins.cell), side + ": placed on the floor neighbour");
    assert.equal(h.h, ins.away, side + ": heading away");
    assert.equal(h.want, ins.away, side + ": wants away");
    assert.equal(h.moving, false);
    w.stepTick();
    assert.equal(h.alive, true, side);
    assert.equal(h.h, ins.away, side + ": still heading away");
    const c = cellOf(h);
    assert.notDeepEqual([c.x, c.y], p, side + ": not on the portal");
    assert.ok(Math.abs(c.x - ins.cell[0]) + Math.abs(c.y - ins.cell[1]) <= 1, side + ": just inside");
    assert.equal(w.transit(1), true);
    assert.equal(w.transit(0), false);
    assert.deepEqual(P(w).transit, [1]);
  }
  // the E portal of the weave form: its floor neighbour is north, along the border
  assert.deepEqual(inside(ownedWeave(), WEAVE.E), { cell: [49, 34], away: N, toward: S });
});

test("everyone takes", () => {
  const w = conquest({ nHeroes: 2 });
  w.heroes[0].moving = false;
  assert.equal(w.applyCmd(1, { k: "portalIn", x: PAC.S[0], y: PAC.S[1], how: "enter" }), true);
  assert.equal(w.transit(1), false);
  // a dot (1,4), the tower (1,5), an energizer (1,6) south of (1,3)
  const dot = keyOf(1, 4), tower = keyOf(1, 5), en = keyOf(1, 6);
  w.dots.delete(en); w.energ.add(en);
  const ti = w.layerState.towers.list.findIndex(t => t.key === tower);
  assert.ok(ti >= 0 && w.dots.has(dot));
  w.setPos(1, 1, 3, S);
  const h = w.heroes[1], score0 = h.score;
  let towerPow = 0;
  for (let t = 0; t < 40; t++){
    w.stepTick();
    if (w.layerState.towers.list[ti].taken && !towerPow) towerPow = h.pow;
  }
  assert.equal(w.dots.has(dot), false, "the dot");
  assert.equal(w.layerState.towers.list[ti].taken, true, "the tower");
  assert.ok(towerPow > 0, "the tower's power");
  assert.equal(w.energ.has(en), false, "the energizer");
  assert.ok(h.score > score0);
  assert.equal(P(w).finisher, 1);
});

// the hero eats the last thing at (13,27), west of the start: the standard win
function lastDot(plugins){
  const w = Pac.createWorld({ seed: 1, mode: "conquest", numbers: { CQ_NEED_PCT: 100 }, ...(plugins ? { plugins } : {}) });
  still(w);
  w.dots = new Set([keyOf(13, 27)]);
  for (const t of w.layerState.towers.list){ t.taken = true; w.energ.delete(t.key); }
  w.start();
  w.setPos(0, 14, 27, W);
  for (let t = 0; t < 200 && w.state === "play"; t++) w.stepTick();
  return w;
}

test("standard win unchanged", () => {
  const a = lastDot(null), b = lastDot(NO_PORTALS);
  assert.equal(a.state, "win");
  assert.deepEqual([a.tick, a.state, a.conquered, a.msg], [b.tick, b.state, b.conquered, b.msg]);
  assert.equal(a.tickHash(), b.tickHash());
  assert.equal(P(a).finisher, 0, "the seat whose move won");
  assert.equal(b.layerState.portals, undefined);
});

test("bad portalIn refused", () => {
  const w = conquest();
  const before = w.wireHash();
  const bad = [
    { k: "portalIn", x: 14, y: 1, how: "enter" },             // floor, not a portal
    { k: "portalIn", x: PAC.N[0], y: PAC.N[1], how: "fly" },   // unknown how
    { k: "portalIn", x: PAC.N[0], y: PAC.N[1] },               // no how
    { k: "portalIn", x: "14", y: 0, how: "enter" },            // not a cell
    { k: "portalIn", x: -1, y: 0, how: "enter" },              // off the map
  ];
  for (const c of bad) assert.equal(w.applyCmd(0, c), false, JSON.stringify(c));
  w.heroes[0].alive = false;
  assert.equal(w.applyCmd(0, { k: "portalIn", x: PAC.N[0], y: PAC.N[1], how: "enter" }), false, "dead hero");
  w.heroes[0].alive = true;
  assert.equal(w.wireHash(), before);
});

test("layer in the hash and the snapshot", () => {
  const a = conquest(), b = conquest();
  assert.equal(a.wireHash(), b.wireHash());
  P(b).parked[0] = "N";
  assert.notEqual(a.wireHash(), b.wireHash());
  P(b).finisher = 0; P(b).transit = [0];
  const c = conquest();
  c.restore(b.serialize());
  assert.equal(c.wireHash(), b.wireHash());
  assert.deepEqual(P(c), { parked: { 0: "N" }, finisher: 0, transit: [0] });
  assert.equal(c.transit(0), true);
  const bad = JSON.parse(b.serialize());
  bad.layers.portals.parked = { 0: "X" };
  assert.throws(() => c.restore(JSON.stringify(bad)), /invalid layer portals/);
  bad.layers.portals = { parked: {}, finisher: -1, transit: [2, 1] };
  assert.throws(() => c.restore(JSON.stringify(bad)), /invalid layer portals/);
});

// fix round 1 (coordinator ruling on R2): a parked attacker is still in the
// siege; portalBack finds it on, portalOut ends it the normal leave way
function siegeParked(){
  const o = ownedWeave();
  o.heroes[0].alive = true;
  o.applySys(1, { k: "in" });
  walkIn(o, 1, WEAVE.E);
  assert.equal(sg(o).on, 1, "the attack is on");
  assert.ok(sg(o).dotBack.length > 0, "it ate on the way");
  return o;
}
const startDots = o => o.cq.start.dots.length ?? o.cq.start.dots.size;

test("a parked attacker keeps the siege on; portalBack finds it there", () => {
  const o = siegeParked();
  const flags = sg(o).flags.slice(), eaten = sg(o).eaten[1];
  for (let t = 0; t < 3; t++) o.stepTick();
  assert.equal(sg(o).on, 1, "still on while parked");
  assert.ok(sg(o).dotBack.length > 0, "the eaten dots are not all back");
  assert.ok(o.dots.size < startDots(o), "the maze is not reset whole");
  assert.deepEqual(sg(o).flags, flags, "flags unchanged");
  assert.equal(o.applyCmd(1, { k: "portalBack" }), true);
  o.stepTick();
  assert.equal(sg(o).on, 1, "on after portalBack");
  assert.equal(sg(o).eaten[1], eaten);
  assert.deepEqual(sg(o).flags, flags);
});

test("a parked attacker's portalOut ends the siege the normal leave way", () => {
  const o = siegeParked();
  assert.equal(o.applyCmd(1, { k: "portalOut" }), true);
  assert.deepEqual(P(o).parked, {});
  assert.equal(sg(o).eaten[1], 0, "fall: the counter gone");
  o.stepTick();
  assert.equal(sg(o).on, 0, "the siege is over");
  assert.equal(o.dots.size, startDots(o), "the maze back whole");
  assert.ok(sg(o).flags.every(f => f === o.ownerSeat), "every flag the owner's");
});

// fix round 1: a parked seat's next seat event clears the stale entry
test("stale parked: in / back clear it, portalIn at once, the siege's out at once", () => {
  // core leaves (conquest): out keeps it, the next in clears it on the next tick
  const w = conquest({ nHeroes: 2 });
  walkIn(w, 1, PAC.N);
  w.applySys(1, { k: "out" });
  assert.deepEqual(P(w).parked, { 1: "N" }, "the core's out does not see it");
  w.applySys(1, { k: "in" });
  w.stepTick();
  assert.deepEqual(P(w).parked, {}, "in: cleared");
  // away / back
  walkIn(w, 1, PAC.N);
  w.applySys(1, { k: "away" });
  w.applySys(1, { k: "back" });
  w.stepTick();
  assert.deepEqual(P(w).parked, {}, "back: cleared");
  // in, then portalIn on the same tick: cleared at once
  walkIn(w, 1, PAC.N);
  w.applySys(1, { k: "out" });
  w.applySys(1, { k: "in" });
  assert.equal(w.applyCmd(1, { k: "portalIn", x: PAC.S[0], y: PAC.S[1], how: "enter" }), true);
  assert.deepEqual(P(w).parked, {}, "portalIn: cleared");
  // owned: the siege's out leaf clears it at once
  const o = siegeParked();
  o.applySys(1, { k: "out" });
  assert.deepEqual(P(o).parked, {}, "the siege's out: cleared");
  o.stepTick();
  assert.equal(sg(o).on, 0);
});
