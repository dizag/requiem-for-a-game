// ghost-ambush.test.mjs — ambush-pincer Task 4: the new AMBUSH (template kind
// "ghost.ambush", plugin src/plugins/ghost-ambush). The owner gives a ghost
// {k:"tpl", ghost, kind:"ghost.ambush", home:[x,y]}; the ghost is visible,
// roams within GHOST_ROAM of its home, and when an intruder comes within
// AMBUSH_RANGE it commands every living (non-eaten) ghost of the owner,
// however far (follow-up 3: no join radius), into a pincer (an "ambush" event in ghost-orders); a powered
// intruder makes them flee instead (a "flee" event). The event ends when the
// intruder escapes (farther than AMBUSH_ESCAPE from every member), dies, or
// (ambush) gets powered; then the commander rests AMBUSH_REST ticks.
// Rows (state machine Task 8): the layers ambushEvent, ambushTrigger, pincer
// and ghostTemplate in src/plugins/ghost-ambush/tables.json.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("weave"); // size matters: the 50x70 map
const { loadPlugins } = await import("../src/core/plugins.js");
const { buildView } = await import("../src/core/view.js");
const { DEFAULTS } = await import("../src/config/numbers.js");
const { events, members, orderOf } = await import("../src/plugins/ghost-orders/index.js");
const { pincerSpots, assignPincer } = await import("../src/plugins/ghost-ambush/pincer.js");

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => x * 1000 + y;
const xyOf = k => [(k / 1000) | 0, k % 1000];
const cellOf = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const keyOf = m => key(...cellOf(m));
const reachable = (w, x, y) => w.cell(x, y) && w.reach.has(y * w.COLS + x);
const wallDir = (w, x, y) => DIRS.findIndex(([dx, dy]) => !w.cell(x + dx, y + dy));
const { AMBUSH_RANGE: RANGE, AMBUSH_ESCAPE: ESCAPE,
        AMBUSH_REST: REST, GHOST_ROAM: ROAM } = DEFAULTS;
// setup's default placement: farther than FAR + 8 steps from the intruder
// (the old join radius 12, kept so the worlds are the same as before)
const FAR = 12;

function ownedWorld(seed, numbers, ghosts = 4, plugins){
  const w = Core.createWorld({ seed, mode: "conquest", owned: true, nHeroes: 2, ghosts, numbers,
                               plugins });
  assert.equal(w.mode, "owned");
  return w;
}

// test-local BFS over open cells from one or more cells; Map key -> steps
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
const stepsOf = (dist, k) => dist.get(k) ?? 1e9;

// hero i takes a random open non-reverse exit (own LCG, never w.rnd)
function driver(seed){
  let s = seed >>> 0;
  const lcg = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0);
  return (w, i) => {
    const h = w.heroes[i];
    if (!h.alive) return;
    const [x, y] = cellOf(h);
    const ex = [];
    for (let d = 0; d < 4; d++) if (w.cell(x + DIRS[d][0], y + DIRS[d][1])) ex.push(d);
    const nb = ex.filter(d => d !== (h.h + 2) % 4);
    const c = nb.length ? nb : ex;
    if (c.length) w.setWant(i, c[lcg() % c.length]);
  };
}

const AMBUSH = loadPlugins(Core.STD_PLUGINS).templates.find(t => t.kind === "ghost.ambush");
const PLUGIN = Core.STD_PLUGINS.find(p => p.id === "ghost-ambush");

function rejects(w, c, why){
  const before = w.serialize(), h0 = w.tickHash();
  assert.equal(w.applyCmd(w.ownerSeat, c), false, JSON.stringify(c));
  assert.equal(AMBUSH.check(w, c), why, JSON.stringify(c));
  assert.equal(w.serialize(), before, "a rejected command changed the world");
  assert.equal(w.tickHash(), h0);
}

// a reachable cell at BFS distance `d` (Map) passing ok, facing a wall
function cellAt(w, dist, d, ok = () => true){
  for (const [k, v] of dist){
    if (v !== d) continue;
    const [x, y] = xyOf(k);
    if (reachable(w, x, y) && wallDir(w, x, y) >= 0 && ok(k)) return k;
  }
  return null;
}

// owned, 2 heroes, `ghosts` ghosts: ghost 0 at a reachable cell (its home),
// the intruder parked (facing a wall, no input) at BFS distance exactly `d`
// from it, the owner far away (the driver moves it: ghosts freeze when no
// hero moves), every energizer gone. place[i] = the BFS distance from the
// intruder for ghost i >= 1 (default: farther than FAR + 8, apart).
function setup(d, { numbers, ghosts = 4, place = [], seed0 = 1 } = {}){
  for (let seed = seed0; seed < 200; seed++){
    const w = ownedWorld(seed, numbers, ghosts);
    const intr = w.heroes.find(h => h.id !== w.ownerSeat);
    const own = w.heroes.find(h => h.id === w.ownerSeat);
    // maps are data: every seed starts the ghosts on the same map cells, so
    // the seed picks ghost 0's home among the cells 40+ steps from the owner
    // (the generated mazes varied the start cell by seed instead)
    const homes = [...bfs(w, cellOf(own))].filter(([k, v]) => v >= 40 && reachable(w, ...xyOf(k)));
    if (homes.length === 0) continue;
    const [gx, gy] = xyOf(homes[seed % homes.length][0]);
    const dg = bfs(w, [gx, gy]);
    const spot = cellAt(w, dg, d);
    if (spot === null) continue;
    const di = bfs(w, xyOf(spot));
    const used = [key(gx, gy)];               // the ghosts' cells: 2+ steps apart
    const apart = k => k !== spot && used.every(u => stepsOf(bfs(w, xyOf(u)), k) >= 2);
    const cells = [];
    for (let i = 1; i < w.ghosts.length; i++){
      const want = place[i];
      let k = null;
      if (want !== undefined) k = cellAt(w, di, want, apart);
      else for (const [c, v] of di){
        if (v > FAR + 8 && v < FAR + 30 && reachable(w, ...xyOf(c)) && apart(c)){ k = c; break; }
      }
      if (k === null) break;
      used.push(k); cells.push(k);
    }
    if (cells.length !== w.ghosts.length - 1) continue;
    w.energ.clear();
    const [sx, sy] = xyOf(spot);
    w.setPos(intr.id, sx, sy, wallDir(w, sx, sy));
    w.ghostSet(0, gx, gy, w.ghosts[0].h, 0);
    cells.forEach((k, j) => w.ghostSet(j + 1, ...xyOf(k), w.ghosts[j + 1].h, 0));
    const cmd = { k: "tpl", ghost: 0, kind: "ghost.ambush", home: [gx, gy] };
    return { w, intr, own, seed, home: [gx, gy], spot, cmd, opts: { numbers, ghosts } };
  }
  throw new Error("no setup found for d = " + d);
}

// one tick, the owner driven
function step(w, drive){ drive(w, w.ownerSeat); w.stepTick(); assert.equal(w.loopErr, ""); }

// re-park the intruder when a ghost is within 3 steps of it (so nothing
// catches it): the first cell, in BFS order from it, with every non-eaten
// ghost >= 4 steps away and `ok(cell)`; energizers cleared every tick.
function keepAlive(w, intr, ok = () => true){
  w.energ.clear();
  const live = w.ghosts.filter(g => !g.eaten).map(cellOf);
  const dg = bfs(w, ...live);
  if (stepsOf(dg, keyOf(intr)) >= 4 && ok(keyOf(intr))) return;
  for (const [k] of bfs(w, cellOf(intr))){
    const [x, y] = xyOf(k);
    if (stepsOf(dg, k) >= 4 && reachable(w, x, y) && wallDir(w, x, y) >= 0 && ok(k)){
      w.setPos(intr.id, x, y, wallDir(w, x, y));
      return;
    }
  }
  throw new Error("nowhere to park the intruder");
}
// ok: some live member of event ev within `far` steps of the cell
const nearMembers = (w, ev, far) => k => {
  const ms = members(w, ev).filter(i => !w.ghosts[i].eaten).map(i => cellOf(w.ghosts[i]));
  return ms.length > 0 && stepsOf(bfs(w, ...ms), k) <= far;
};

// the slots the trigger must give, from the same inputs, before the tick
function expectedPincer(w, intr, commander){
  const joiners = [...new Set([commander, ...w.ghosts.flatMap((g, i) => g.eaten ? [] : [i])])]
    .sort((a, b) => a - b);
  return assignPincer(w, pincerSpots(w, intr), joiners, commander);
}
const slots = w => w.ghosts.map((g, i) => orderOf(w, i));
const live = (w, kind) => events(w, kind).map(e => e.id);

// a started ambush: setup(RANGE) with ghosts 1, 2 near, ghost 3 far
function ambushOn(extra = {}){
  const s = setup(RANGE, { place: [, 6, 9], ...extra });
  const { w, cmd, intr } = s;
  assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
  const want = expectedPincer(w, intr, 0);
  const t0 = w.tick;
  const drive = driver(4242);
  step(w, drive);
  const [e] = events(w, "ambush");
  assert.ok(e, "no ambush event");
  return { ...s, drive, want, t0, ev: e.id, e };
}

// ambush-pincer Task 2: ghost-orders sits between ghost-hunt and ghost-ambush
test("ghost-ambush is in STD_PLUGINS right after ghost-orders (after ghost-hunt)", () => {
  const ids = Core.STD_PLUGINS.map(p => p.id);
  assert.equal(ids.indexOf("ghost-ambush"), ids.indexOf("ghost-orders") + 1);
  assert.equal(ids.indexOf("ghost-orders"), ids.indexOf("ghost-hunt") + 1);
  assert.ok(AMBUSH, "template ghost.ambush");
  assert.equal(AMBUSH.gTpl({ kind: "ghost.ambush" }), "ambush");
  // state machine Task 9: no hooks; the per-tick work is the timers row
  // world.tick under the state ambushClock (owned)
  assert.deepEqual(Object.keys(PLUGIN.hooks).sort(), []);
  assert.deepEqual(PLUGIN.tables.timers, { ambushClock: { world: { tick: [["ambushTick"]] } } });
  // state machine Task 8: the home answer is a ghostTemplate row, not a hook
  assert.deepEqual(Object.keys(PLUGIN.tables.ghostTemplate).sort(), ["homeEdge", "homeFar"]);
});

test("the numbers: RANGE 3, ESCAPE 12, REST 200; the stalker's and JOIN are gone", () => {
  assert.deepEqual([RANGE, ESCAPE, REST], [3, 12, 200]);
  for (const k of ["AMBUSH_SENSE", "AMBUSH_CREEP", "AMBUSH_WAKE_TICKS", "AMBUSH_JOIN"])
    assert.equal(k in DEFAULTS, false, k);
});

test("the ambush command stores {kind, home, restUntil:-1}, no w.rnd() draw", () => {
  const { w, cmd, home } = setup(RANGE + 10);
  const rn0 = JSON.parse(w.serialize()).rn;
  assert.equal(w.applyCmd(w.ownerSeat, { ...cmd, range: 9 }), true);
  assert.equal(JSON.parse(w.serialize()).rn, rn0);
  assert.deepEqual(w.tpl[0], { kind: "ghost.ambush", home, restUntil: -1 });
  cmd.home[0] = -5;                                  // the entry holds a copy
  assert.equal(w.tpl[0].home[0], home[0]);
});

test("bad home: refused, the world unchanged", () => {
  const w = ownedWorld(5);
  const base = { k: "tpl", ghost: 0, kind: "ghost.ambush" };
  let wall = null, unreach = null;
  for (let y = 0; y < w.ROWS && !(wall && unreach); y++)
    for (let x = 0; x < w.COLS; x++){
      if (!wall && !w.cell(x, y)) wall = [x, y];
      if (!unreach && w.cell(x, y) && !w.reach.has(y * w.COLS + x)) unreach = [x, y];
    }
  for (const home of [undefined, null, 5, [1], [1, 2, 3], [1.5, 2], ["1", 2],
                      [-1, 1], [1, -1], [w.COLS, 1], [1, w.ROWS], wall])
    rejects(w, { ...base, home }, "bad home");
  if (unreach) rejects(w, { ...base, home: unreach }, "bad home");
  // not the owner: the tpl command's own check
  const before = w.serialize();
  assert.equal(w.applyCmd(w.heroes.find(h => h.id !== w.ownerSeat).id,
                          { ...base, home: cellOf(w.ghosts[0]) }), false);
  assert.equal(w.serialize(), before);
});

test("a snapshot with a bad restUntil is refused", () => {
  const { w: src, cmd, home, opts, seed } = setup(RANGE + 10);
  assert.equal(src.applyCmd(src.ownerSeat, cmd), true);
  assert.equal(AMBUSH.valid(src, { kind: "ghost.ambush", home, restUntil: -1 }), null);
  assert.equal(AMBUSH.valid(src, { kind: "ghost.ambush", home, restUntil: 500 }), null);
  assert.equal(AMBUSH.valid(src, { kind: "ghost.ambus", home, restUntil: -1 }), "bad kind");
  assert.equal(AMBUSH.valid(src, { kind: "ghost.ambush", home: [-1, 0], restUntil: -1 }), "bad home");
  for (const r of [-2, 1.5, "3", null, undefined])
    assert.equal(AMBUSH.valid(src, { kind: "ghost.ambush", home, restUntil: r }), "bad restUntil");
  for (const bad of [e => { e.restUntil = -2; }, e => { delete e.restUntil; },
                     e => { e.home = [0.5, 1]; }]){
    const d = JSON.parse(src.serialize());
    bad(d.layers.ownership.tpl[0]);
    const w = ownedWorld(seed, opts.numbers, opts.ghosts);
    const before = w.serialize();
    assert.throws(() => w.restore(JSON.stringify(d)));
    assert.equal(w.serialize(), before);
  }
});

test("roams around home; an intruder at RANGE+1 sets nothing off", () => {
  // no intruder near: 200 ticks of roaming close to home
  const { w, cmd, home } = setup(40);
  assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
  const drive = driver(4242);
  const g = w.ghosts[0];
  let changes = 0, last = keyOf(g);
  for (let t = 0; t < 200; t++){
    step(w, drive);
    if (keyOf(g) !== last){ changes++; last = keyOf(g); }
    assert.ok(stepsOf(bfs(w, home), keyOf(g)) <= ROAM + 1, "tick " + t + ": too far from home");
    assert.deepEqual(live(w, "ambush"), []);
  }
  assert.ok(changes >= 10, "only " + changes + " cell changes");
  // away from home (no order): the answer is the home cell
  const far = cellAt(w, bfs(w, home), ROAM + 3);
  w.ghostSet(0, ...xyOf(far), g.h, 0);
  assert.equal(w.machine.value("ghostTemplate", "ghost", "target", w, g), key(...home));

  // the intruder at RANGE + 1 from the ghost at home: no event, no order
  const b = setup(RANGE + 1);
  assert.equal(b.w.applyCmd(b.w.ownerSeat, b.cmd), true);
  step(b.w, driver(1));
  assert.deepEqual(live(b.w, "ambush"), []);
  assert.deepEqual(live(b.w, "flee"), []);
  assert.deepEqual(slots(b.w), b.w.ghosts.map(() => null));
});

test("never hidden", () => {
  const { w, intr, drive } = ambushOn();
  let on = 0;
  for (let t = 0; t < 300 && (live(w, "ambush").length || t < 5); t++){
    for (const seat of [intr.id, w.ownerSeat]){
      const v = buildView(w, seat).ghosts[0];
      assert.deepEqual(v.see, { maze: true, minimap: true }, "tick " + t);
    }
    if (live(w, "ambush").length) on++;
    step(w, drive);
  }
  assert.ok(on >= 1);
});

test("intruder at RANGE: an ambush event; nearest joiner holds FRONT, next holds BACK, commander chases", () => {
  const { w, intr, want, e, ev, t0 } = ambushOn();
  assert.deepEqual(e, { id: ev, kind: "ambush", by: 0, hero: intr.id, t0 });
  // the plan's shape: commander chases; the nearest two (ghosts 1, 2) hold
  // front then back; ghost 3, far away, joins too (follow-up 3)
  assert.deepEqual(want[0], { ghost: 0, act: "chase", cell: null });
  assert.equal(want[1].act, "hold");
  assert.equal(want[2].act, "hold");
  assert.deepEqual(want.slice(1, 3).map(r => r.ghost).sort(), [1, 2]);
  assert.deepEqual(want.map(r => r.ghost).sort(), [0, 1, 2, 3]);
  for (const r of want)
    assert.deepEqual(orderOf(w, r.ghost), { ev, act: r.act, cell: r.cell, hero: intr.id },
                     "ghost " + r.ghost);
  assert.notEqual(orderOf(w, 3), null, "ghost 3, far away, joins too");
  assert.deepEqual(members(w, ev), [0, 1, 2, 3]);
  assert.equal(w.tpl[0].restUntil, -1, "no rest while it runs");
});

test("orders win over the members' own templates", () => {
  // ghost 1 (the only joiner) is a GUARD; it holds FRONT, so it walks there
  const s = setup(RANGE, { place: [, 7], ghosts: 3 });
  const { w, cmd, intr } = s;
  const [x1, y1] = cellOf(w.ghosts[1]);
  const region = [Math.max(0, x1 - 2), Math.max(0, y1 - 2),
                  Math.min(w.COLS - 1, x1 + 2), Math.min(w.ROWS - 1, y1 + 2)];
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 1, kind: "ghost.patrol", region,
                                         onDetect: "passive", range: 8 }), true);
  assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
  const want = expectedPincer(w, intr, 0);
  const drive = driver(77);
  step(w, drive);
  const [e] = events(w, "ambush");
  assert.ok(e);
  const o = orderOf(w, 1);
  assert.equal(o.act, "hold");
  assert.equal(o.cell, want.find(r => r.ghost === 1).cell);
  let at = -1;
  for (let t = 0; t < 4000; t++){
    keepAlive(w, intr, nearMembers(w, e.id, ESCAPE - 3));
    step(w, drive);
    assert.deepEqual(orderOf(w, 1), o, "tick " + t + ": the order went");
    assert.equal(w.tpl[1].kind, "ghost.patrol");
    if (stepsOf(bfs(w, xyOf(o.cell)), keyOf(w.ghosts[1])) <= ROAM){ at = t; break; }
  }
  assert.ok(at >= 0, "ghost 1 never reached its hold cell");
  console.log("# GUARD member reached its hold cell after " + at + " ticks");
});

test("escape ends it; the members go back to their own logic; the commander rests", () => {
  const { w, intr, ev, drive } = ambushOn();
  // teleport the intruder farther than ESCAPE from every ghost
  const dg = bfs(w, ...w.ghosts.map(cellOf));
  const far = cellAt(w, dg, ESCAPE + 3, k => reachable(w, ...xyOf(k)));
  w.setPos(intr.id, ...xyOf(far), wallDir(w, ...xyOf(far)));
  const T = w.tick;
  step(w, drive);
  assert.deepEqual(members(w, ev), []);
  assert.deepEqual(live(w, "ambush"), []);
  assert.deepEqual(slots(w), w.ghosts.map(() => null));
  assert.equal(w.tpl[0].restUntil, T + REST);
  // back within RANGE of the commander while it rests: nothing
  const near = k => {
    const d0 = stepsOf(bfs(w, cellOf(w.ghosts[0])), k);
    return d0 >= 2 && d0 <= RANGE;
  };
  const park = () => {
    w.energ.clear();
    const others = w.ghosts.filter((g, i) => i > 0 && !g.eaten).map(cellOf);
    const dothers = others.length ? bfs(w, ...others) : new Map();
    if (near(keyOf(intr)) && stepsOf(dothers, keyOf(intr)) >= 3) return;
    const k = cellAt(w, bfs(w, cellOf(w.ghosts[0])), RANGE, c => stepsOf(dothers, c) >= 3)
           ?? cellAt(w, bfs(w, cellOf(w.ghosts[0])), 2, c => stepsOf(dothers, c) >= 3);
    assert.ok(k !== null, "no cell near the commander");
    w.setPos(intr.id, ...xyOf(k), wallDir(w, ...xyOf(k)));
  };
  while (w.tick < T + REST){
    park();
    step(w, drive);
    assert.deepEqual(live(w, "ambush"), [], "tick " + w.tick);
    assert.deepEqual(live(w, "flee"), []);
  }
  // the rest is over: it sets off again
  park();
  step(w, drive);
  assert.equal(live(w, "ambush").length, 1, "no new ambush after the rest");
});

test("no time limit", () => {
  const { w, intr, ev, drive } = ambushOn();
  for (let t = 0; t < 2000; t++){
    keepAlive(w, intr, nearMembers(w, ev, ESCAPE - 3));
    intr.pow = 0;                 // a tower energizer (not in w.energ) is not this test's case
    step(w, drive);
    assert.deepEqual(live(w, "ambush"), [ev], "tick " + t);
  }
  assert.equal(intr.alive, true);
  assert.ok(members(w, ev).length > 0);
});

test("the commander eaten: the others keep their orders", () => {
  const { w, ev, drive } = ambushOn();
  const before = slots(w);
  w.ghosts[0].eaten = true;
  step(w, drive);
  assert.equal(orderOf(w, 0), null);
  assert.deepEqual(slots(w).slice(1), before.slice(1));
  assert.deepEqual(live(w, "ambush"), [ev]);
});

test("the commander eaten and back: it starts no second ambush while its event runs", () => {
  const { w, intr, ev, drive } = ambushOn();
  w.ghosts[0].eaten = true;
  step(w, drive);
  assert.equal(orderOf(w, 0), null);
  assert.deepEqual(live(w, "ambush"), [ev]);
  // back (no order, never rested) within RANGE of the intruder
  w.ghosts[0].eaten = false;
  const k = cellAt(w, bfs(w, cellOf(intr)), RANGE);
  assert.ok(k !== null);
  w.ghostSet(0, ...xyOf(k), w.ghosts[0].h, 0);
  assert.equal(w.tpl[0].restUntil, -1);
  const before = slots(w);
  step(w, drive);
  assert.deepEqual(live(w, "ambush"), [ev], "a second ambush");
  assert.deepEqual(live(w, "flee"), []);
  assert.equal(orderOf(w, 0), null);
  assert.deepEqual(slots(w).slice(1), before.slice(1));
});

test("all members eaten: the event ends that tick and the commander rests", () => {
  const s = setup(RANGE, { place: [, 6, 9] });
  const { w, cmd, intr } = s;
  assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
  intr.pow = 5000;
  const drive = driver(4242);
  step(w, drive);
  const [f] = events(w, "flee");
  assert.ok(f, "no flee event");
  const ms = members(w, f.id);
  assert.ok(ms.length >= 2);
  for (const i of ms) w.ghosts[i].eaten = true;
  const T = w.tick;
  step(w, drive);
  assert.deepEqual(live(w, "flee"), [], "the memberless flee event lives on");
  assert.deepEqual(live(w, "ambush"), []);
  assert.equal(w.tpl[0].restUntil, T + REST);
});

test("a new owner command to the commander: only the commander leaves", () => {
  const { w, ev, drive } = ambushOn();
  const before = slots(w);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "ghost.hunt" }), true);
  assert.equal(orderOf(w, 0), null);
  assert.deepEqual(slots(w).slice(1), before.slice(1));
  step(w, drive);
  assert.deepEqual(live(w, "ambush"), [ev]);
  assert.deepEqual(members(w, ev), [1, 2, 3]);
});

test("a new owner command to a member: only that member leaves", () => {
  const { w, ev, drive } = ambushOn();
  const before = slots(w);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tplClear", ghost: 2 }), true);
  assert.equal(orderOf(w, 2), null);
  assert.deepEqual([0, 1, 3].map(i => orderOf(w, i)), [0, 1, 3].map(i => before[i]));
  step(w, drive);
  assert.deepEqual(live(w, "ambush"), [ev]);
  assert.deepEqual(members(w, ev), [0, 1, 3]);
});

// steps with the intruder kept alive until fleeing ends; returns that tick
function untilFleeEnds(w, intr, drive, fev){
  for (let t = 0; t < 400; t++){
    if (!live(w, "flee").includes(fev)) return w.tick;
    keepAlive(w, intr);
    const T = w.tick;
    step(w, drive);
    assert.deepEqual(live(w, "ambush"), [], "an ambush while fleeing");
    if (!live(w, "flee").includes(fev)) return T;
  }
  throw new Error("the flee never ended");
}
// rest: no ambush while the commander rests (intruder kept near it)
function noAmbushWhileResting(w, intr, drive){
  assert.ok(w.tpl[0].restUntil > w.tick);
  while (w.tick < w.tpl[0].restUntil){
    keepAlive(w, intr);
    step(w, drive);
    assert.deepEqual(live(w, "ambush"), [], "tick " + w.tick);
  }
}

test("powered intruder: no ambush, every living ghost flees, the far one too", () => {
  const s = setup(RANGE, { place: [, 6, 9] });
  const { w, cmd, intr } = s;
  assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
  intr.pow = 500;                                     // 10 ticks of power
  const T = w.tick, drive = driver(4242);
  step(w, drive);
  assert.deepEqual(live(w, "ambush"), []);
  const [f] = events(w, "flee");
  assert.ok(f, "no flee event");
  assert.deepEqual(f, { id: f.id, kind: "flee", by: 0, hero: intr.id, t0: T });
  for (const i of [0, 1, 2, 3])
    assert.deepEqual(orderOf(w, i), { ev: f.id, act: "flee", cell: null, hero: intr.id }, "ghost " + i);
  assert.deepEqual(members(w, f.id), [0, 1, 2, 3], "ghost 3, far away, flees too");
  assert.equal(w.tpl[0].restUntil, T + REST);
  const end = untilFleeEnds(w, intr, drive, f.id);
  assert.ok(!(intr.pow > 0), "the flee ended while powered");
  assert.equal(w.tpl[0].restUntil, end + REST);
  assert.deepEqual(slots(w), w.ghosts.map(() => null));
  noAmbushWhileResting(w, intr, drive);
});

test("powered mid-ambush: the ambush stops, its members flee, no resume", () => {
  const { w, intr, ev, drive } = ambushOn();
  const ms = members(w, ev);
  intr.pow = 500;
  const T = w.tick;
  step(w, drive);
  assert.deepEqual(live(w, "ambush"), []);
  const [f] = events(w, "flee");
  assert.ok(f, "no flee event");
  assert.deepEqual(f, { id: f.id, kind: "flee", by: 0, hero: intr.id, t0: T });
  assert.deepEqual(members(w, f.id), ms);
  for (const i of ms)
    assert.deepEqual(orderOf(w, i), { ev: f.id, act: "flee", cell: null, hero: intr.id });
  assert.equal(w.tpl[0].restUntil, T + REST);
  const end = untilFleeEnds(w, intr, drive, f.id);
  assert.equal(w.tpl[0].restUntil, end + REST);
  noAmbushWhileResting(w, intr, drive);
});

test("intruder dies mid-ambush: ends at once", () => {
  // set directly
  {
    const { w, intr, drive } = ambushOn();
    intr.alive = false;
    const T = w.tick;
    step(w, drive);
    assert.deepEqual(live(w, "ambush"), []);
    assert.deepEqual(slots(w), w.ghosts.map(() => null));
    assert.equal(w.tpl[0].restUntil, T + REST);
  }
  // caught by the chasing commander: the next tick has no event
  {
    const { w, intr, drive } = ambushOn();
    let t = 0;
    for (; t < 600 && intr.alive; t++) step(w, drive);
    assert.equal(intr.alive, false, "never caught");
    const T = w.tick;
    step(w, drive);
    assert.deepEqual(live(w, "ambush"), []);
    assert.deepEqual(live(w, "flee"), []);
    assert.equal(w.tpl[0].restUntil, T + REST);
  }
});

// follow-up 3: every living ghost joins, so the first commander of the
// walk (ascending index) orders the other AMBUSH ghost too; that one then
// has an order (trigOrdered) and starts nothing — today's dedupe, no new rule
test("two commanders, same tick: one ambush, every ghost in it", () => {
  const s = setup(RANGE, { ghosts: 3, place: [, RANGE, 1] });
  const { w, cmd, intr } = s;
  assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 1, kind: "ghost.ambush",
                                         home: cellOf(w.ghosts[1]) }), true);
  const want = expectedPincer(w, intr, 0);
  step(w, driver(5));
  const evs = events(w, "ambush");
  assert.deepEqual(evs.map(e => e.by), [0]);
  assert.deepEqual(members(w, evs[0].id), [0, 1, 2]);
  for (const r of want)
    assert.deepEqual(orderOf(w, r.ghost), { ev: evs[0].id, act: r.act, cell: r.cell, hero: intr.id });
  assert.deepEqual(live(w, "flee"), []);
});

test("two commanders spot a powered intruder the same tick: one flee event, every ghost in it", () => {
  const s = setup(RANGE, { ghosts: 3, place: [, RANGE, 1] });
  const { w, cmd, intr } = s;
  assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 1, kind: "ghost.ambush",
                                         home: cellOf(w.ghosts[1]) }), true);
  intr.pow = 500;
  step(w, driver(5));
  const fs = events(w, "flee");
  assert.equal(fs.length, 1, "one flee per powered hero");
  assert.equal(fs[0].by, 0);
  assert.deepEqual(members(w, fs[0].id), [0, 1, 2]);
  assert.deepEqual(live(w, "ambush"), []);
});

test("an eaten ghost joins neither the ambush nor the flee", () => {
  // ambush: ghost 3 (far) eaten before the trigger
  {
    const s = setup(RANGE, { place: [, 6, 9] });
    const { w, cmd, intr } = s;
    assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
    w.ghosts[3].eaten = true;
    step(w, driver(4242));
    const [e] = events(w, "ambush");
    assert.ok(e, "no ambush event");
    assert.deepEqual(members(w, e.id), [0, 1, 2]);
    assert.equal(orderOf(w, 3), null, "the eaten ghost has no order");
    assert.equal(e.hero, intr.id);
  }
  // flee: ghost 2 (near) eaten, ghost 3 (far) living
  {
    const s = setup(RANGE, { place: [, 6, 9] });
    const { w, cmd, intr } = s;
    assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
    w.ghosts[2].eaten = true;
    intr.pow = 500;
    step(w, driver(4242));
    const [f] = events(w, "flee");
    assert.ok(f, "no flee event");
    assert.deepEqual(members(w, f.id), [0, 1, 3]);
    assert.equal(orderOf(w, 2), null, "the eaten ghost does not flee");
  }
});

test("hot-join mid-ambush", () => {
  const { w: a, ev, seed, opts } = ambushOn();
  assert.deepEqual(live(a, "ambush"), [ev]);
  const b = ownedWorld(seed, opts.numbers, opts.ghosts);
  b.restore(a.serialize());
  assert.equal(b.serialize(), a.serialize());
  assert.deepEqual(live(b, "ambush"), [ev]);
  const da = driver(9), db = driver(9);
  for (let t = 0; t < 300; t++){
    for (let i = 0; i < 2; i++){ da(a, i); db(b, i); }
    a.stepTick(); b.stepTick();
    assert.equal(b.tickHash(), a.tickHash(), "tick " + t);
  }
  assert.equal(b.serialize(), a.serialize());
  assert.equal(a.loopErr, "");
});

test("a world with no AMBUSH ghost hashes as before", () => {
  const bare = Core.STD_PLUGINS.filter(p => p.id !== "ghost-orders" && p.id !== "ghost-ambush");
  const a = ownedWorld(7, undefined, 4);
  const b = ownedWorld(7, undefined, 4, bare);
  const da = driver(4242), db = driver(4242);
  for (let t = 0; t < 600; t++){
    da(a, 0); da(a, 1); db(b, 0); db(b, 1);
    a.stepTick(); b.stepTick();
    assert.equal(b.tickHash(), a.tickHash(), "tick " + t);
  }
  assert.equal(JSON.parse(b.serialize()).rn, JSON.parse(a.serialize()).rn);
});
