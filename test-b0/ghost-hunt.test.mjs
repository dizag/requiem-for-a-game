// ghost-hunt.test.mjs — ghost types Task 3: HUNT (template kind "ghost.hunt",
// plugin src/plugins/ghost-hunt). The owner gives a ghost {k:"tpl", ghost,
// kind:"ghost.hunt"}; the ghost runs at HUNT_GSPD ‰ and heads for the
// intruder (alive hero, id !== ownerSeat) nearest by BFS over the whole maze,
// however far; with no intruder it wanders as the core's owned ghosts do.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("../src/core/index.js");
const { loadPlugins } = await import("../src/core/plugins.js");

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => x * 1000 + y;
const cellOf = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const reachable = (w, x, y) => w.cell(x, y) && w.reach.has(y * w.COLS + x);

function ownedWorld(nHeroes, seed, numbers){
  const w = Core.createWorld({ seed, mode: "conquest", owned: true, nHeroes, numbers });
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

const HUNT = loadPlugins(Core.STD_PLUGINS).templates.find(t => t.kind === "ghost.hunt");
const CMD = { k: "tpl", ghost: 0, kind: "ghost.hunt" };

test("ghost-hunt is in STD_PLUGINS right after ghost-route", () => {
  const ids = Core.STD_PLUGINS.map(p => p.id);
  assert.equal(ids.indexOf("ghost-hunt"), ids.indexOf("ghost-route") + 1);
  assert.ok(HUNT, "template ghost.hunt");
  assert.equal(HUNT.gTpl({ kind: "ghost.hunt" }), "hunt");
});

test("the hunt command: stored as {kind}, extra fields ignored, no w.rnd() draw", () => {
  const w = ownedWorld(2, 5);
  assert.equal(HUNT.check(w, CMD), null);
  const rn0 = JSON.parse(w.serialize()).rn;
  assert.equal(w.applyCmd(w.ownerSeat, { ...CMD, range: 99, route: "x" }), true);
  assert.equal(JSON.parse(w.serialize()).rn, rn0);
  assert.deepEqual(w.tpl[0], { kind: "ghost.hunt" });
  // the tpl command's own checks still refuse: not the owner
  const other = w.ownerSeat === 0 ? 1 : 0;
  const before = w.serialize();
  assert.equal(w.applyCmd(other, { ...CMD, ghost: 1 }), false);
  assert.equal(w.serialize(), before);
});

// owned, 2 heroes: ghost 0 at a reachable cell, the intruder parked (facing a
// wall, no input) at BFS distance >= `far` from it, every dot gone
function farSetup(far, numbers){
  for (let seed = 1; seed < 80; seed++){
    const w = ownedWorld(2, seed, numbers);
    const intr = w.heroes.find(h => h.id !== w.ownerSeat);
    const [gx, gy] = cellOf(w.ghosts[0]);
    if (!reachable(w, gx, gy)) continue;
    let spot = null;
    for (const [k, v] of bfs(w, gx, gy)){
      if (v < far) continue;
      const x = (k / 1000) | 0, y = k % 1000;
      if (!reachable(w, x, y)) continue;
      const h = DIRS.findIndex(([dx, dy]) => !w.cell(x + dx, y + dy));
      if (h >= 0){ spot = [x, y, h]; break; }
    }
    if (!spot) continue;
    w.energ.clear();
    w.setPos(intr.id, spot[0], spot[1], spot[2]);
    w.ghostSet(0, gx, gy, w.ghosts[0].h, 0);
    return { w, spot, intr, seed };
  }
  throw new Error("no setup found");
}
function ghostDist(w, spot){
  const [gx, gy] = cellOf(w.ghosts[0]);
  const v = bfs(w, spot[0], spot[1]).get(key(gx, gy));
  return v === undefined ? 1e9 : v;
}

test("a far intruder (beyond any GUARD range) is hunted down", () => {
  const { w, spot, intr } = farSetup(12);
  assert.equal(w.applyCmd(w.ownerSeat, CMD), true);
  const d0 = ghostDist(w, spot);
  assert.ok(d0 >= 12, "precondition: far, d0 = " + d0);
  let best = d0, atDeath = null;
  const drive = driver(4242);                      // the owner roams: ghosts
  for (let t = 0; t < 200 && intr.alive; t++){     // freeze when no hero moves
    drive(w, w.ownerSeat);
    w.stepTick();
    best = Math.min(best, ghostDist(w, spot));
    if (!intr.alive) atDeath = ghostDist(w, spot);
  }
  // the hunter itself closes in; if the parked intruder dies, the hunter is
  // the ghost that caught it (within one cell of the spot)
  assert.ok(best <= d0 / 2, "the hunter did not close in: " + d0 + " -> " + best);
  if (atDeath !== null) assert.ok(atDeath <= 1, "another ghost caught it: hunter at " + atDeath);
  assert.equal(w.loopErr, "");
});

// total ground (milli-cells) ghost 0 covers in `ticks` ticks as a hunter, with
// only the owner in the maze (wander, no chase); the owner roams the same way
function groundCovered(numbers, ticks){
  const w = ownedWorld(1, 5, numbers);
  assert.equal(w.applyCmd(w.ownerSeat, CMD), true);
  const g = w.ghosts[0];
  const drive = driver(7);
  let sum = 0;
  for (let t = 0; t < ticks; t++){
    const x0 = g.x, y0 = g.y;
    drive(w, w.ownerSeat);
    w.stepTick();
    sum += Math.abs(g.x - x0) + Math.abs(g.y - y0);
  }
  assert.equal(w.loopErr, "");
  return sum;
}

test("HUNT_GSPD 1000 covers more ground than the default 850", () => {
  const def = groundCovered(undefined, 200);
  const full = groundCovered({ HUNT_GSPD: 1000 }, 200);
  assert.ok(def > 5000, "the hunter barely moved: " + def);
  assert.ok(full > def, "1000: " + full + ", 850: " + def);
  const r = def / full;
  assert.ok(r > 0.75 && r < 0.95, "850/1000 = " + r);
});

test("no intruder: the hunter still wanders, no throw", () => {
  const w = ownedWorld(1, 5);
  assert.equal(w.applyCmd(w.ownerSeat, CMD), true);
  const g = w.ghosts[0];
  const seen = new Set();
  const drive = driver(7);
  for (let t = 0; t < 300; t++){
    drive(w, w.ownerSeat);
    w.stepTick();
    seen.add(key(...cellOf(g)));
  }
  assert.ok(seen.size > 3, "the hunter stood still: " + seen.size + " cells");
  assert.equal(w.loopErr, "");
});

test("serialize mid-hunt, restore: the same hashes as the run that went on", () => {
  const { w: a, seed } = farSetup(12);
  assert.equal(a.applyCmd(a.ownerSeat, CMD), true);
  const d0 = driver(3);
  for (let t = 0; t < 40; t++){ d0(a, a.ownerSeat); a.stepTick(); }
  const b = ownedWorld(2, seed);
  b.restore(a.serialize());
  assert.equal(b.serialize(), a.serialize());
  assert.deepEqual(b.tpl[0], { kind: "ghost.hunt" });
  const da = driver(9), db = driver(9);
  for (let s = 0; s < 300; s++){
    for (let i = 0; i < 2; i++){ da(a, i); db(b, i); }
    a.stepTick(); b.stepTick();
    assert.equal(b.tickHash(), a.tickHash(), "tick " + s);
  }
});

test("restore refuses a stored hunt entry with a bad kind", () => {
  const src = ownedWorld(2, 5);
  assert.equal(src.applyCmd(src.ownerSeat, CMD), true);
  assert.equal(HUNT.valid(src, { kind: "ghost.hunt" }), null);
  assert.equal(HUNT.valid(src, { kind: "ghost.hun" }), "bad kind");
  const d = JSON.parse(src.serialize());
  d.layers.ownership.tpl[0].kind = "ghost.hunts";
  const w = ownedWorld(2, 5);
  const before = w.serialize();
  assert.throws(() => w.restore(JSON.stringify(d)));
  assert.equal(w.serialize(), before);
});
