// ghost-route.test.mjs — ghost types Task 2: PATROL (template kind
// "ghost.route", plugin src/plugins/ghost-route). The owner gives a ghost a
// route of 2..6 cells: {k:"tpl", ghost, kind:"ghost.route", route:[[x,y],...],
// onDetect, range}; the ghost walks route[0], route[1], ... and back to
// route[0], and a foreign hero within `range` BFS steps is chased
// (aggressive) or fled (passive), as GUARD (ghost.patrol) does.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("weave"); // size matters: the 50x70 map
const { loadPlugins } = await import("../src/core/plugins.js");

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => x * 1000 + y;
const cellOf = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const reachable = (w, x, y) => w.cell(x, y) && w.reach.has(y * w.COLS + x);

function ownedWorld(nHeroes, seed){
  const w = Core.createWorld({ seed: seed === undefined ? 5 : seed, mode: "conquest",
                               owned: true, nHeroes });
  assert.equal(w.mode, "owned");
  return w;
}

// test-local BFS over open cells; Map key -> steps
function bfs(w, sx, sy){
  const d = new Map([[key(sx, sy), 0]]);
  let fr = [[sx, sy]];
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

// reachable cells at BFS distances `ds` from the ghost's cell, as [x, y]
function pointsAt(w, gx, gy, ds){
  const dist = bfs(w, gx, gy);
  return ds.map(want => {
    for (const [k, v] of dist){
      const x = (k / 1000) | 0, y = k % 1000;
      if (v === want && reachable(w, x, y)) return [x, y];
    }
    return null;
  });
}

const ROUTE = loadPlugins(Core.STD_PLUGINS).templates.find(t => t.kind === "ghost.route");

function rejects(w, c, why){
  const before = w.serialize(), h0 = w.tickHash();
  assert.equal(w.applyCmd(0, c), false, JSON.stringify(c));
  assert.equal(ROUTE.check(w, c), why, JSON.stringify(c));
  assert.equal(w.serialize(), before, "a rejected command changed the world");
  assert.equal(w.tickHash(), h0);
}

test("ghost-route is in STD_PLUGINS right after ghost-patrol", () => {
  const ids = Core.STD_PLUGINS.map(p => p.id);
  assert.equal(ids.indexOf("ghost-route"), ids.indexOf("ghost-patrol") + 1);
  assert.ok(ROUTE, "template ghost.route");
  assert.equal(ROUTE.gTpl({ onDetect: "passive" }), "route-passive");
});

test("route rejects bad params, in order", () => {
  const w = ownedWorld(2);
  const [gx, gy] = cellOf(w.ghosts[0]);
  const [a, b, c] = pointsAt(w, gx, gy, [2, 5, 8]);
  const ok = { k: "tpl", ghost: 0, kind: "ghost.route", route: [a, b, c],
               onDetect: "aggressive", range: 4 };
  assert.equal(ROUTE.check(w, ok), null);
  const C = w.COLS, R = w.ROWS;
  // bad route: not an array of 2..6 integer [x,y] pairs inside the maze
  for (const route of [undefined, "a", [], [a], [a, b, c, a, b, c, a], [a, [1]], [a, [1, 2, 3]],
                       [a, "12"], [a, [0.5, 1]], [a, ["1", 1]], [a, [-1, 1]], [a, [1, -1]],
                       [a, [C, 1]], [a, [1, R]], [a, null]])
    rejects(w, { ...ok, route }, "bad route");
  // bad point: a wall, or an open cell outside w.reach
  let wall = null, unreach = null;
  for (let y = 0; y < R; y++)
    for (let x = 0; x < C; x++){
      if (!wall && !w.cell(x, y)) wall = [x, y];
      if (!unreach && w.cell(x, y) && !w.reach.has(y * C + x)) unreach = [x, y];
    }
  rejects(w, { ...ok, route: [a, wall] }, "bad point");
  if (unreach) rejects(w, { ...ok, route: [unreach, a] }, "bad point");
  // same point: consecutive, last -> first included
  rejects(w, { ...ok, route: [a, a, b] }, "same point");
  rejects(w, { ...ok, route: [a, b, a] }, "same point");
  rejects(w, { ...ok, route: [a, b, b] }, "same point");
  // a non-consecutive repeat is fine
  assert.equal(ROUTE.check(w, { ...ok, route: [a, b, a, c] }), null);
  for (const onDetect of ["angry", undefined, "", 1]) rejects(w, { ...ok, onDetect }, "bad onDetect");
  for (const range of [0, 9, -1, 1.5, "3", undefined]) rejects(w, { ...ok, range }, "bad range");
  // the order: the first failing field is the why
  rejects(w, { ...ok, route: [a], onDetect: "x" }, "bad route");
  rejects(w, { ...ok, route: [a, wall, wall], onDetect: "x" }, "bad point");
  rejects(w, { ...ok, route: [a, a], range: 0 }, "same point");
  rejects(w, { ...ok, onDetect: "x", range: 0 }, "bad onDetect");

  // accepted: stored, route copied, i = 0, no w.rnd() draw
  const rn0 = JSON.parse(w.serialize()).rn;
  assert.equal(w.applyCmd(0, ok), true);
  assert.equal(JSON.parse(w.serialize()).rn, rn0);
  assert.deepEqual(w.tpl[0], { kind: "ghost.route", route: [a, b, c], onDetect: "aggressive",
                               range: 4, i: 0 });
  assert.notEqual(w.tpl[0].route, ok.route);
  assert.notEqual(w.tpl[0].route[0], ok.route[0], "points are copied, not aliased");
});

test("a ghost walks its route a, b, c, a in that order", () => {
  for (let seed = 1; seed < 40; seed++){
    const w = ownedWorld(1, seed);
    const g = w.ghosts[0];
    const [gx, gy] = cellOf(g);
    if (!reachable(w, gx, gy)) continue;
    const route = pointsAt(w, gx, gy, [4, 9, 14]);
    if (route.some(p => !p)) continue;
    assert.equal(w.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.route", route,
                                 onDetect: "passive", range: 1 }), true);
    const seen = [];
    let i = w.tpl[0].i;
    const drive = driver(7);
    for (let t = 0; t < 2000 && seen.length < 4; t++){
      drive(w, 0);
      w.stepTick();
      if (w.tpl[0].i !== i){
        // i moves on only when the ghost stands on the point it headed to
        seen.push(cellOf(g));
        assert.deepEqual(cellOf(g), route[i], "left point " + i + " early at tick " + t);
        assert.equal(w.tpl[0].i, (i + 1) % route.length);
        i = w.tpl[0].i;
      }
    }
    assert.deepEqual(seen, [route[0], route[1], route[2], route[0]]);
    assert.equal(w.loopErr, "");
    return;
  }
  throw new Error("no setup found");
});

// owned, 2 heroes: ghost 0 at an open cell; hero 1 (foreign) parked at BFS
// distance `d` facing a wall; hero 0 (owner) roams
function chaseSetup(onDetect, d){
  for (let seed = 1; seed < 60; seed++){
    const w = ownedWorld(2, seed);
    const [gx, gy] = cellOf(w.ghosts[0]);
    if (!reachable(w, gx, gy)) continue;
    const dist = bfs(w, gx, gy);
    let spot = null;
    for (const [k, v] of dist){
      if (v !== d) continue;
      const x = (k / 1000) | 0, y = k % 1000;
      const h = DIRS.findIndex(([dx, dy]) => !w.cell(x + dx, y + dy));
      if (h >= 0){ spot = [x, y, h]; break; }
    }
    if (!spot) continue;
    const route = pointsAt(w, gx, gy, [2, 4]);
    if (route.some(p => !p)) continue;
    w.energ.clear();
    w.setPos(1, spot[0], spot[1], spot[2]);
    w.ghostSet(0, gx, gy, w.ghosts[0].h, 0);
    assert.equal(w.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.route", route,
                                 onDetect, range: 6 }), true);
    return { w, spot };
  }
  throw new Error("no setup found");
}
function ghostDist(w, spot){
  const [gx, gy] = cellOf(w.ghosts[0]);
  const v = bfs(w, spot[0], spot[1]).get(key(gx, gy));
  return v === undefined ? 1e9 : v;
}

test("aggressive: an intruder in range is chased and caught", () => {
  const { w, spot } = chaseSetup("aggressive", 3);
  const d0 = ghostDist(w, spot);
  const drive = driver(4242);
  let closer = false, killed = false;
  for (let t = 0; t < 40 && !killed; t++){
    drive(w, 0);
    w.stepTick();
    if (ghostDist(w, spot) < d0) closer = true;
    if (!w.heroes[1].alive) killed = true;
  }
  assert.ok(closer, "the aggressive ghost never got closer");
  assert.ok(killed, "hero 1 not caught in 40 ticks");
  assert.ok(w.heroes[0].alive, "the owner is safe");
});

test("passive: an intruder in range is fled", () => {
  const { w, spot } = chaseSetup("passive", 3);
  const d0 = ghostDist(w, spot);
  const drive = driver(4242);
  let farther = false;
  for (let t = 0; t < 40; t++){
    drive(w, 0);
    w.stepTick();
    if (ghostDist(w, spot) > d0) farther = true;
  }
  assert.ok(farther, "the passive ghost never moved away");
});

test("serialize mid-route, restore: the same hashes as the run that went on", () => {
  const mk = () => ownedWorld(2, 11);
  const a = mk();
  const [gx, gy] = cellOf(a.ghosts[0]);
  const route = pointsAt(a, gx, gy, [3, 7, 11]);
  assert.ok(route.every(Boolean));
  assert.equal(a.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.route", route,
                               onDetect: "aggressive", range: 5 }), true);
  const d0 = driver(3);
  let t = 0;
  for (; t < 400 && a.tpl[0].i === 0; t++){ d0(a, 0); d0(a, 1); a.stepTick(); }
  assert.notEqual(a.tpl[0].i, 0, "precondition: mid-route");
  const b = mk();
  b.restore(a.serialize());
  assert.equal(b.serialize(), a.serialize());
  assert.deepEqual(b.tpl[0], a.tpl[0]);
  const da = driver(9), db = driver(9);
  for (let s = 0; s < 300; s++){
    for (let i = 0; i < 2; i++){ da(a, i); db(b, i); }
    a.stepTick(); b.stepTick();
    assert.equal(b.tickHash(), a.tickHash(), "tick " + s);
  }
});

test("restore refuses a bad stored route entry", () => {
  const src = ownedWorld(2);
  const [gx, gy] = cellOf(src.ghosts[0]);
  const route = pointsAt(src, gx, gy, [2, 5]);
  assert.equal(src.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.route", route,
                                 onDetect: "passive", range: 3 }), true);
  const good = JSON.parse(src.serialize());
  const own = d => d.layers.ownership;
  const bad = [
    ["bad route", d => { own(d).tpl[0].route = [[0]]; }, /bad route/],
    ["same point", d => { own(d).tpl[0].route = [route[0], route[0]]; }, /same point/],
    ["bad onDetect", d => { own(d).tpl[0].onDetect = "x"; }, /bad onDetect/],
    ["bad range", d => { own(d).tpl[0].range = 0; }, /bad range/],
    ["i too big", d => { own(d).tpl[0].i = 2; }, /bad i/],
    ["i negative", d => { own(d).tpl[0].i = -1; }, /bad i/],
    ["i not an integer", d => { own(d).tpl[0].i = 0.5; }, /bad i/],
    ["i missing", d => { delete own(d).tpl[0].i; }, /bad i/],
  ];
  for (const [name, mut, re] of bad){
    const d = JSON.parse(JSON.stringify(good));
    mut(d);
    const w = ownedWorld(2);
    const before = w.serialize();
    assert.throws(() => w.restore(JSON.stringify(d)), re, name);
    assert.equal(w.serialize(), before, name + ": world changed");
  }
});
