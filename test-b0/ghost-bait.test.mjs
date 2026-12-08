// ghost-bait.test.mjs — ghost-command Task 3: the bait's radar. A foreign hero
// within BAIT_RADAR path cells of the bait springs ONE "bait" event: every
// living ghost (free, patrol or old template) gets an order beside its
// template (exits of the bait held, the rest chase). The event ends like the
// ambush (death / escape / power -> flee); the rest goes in the layer radar.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("weave");
const { DEFAULTS, checkConfig } = await import("../src/config/numbers.js");
const { events, members, orderOf } = await import("../src/plugins/ghost-orders/index.js");
const { pointSpots, assignPincer } = await import("../src/plugins/ghost-ambush/pincer.js");
const { ON_DETECT_KEYS } = await import("../src/plugins/ghost-patrol/index.js");
const { newEvent, give } = await import("../src/plugins/ghost-orders/index.js");
const { baitOf } = await import("../src/plugins/artifacts/bait.js");

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => x * 1000 + y;
const xyOf = k => [(k / 1000) | 0, k % 1000];
const cellOf = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const reachable = (w, x, y) => w.cell(x, y) && w.reach.has(y * w.COLS + x);
const wallDir = (w, x, y) => DIRS.findIndex(([dx, dy]) => !w.cell(x + dx, y + dy));
const { BAIT_RADAR: RADAR, AMBUSH_ESCAPE: ESCAPE, AMBUSH_REST: REST } = DEFAULTS;

function bfs(w, ...starts){
  const d = new Map(starts.map(([x, y]) => [key(x, y), 0]));
  let fr = starts.slice();
  for (let s = 1; fr.length; s++){
    const nx = [];
    for (const [x, y] of fr)
      for (const [dx, dy] of DIRS){
        const k = key(x + dx, y + dy);
        if (!d.has(k) && w.cell(x + dx, y + dy)){ d.set(k, s); nx.push([x + dx, y + dy]); }
      }
    fr = nx;
  }
  return d;
}
const R = w => w.layerState.radar;
const step = w => { w.setWant(w.ownerSeat, 0); w.stepTick(); assert.equal(w.loopErr, ""); };

// owned, 4 ghosts far away (free), the bait on a cell, the intruder parked at
// BFS distance `d` from the bait; `d2` puts the owner at that distance
function setup(d, { ghosts = 4, seed0 = 1, numbers, near = true } = {}){
  for (let seed = seed0; seed < 80; seed++){
    const w = Core.createWorld({ seed, mode: "conquest", owned: true, nHeroes: 2, ghosts, numbers });
    const intr = w.heroes.find(h => h.id !== w.ownerSeat);
    const own = w.heroes.find(h => h.id === w.ownerSeat);
    const cells = [...bfs(w, cellOf(own))].filter(([k, v]) => v > 30 && reachable(w, ...xyOf(k)));
    for (const [bk] of cells.filter((_, i) => i % 7 === seed % 7).slice(0, 30)){
      const [bx, by] = xyOf(bk);
      const db = bfs(w, [bx, by]);
      const spot = [...db].find(([k, v]) => v === d && reachable(w, ...xyOf(k)) && wallDir(w, ...xyOf(k)) >= 0);
      if (!spot) continue;
      const di = bfs(w, xyOf(spot[0]));
      const far = [...di].filter(([k, v]) => v > 40 && reachable(w, ...xyOf(k))).map(([k]) => k);
      if (far.length < ghosts * 5) continue;
      w.energ.clear();
      const ok = w.applyCmd(w.ownerSeat, { k: "baitSet", type: "bombs", count: 1, left: null, hp: null, x: bx, y: by });
      if (!ok || !baitOf(w)) continue;
      const [sx, sy] = xyOf(spot[0]);
      w.setPos(intr.id, sx, sy, wallDir(w, sx, sy));
      w.ghosts.forEach((g, i) => w.ghostSet(i, ...xyOf(far[i * 5]), g.h, 0));
      // ghost 0 close (6 steps) so the event is not over by escape at once
      const nearK = [...di].find(([k, v]) => v === 6 && reachable(w, ...xyOf(k)));
      if (near && nearK) w.ghostSet(0, ...xyOf(nearK[0]), w.ghosts[0].h, 0);
      return { w, intr, own, bait: [bx, by], spot: xyOf(spot[0]) };
    }
  }
  throw new Error("no setup for d = " + d);
}
const ev = w => events(w, "bait");
const slots = w => w.ghosts.map((g, i) => orderOf(w, i));

test("BAIT_RADAR is 10 in DEFAULTS and checkConfig passes", () => {
  assert.equal(RADAR, 10);
  assert.doesNotThrow(() => checkConfig());
});

test("pointSpots: no front/back cell; exits nearest first; assignPincer skips null cells, commander -1", () => {
  const { w, bait } = setup(RADAR - 1);
  const s = pointSpots(w, ...bait);
  assert.equal(s.front.cell, null);
  assert.deepEqual(s.back, { cell: null, exits: [] });
  assert.ok(s.front.exits.length >= 1);
  const dist = bfs(w, bait);
  const ds = s.front.exits.map(k => dist.get(k));
  assert.deepEqual(ds, [...ds].sort((a, b) => a - b));
  assert.equal(new Set(s.front.exits).size, s.front.exits.length);
  assert.ok(!s.front.exits.includes(key(...bait)));
  const plan = assignPincer(w, s, [0, 1, 2, 3], -1);
  assert.equal(plan.length, 4);
  assert.ok(plan.every(p => p.act === "chase" || (p.act === "hold" && s.front.exits.includes(p.cell))));
  assert.equal(new Set(plan.map(p => p.ghost)).size, 4);
});

test("a foreign hero at RADAR cells springs one bait event; all living ghosts are ordered", () => {
  const { w, intr } = setup(RADAR - 1);
  w.ghosts[3].eaten = true;
  step(w);
  const [e] = ev(w);
  assert.ok(e, "no bait event");
  assert.equal(ev(w).length, 1);
  assert.equal(e.by, -1);
  assert.equal(e.hero, intr.id);
  assert.deepEqual(members(w, e.id), [0, 1, 2]);
  assert.equal(orderOf(w, 3), null);
  const acts = slots(w).filter(Boolean).map(o => o.act);
  assert.ok(acts.every(a => a === "hold" || a === "chase"));
  assert.ok(acts.includes("hold"));
  step(w);
  assert.equal(ev(w).length, 1, "a second event");
});

test("fewer ghosts than exits: the holds are on the nearest exits", () => {
  const { w, bait } = setup(RADAR - 1, { ghosts: 2 });
  const exits = pointSpots(w, ...bait).front.exits;
  step(w);
  const holds = slots(w).filter(o => o && o.act === "hold").map(o => o.cell);
  assert.equal(holds.length, Math.min(2, exits.length));
  assert.ok(holds.every(c => exits.slice(0, 2).includes(c)));
});

test("at RADAR + 1 cells: nothing", () => {
  const { w } = setup(RADAR + 1);
  step(w);
  assert.equal(ev(w).length, 0);
  assert.equal(R(w).restUntil, -1);
});

test("the owner alive at 1 cell: nothing fires", () => {
  const a = setup(RADAR + 1);                       // the intruder is out of range
  const [bx, by] = a.bait;
  const [ox, oy] = xyOf([...bfs(a.w, a.bait)].find(([k, v]) => v === 1 && reachable(a.w, ...xyOf(k)))[0]);
  a.w.setPos(a.own.id, ox, oy, wallDir(a.w, ox, oy) >= 0 ? wallDir(a.w, ox, oy) : 0);
  assert.ok(a.own.alive && a.intr.alive);
  for (let t = 0; t < 3; t++) step(a.w);
  assert.equal(ev(a.w).length, 0);
  assert.equal(R(a.w).restUntil, -1);
});

test("a live bait event goes on when a new bait is set", () => {
  const { w, bait } = setup(RADAR - 1);
  step(w);
  const id = ev(w)[0].id;
  const [x, y] = [...bfs(w, bait)].find(([k, v]) => v === 2 && reachable(w, ...xyOf(k)));
  const [nx, ny] = xyOf([...bfs(w, bait)].find(([k, v]) => v === 2 && reachable(w, ...xyOf(k)))[0]);
  w.applyCmd(w.ownerSeat, { k: "baitSet", type: "bombs", count: 1, left: null, hp: null, x: nx, y: ny });
  step(w);
  assert.deepEqual(ev(w).map(e => e.id), [id]);
});

test("hero dies: the event ends, restUntil = tick + REST, and the radar is quiet", () => {
  const { w, intr } = setup(RADAR - 1);
  step(w);
  intr.alive = false;
  const t = w.tick;
  step(w);
  assert.equal(ev(w).length, 0);
  assert.equal(R(w).restUntil, t + REST);
  assert.ok(slots(w).every(o => o === null));
  intr.alive = true;
  step(w);
  assert.equal(ev(w).length, 0, "the radar spoke during rest");
});

test("escape beyond AMBUSH_ESCAPE from all ghosts and from the bait point ends it with a rest", () => {
  const { w, intr, bait } = setup(RADAR - 1);
  step(w);
  const dg = bfs(w, ...w.ghosts.map(cellOf)), db = bfs(w, bait);
  const far = [...dg].find(([k, v]) => v > ESCAPE + 3 && db.get(k) > ESCAPE + 3
    && reachable(w, ...xyOf(k)) && wallDir(w, ...xyOf(k)) >= 0);
  w.setPos(intr.id, ...xyOf(far[0]), wallDir(w, ...xyOf(far[0])));
  const t = w.tick;
  step(w);
  assert.equal(ev(w).length, 0);
  assert.equal(R(w).restUntil, t + REST);
});

test("ghosts all farther than ESCAPE: the event stays while the hero is near the bait point", () => {
  const { w, intr, bait } = setup(RADAR - 1, { near: false });
  const dg = bfs(w, ...w.ghosts.map(cellOf));
  assert.ok(dg.get(key(...cellOf(intr))) > ESCAPE);
  step(w);
  const [e] = ev(w);
  assert.ok(e, "no bait event");
  assert.deepEqual(e.at, bait);
  assert.deepEqual(JSON.parse(w.serialize()).layers.orders.e[0].at, bait);
  for (let t = 0; t < 5; t++) step(w);
  assert.deepEqual(ev(w).map(x => x.id), [e.id], "ended early");
  assert.ok(slots(w).every(o => o !== null));
  // the point is fixed: the bait taken, the hero still near it, the event lives
  w.applyCmd(w.ownerSeat, { k: "baitClear" });
  step(w);
  assert.equal(ev(w).length, 1);
  // the hero leaves the point and every ghost: it ends with a rest
  const db = bfs(w, bait), dg2 = bfs(w, ...w.ghosts.map(cellOf));
  const far = [...db].find(([k, v]) => v > ESCAPE + 3 && dg2.get(k) > ESCAPE + 3
    && reachable(w, ...xyOf(k)) && wallDir(w, ...xyOf(k)) >= 0);
  w.setPos(intr.id, ...xyOf(far[0]), wallDir(w, ...xyOf(far[0])));
  const t = w.tick;
  step(w);
  assert.equal(ev(w).length, 0);
  assert.equal(R(w).restUntil, t + REST);
});

test("power: the bait event turns into a flee, as today", () => {
  const { w, intr } = setup(RADAR - 1);
  step(w);
  intr.pow = 5000;
  step(w);
  assert.equal(ev(w).length, 0);
  assert.equal(events(w, "flee").length, 1);
  assert.ok(slots(w).filter(Boolean).every(o => o.act === "flee"));
});

test("free and patrol ghosts get orders; the template is untouched and rules after the end", () => {
  const { w, intr } = setup(RADAR - 1);
  const [gx, gy] = cellOf(w.ghosts[1]);
  const region = [Math.max(0, gx - 2), Math.max(0, gy - 2), Math.min(w.COLS - 1, gx + 2), Math.min(w.ROWS - 1, gy + 2)];
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 1, kind: "ghost.patrol", region, onDetect: ON_DETECT_KEYS[0], range: 4 }), true);
  assert.equal(w.tpl[1].kind, "ghost.patrol");
  const tpl1 = JSON.stringify(w.tpl[1]), tpl0 = JSON.stringify(w.tpl[0]);
  step(w);
  assert.ok(orderOf(w, 0) && orderOf(w, 1));
  assert.equal(JSON.stringify(w.tpl[1]), tpl1);
  assert.equal(JSON.stringify(w.tpl[0]), tpl0);
  intr.alive = false;
  step(w);
  assert.equal(orderOf(w, 0), null);
  assert.equal(orderOf(w, 1), null);
  assert.equal(w.tpl[1].kind, "ghost.patrol");
  assert.equal(JSON.stringify(w.tpl[1]), tpl1);
  assert.equal(JSON.stringify(w.tpl[0]), tpl0);
});

test("an old ghost.ambush template still starts its own ambush", () => {
  const { w } = setup(RADAR + 1);
  const [gx, gy] = cellOf(w.ghosts[0]);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "ghost.ambush", home: [gx, gy] }), true);
  assert.equal(w.tpl[0].kind, "ghost.ambush");
  step(w);
  assert.equal(ev(w).length, 0);
});

test("a taken bait: the radar is silent", () => {
  const { w } = setup(RADAR - 1);
  w.applyCmd(w.ownerSeat, { k: "baitClear" });
  assert.equal(baitOf(w), null);
  step(w);
  assert.equal(ev(w).length, 0);
});

test("no living ghost: no event, restUntil unchanged", () => {
  const { w } = setup(RADAR - 1);
  w.ghosts.forEach(g => { g.eaten = true; });
  step(w);
  assert.equal(ev(w).length, 0);
  assert.equal(R(w).restUntil, -1);
});

test("the radar layer is serialized, restored, checked and in the wire hash", () => {
  const { w } = setup(RADAR - 1);
  assert.deepEqual(R(w), { restUntil: -1 });
  assert.deepEqual(JSON.parse(w.serialize()).layers.radar, { restUntil: -1 });
  const h0 = w.wireHash();
  R(w).restUntil = 77;
  assert.notEqual(w.wireHash(), h0);
  const snap = w.serialize();
  const w2 = setup(RADAR - 1).w;
  w2.restore(snap);
  assert.equal(R(w2).restUntil, 77);
  assert.equal(w2.wireHash(), w.wireHash());
  const broken = [d => { d.restUntil = -2; }, d => { d.restUntil = "1"; },
                  d => { d.restUntil = 1.5; }, d => { d.extra = 1; }, d => { delete d.restUntil; }];
  for (const bad of broken){
    const d = JSON.parse(snap);
    bad(d.layers.radar);
    const w3 = setup(RADAR - 1).w, before = w3.serialize();
    assert.throws(() => w3.restore(JSON.stringify(d)), /radar/, bad.toString());
    assert.equal(w3.serialize(), before);
  }
});

test("a dead end is no exit: a bait next to one gets one exit, not two", () => {
  const { w } = setup(RADAR - 1);
  const open = (x, y) => DIRS.filter(([dx, dy]) => w.cell(x + dx, y + dy));
  let found = null;
  for (let y = 0; y < w.ROWS && !found; y++)
    for (let x = 0; x < w.COLS && !found; x++){
      if (!reachable(w, x, y) || open(x, y).length !== 1) continue;
      const [dx, dy] = open(x, y)[0], nx = x + dx, ny = y + dy;
      if (open(nx, ny).length === 2) found = { dead: key(x, y), at: [nx, ny] };
    }
  assert.ok(found, "no dead end with a corridor neighbour");
  const ex = pointSpots(w, ...found.at).front.exits;
  assert.equal(ex.length, 1);
  assert.ok(!ex.includes(found.dead));
});

test("a running flee: the radar stays silent and the flee orders stay", () => {
  const { w, own, intr } = setup(RADAR - 1);
  own.pow = 50000;
  const fe = newEvent(w, { kind: "flee", by: -1, hero: own.id });
  w.ghosts.forEach((g, i) => give(w, i, { ev: fe, act: "flee", cell: null, hero: own.id }));
  step(w);
  assert.equal(ev(w).length, 0);
  assert.equal(events(w, "flee").length, 1);
  assert.ok(slots(w).every(o => o && o.act === "flee"));
  assert.equal(R(w).restUntil, -1);
  assert.ok(intr.alive);
});

test("a hero on power does not spring the radar", () => {
  const { w, intr } = setup(RADAR - 1);
  intr.pow = 50000;
  step(w);
  assert.equal(ev(w).length, 0);
  assert.equal(R(w).restUntil, -1);
});
