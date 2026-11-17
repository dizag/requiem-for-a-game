// ghost-ambush.test.mjs — ghost types Task 4: AMBUSH (template kind
// "ghost.ambush", plugin src/plugins/ghost-ambush). The owner gives a ghost
// {k:"tpl", ghost, kind:"ghost.ambush", home:[x,y]}; the ghost lurks (hidden,
// AMBUSH_CREEP ‰) at home, creeps toward an intruder within AMBUSH_SENSE BFS
// steps, springs (awake for AMBUSH_WAKE_TICKS, normal speed, chases however
// far) when one comes within AMBUSH_RANGE, and walks home to stand there.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("../src/core/index.js");
const { loadPlugins } = await import("../src/core/plugins.js");
const { buildView } = await import("../src/core/view.js");
const { DEFAULTS } = await import("../src/config/numbers.js");

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => x * 1000 + y;
const cellOf = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const reachable = (w, x, y) => w.cell(x, y) && w.reach.has(y * w.COLS + x);
const SENSE = DEFAULTS.AMBUSH_SENSE, RANGE = DEFAULTS.AMBUSH_RANGE;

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

const AMBUSH = loadPlugins(Core.STD_PLUGINS).templates.find(t => t.kind === "ghost.ambush");
const PLUGIN = Core.STD_PLUGINS.find(p => p.id === "ghost-ambush");

function rejects(w, c, why){
  const before = w.serialize(), h0 = w.tickHash();
  assert.equal(w.applyCmd(w.ownerSeat, c), false, JSON.stringify(c));
  assert.equal(AMBUSH.check(w, c), why, JSON.stringify(c));
  assert.equal(w.serialize(), before, "a rejected command changed the world");
  assert.equal(w.tickHash(), h0);
}

// owned, 2 heroes: ghost 0 at a reachable cell (its home), the intruder
// parked (facing a wall, no input) at BFS distance exactly `d` from it,
// every energizer gone. The owner must roam (ghosts freeze when no hero moves).
function setup(d, numbers, seed0){
  for (let seed = seed0 || 1; seed < 120; seed++){
    const w = ownedWorld(2, seed, numbers);
    const intr = w.heroes.find(h => h.id !== w.ownerSeat);
    const own = w.heroes.find(h => h.id === w.ownerSeat);
    const [gx, gy] = cellOf(w.ghosts[0]);
    if (!reachable(w, gx, gy)) continue;
    const dist = bfs(w, gx, gy);
    // the owner far from both, so it never stands in the way
    const [ox, oy] = cellOf(own);
    if ((dist.get(key(ox, oy)) ?? 1e9) < 2 * SENSE + 6) continue;
    let spot = null;
    for (const [k, v] of dist){
      if (v !== d) continue;
      const x = (k / 1000) | 0, y = k % 1000;
      if (!reachable(w, x, y)) continue;
      const h = DIRS.findIndex(([dx, dy]) => !w.cell(x + dx, y + dy));
      if (h >= 0){ spot = [x, y, h]; break; }
    }
    if (!spot) continue;
    w.energ.clear();
    w.setPos(intr.id, spot[0], spot[1], spot[2]);
    w.ghostSet(0, gx, gy, w.ghosts[0].h, 0);
    const cmd = { k: "tpl", ghost: 0, kind: "ghost.ambush", home: [gx, gy] };
    return { w, spot, intr, seed, home: [gx, gy], cmd };
  }
  throw new Error("no setup found for d = " + d);
}
function ghostDist(w, spot){
  const v = bfs(w, spot[0], spot[1]).get(key(...cellOf(w.ghosts[0])));
  return v === undefined ? 1e9 : v;
}
const lurkView = (w, seat) => buildView(w, seat).ghosts[0];
const otherSeat = w => w.heroes.find(h => h.id !== w.ownerSeat).id;

// ambush-pincer Task 2: ghost-orders sits between ghost-hunt and ghost-ambush
test("ghost-ambush is in STD_PLUGINS right after ghost-orders (after ghost-hunt)", () => {
  const ids = Core.STD_PLUGINS.map(p => p.id);
  assert.equal(ids.indexOf("ghost-ambush"), ids.indexOf("ghost-orders") + 1);
  assert.equal(ids.indexOf("ghost-orders"), ids.indexOf("ghost-hunt") + 1);
  assert.ok(AMBUSH, "template ghost.ambush");
  assert.equal(AMBUSH.gTpl({ kind: "ghost.ambush" }), "ambush");
});

test("the ambush command: stored as {kind, home, awakeUntil:-1}, no w.rnd() draw", () => {
  const { w, cmd, home } = setup(SENSE + 3);
  const rn0 = JSON.parse(w.serialize()).rn;
  assert.equal(w.applyCmd(w.ownerSeat, { ...cmd, range: 9 }), true);
  assert.equal(JSON.parse(w.serialize()).rn, rn0);
  assert.deepEqual(w.tpl[0], { kind: "ghost.ambush", home, awakeUntil: -1 });
  cmd.home[0] = -5;                                  // the entry holds a copy
  assert.equal(w.tpl[0].home[0], home[0]);
});

test("bad home: refused, the world unchanged", () => {
  const w = ownedWorld(2, 5);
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
  assert.equal(w.applyCmd(otherSeat(w), { ...base, home: cellOf(w.ghosts[0]) }), false);
  assert.equal(w.serialize(), before);
});

test("an intruder beyond AMBUSH_SENSE: the ghost stays home (-1), hidden", () => {
  const { w, cmd, home, spot } = setup(SENSE + 3);
  assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
  const drive = driver(4242);
  for (let t = 0; t < 120; t++){
    drive(w, w.ownerSeat);
    w.stepTick();
    assert.deepEqual(cellOf(w.ghosts[0]), home, "tick " + t);
    assert.equal(ghostDist(w, spot), SENSE + 3);
  }
  assert.equal(PLUGIN.hooks.ghostTarget(w, w.ghosts[0]), -1);
  assert.equal(w.tpl[0].awakeUntil, -1);
  // nothing sensed: normal speed (it stands, so the speed shows nowhere)
  assert.equal(PLUGIN.hooks.ghostSpeed(w, w.ghosts[0]), null);
  const v = lurkView(w, otherSeat(w));
  assert.equal(v.lurk, true);
  assert.equal(v.hidden, true);
  assert.equal(lurkView(w, w.ownerSeat).hidden, false);
  assert.equal(w.loopErr, "");
});

// ground (milli-cells) ghost 0 covers per tick while `cond` holds
function creepRun(d, withTpl, ticks, numbers){
  const { w, cmd, spot } = setup(d, numbers);
  if (withTpl) assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
  const g = w.ghosts[0];
  const drive = driver(4242);
  let sum = 0;
  const seen = [];
  for (let t = 0; t < ticks; t++){
    const x0 = g.x, y0 = g.y;
    drive(w, w.ownerSeat);
    w.stepTick();
    sum += Math.abs(g.x - x0) + Math.abs(g.y - y0);
    seen.push({ dist: ghostDist(w, spot), hidden: lurkView(w, otherSeat(w)).hidden });
  }
  assert.equal(w.loopErr, "");
  return { w, sum, seen };
}

test("an intruder within AMBUSH_SENSE: the ghost creeps toward it, hidden, slowly", () => {
  const d = SENSE - 1;
  assert.ok(d > RANGE + 1);
  // creep until the ghost is one cell closer than RANGE + 1 (still lurking)
  const { w, seen } = creepRun(d, true, 400);
  const firstClose = seen.findIndex(s => s.dist <= RANGE + 1);
  assert.ok(firstClose > 0, "the ghost never got close: " + seen.map(s => s.dist).slice(0, 50));
  for (let t = 0; t <= firstClose; t++){
    assert.equal(seen[t].hidden, true, "seen at tick " + t);
    assert.ok(seen[t].dist <= d);
  }
  assert.ok(w.tpl[0].awakeUntil !== -1, "it never sprang");
  // slower than the same ghost untemplated over the creep ticks
  const T = firstClose;
  assert.ok(T >= 10);
  const creep = creepRun(d, true, T).sum;
  const free = creepRun(d, false, T).sum;
  assert.ok(free > 0, "the untemplated ghost did not move");
  const r = creep / free;
  assert.ok(r > 0.3 && r < 0.6, "creep/normal = " + r + " (" + creep + "/" + free + ")");
});

test("within AMBUSH_RANGE: it springs — awakeUntil = tick + WAKE, not lurk in the View", () => {
  const { w, cmd } = setup(RANGE);
  assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
  const drive = driver(4242);
  let sprang = -1;
  for (let t = 0; t < 60 && sprang < 0; t++){
    const t0 = w.tick;
    drive(w, w.ownerSeat);
    w.stepTick();
    if (w.tpl[0].awakeUntil !== -1){
      sprang = t0;
      assert.equal(w.tpl[0].awakeUntil, t0 + DEFAULTS.AMBUSH_WAKE_TICKS);
    }
  }
  assert.ok(sprang >= 0, "it never sprang");
  const v = lurkView(w, otherSeat(w));
  assert.equal(v.lurk, false);
  assert.equal(v.hidden, false);
  assert.equal(PLUGIN.hooks.ghostSpeed(w, w.ghosts[0]), null);
  assert.equal(w.loopErr, "");
});

test("after the wake, the intruder gone: lurking again, walks home, stands there", () => {
  const { w, cmd, intr, home } = setup(2);
  assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
  const drive = driver(4242);
  const g = w.ghosts[0];
  let awakeEnd = null, wentAway = false;
  // the core steers without reversing, so the way home may be a long loop;
  // owner 2026-11-17: it walks home at normal speed, not AMBUSH_CREEP
  let homeTicks = 0;
  for (let t = 0; t < 8000; t++){
    drive(w, w.ownerSeat);
    w.stepTick();
    if (awakeEnd === null && w.tpl[0].awakeUntil !== -1) awakeEnd = w.tpl[0].awakeUntil;
    if (awakeEnd !== null && w.tick > awakeEnd){
      homeTicks++;
      assert.equal(PLUGIN.hooks.ghostSpeed(w, g), null, "walk home at normal speed, tick " + w.tick);
      assert.equal(lurkView(w, otherSeat(w)).hidden, true, "hidden on the way home");
    }
    const [x, y] = cellOf(g);
    if (x !== home[0] || y !== home[1]) wentAway = true;
    if (awakeEnd !== null && w.tick > awakeEnd && wentAway && x === home[0] && y === home[1]) break;
  }
  assert.ok(awakeEnd !== null, "it never sprang");
  assert.equal(intr.alive, false, "the intruder was not caught");
  assert.ok(w.tick > awakeEnd, "the wake did not end");
  assert.ok(wentAway);
  assert.deepEqual(cellOf(g), home, "it did not come home");
  console.log("# ambush walk home: " + homeTicks + " ticks");
  assert.equal(lurkView(w, otherSeat(w)).lurk, true);
  // and it stands there
  for (let t = 0; t < 60; t++){
    drive(w, w.ownerSeat);
    w.stepTick();
    assert.deepEqual(cellOf(g), home, "it left home at tick " + t);
  }
  assert.equal(PLUGIN.hooks.ghostTarget(w, g), -1);
  assert.equal(w.loopErr, "");
});

// final fix wave M3: the decision right after a wake ends (awakeUntil <=
// tick), the ghost away from its home (home moved to a far reachable cell)
function wakeEnded(d){
  const r = setup(d);
  const { w, cmd, spot } = r;
  assert.equal(w.applyCmd(w.ownerSeat, cmd), true);
  const [gx, gy] = cellOf(w.ghosts[0]);
  const dist = bfs(w, gx, gy);
  let home = null;
  for (const [k, v] of dist){
    const x = (k / 1000) | 0, y = k % 1000;
    if (v >= 4 && reachable(w, x, y) && !(x === spot[0] && y === spot[1])){ home = [x, y]; break; }
  }
  assert.ok(home, "a second home cell");
  w.tpl[0].home = home;
  w.tpl[0].awakeUntil = w.tick;                      // the wake ends this tick
  assert.equal(ghostDist(w, spot), d);
  return { ...r, home };
}

test("wake ends, the intruder still within AMBUSH_RANGE: it strikes again", () => {
  const { w, spot } = wakeEnded(RANGE);
  assert.equal(PLUGIN.hooks.ghostHidden(w, w.ghosts[0]), true, "lurking once the wake ended");
  assert.equal(PLUGIN.hooks.ghostTarget(w, w.ghosts[0]), key(spot[0], spot[1]));
  assert.equal(w.tpl[0].awakeUntil, w.tick + DEFAULTS.AMBUSH_WAKE_TICKS, "a new wake");
  assert.equal(PLUGIN.hooks.ghostSpeed(w, w.ghosts[0]), null, "normal speed");
  assert.equal(PLUGIN.hooks.ghostHidden(w, w.ghosts[0]), false);
});

test("wake ends, the intruder only within AMBUSH_SENSE: it creeps, hidden, not home", () => {
  const d = RANGE + 1;
  assert.ok(d <= SENSE);
  const { w, spot, home } = wakeEnded(d);
  const until = w.tpl[0].awakeUntil;
  const t = PLUGIN.hooks.ghostTarget(w, w.ghosts[0]);
  assert.equal(t, key(spot[0], spot[1]), "toward the intruder");
  assert.notEqual(t, key(home[0], home[1]));
  assert.equal(w.tpl[0].awakeUntil, until, "no new wake");
  assert.equal(PLUGIN.hooks.ghostSpeed(w, w.ghosts[0]), DEFAULTS.AMBUSH_CREEP);
  assert.equal(PLUGIN.hooks.ghostHidden(w, w.ghosts[0]), true);
});

test("serialize while awake, restore: the same awakeUntil and hashes", () => {
  const { w: a, cmd, seed } = setup(RANGE);
  assert.equal(a.applyCmd(a.ownerSeat, cmd), true);
  const d0 = driver(3);
  for (let t = 0; t < 60 && a.tpl[0].awakeUntil === -1; t++){ d0(a, a.ownerSeat); a.stepTick(); }
  assert.ok(a.tpl[0].awakeUntil > a.tick, "not awake");
  const b = ownedWorld(2, seed);
  b.restore(a.serialize());
  assert.equal(b.serialize(), a.serialize());
  assert.equal(b.tpl[0].awakeUntil, a.tpl[0].awakeUntil);
  const da = driver(9), db = driver(9);
  for (let s = 0; s < 300; s++){
    for (let i = 0; i < 2; i++){ da(a, i); db(b, i); }
    a.stepTick(); b.stepTick();
    assert.equal(b.tickHash(), a.tickHash(), "tick " + s);
  }
});

test("restore refuses a bad stored ambush entry", () => {
  const { w: src, cmd, seed, home } = setup(SENSE + 3);
  assert.equal(src.applyCmd(src.ownerSeat, cmd), true);
  assert.equal(AMBUSH.valid(src, { kind: "ghost.ambush", home, awakeUntil: -1 }), null);
  assert.equal(AMBUSH.valid(src, { kind: "ghost.ambush", home, awakeUntil: 500 }), null);
  assert.equal(AMBUSH.valid(src, { kind: "ghost.ambus", home, awakeUntil: -1 }), "bad kind");
  assert.equal(AMBUSH.valid(src, { kind: "ghost.ambush", home: [-1, 0], awakeUntil: -1 }), "bad home");
  for (const a of [-2, 1.5, "3", null, undefined])
    assert.equal(AMBUSH.valid(src, { kind: "ghost.ambush", home, awakeUntil: a }), "bad awakeUntil");
  for (const bad of [e => { e.awakeUntil = -2; }, e => { e.home = [0.5, 1]; }]){
    const d = JSON.parse(src.serialize());
    bad(d.layers.ownership.tpl[0]);
    const w = ownedWorld(2, seed);
    const before = w.serialize();
    assert.throws(() => w.restore(JSON.stringify(d)));
    assert.equal(w.serialize(), before);
  }
});

test("AMBUSH_SENSE 12: creeps from farther than the default senses", () => {
  const d = SENSE + 3;
  assert.ok(d <= 12);
  // default: stays home (shown above); SENSE 12: it heads for the intruder
  const { w, spot, home } = setup(d, { AMBUSH_SENSE: 12 });
  assert.equal(w.numbers.AMBUSH_SENSE, 12);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "ghost.ambush", home }), true);
  assert.equal(PLUGIN.hooks.ghostTarget(w, w.ghosts[0]), key(spot[0], spot[1]));
  const drive = driver(4242);
  let best = d;
  for (let t = 0; t < 200; t++){
    drive(w, w.ownerSeat);
    w.stepTick();
    best = Math.min(best, ghostDist(w, spot));
  }
  assert.ok(best < d, "it did not creep: " + best);
  assert.equal(w.loopErr, "");
});
