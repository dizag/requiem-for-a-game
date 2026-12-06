// siege-ghosts.test.mjs — siege Task 15 (spec §2.5, §7.1 "Духове срещу
// герои"): in an owned maze the interaction layer (the siege plugin's rows,
// state machine Task 6) decides what a ghost and a hero do when they meet,
// and nobody's power frightens the ghosts there.
//   ghostKillsForeign        owned, foreign, alive, normal ghost -> killHero
//   foreignPoweredEatsGhost  the same, the hero powered (state) -> eatGhost
//   ownBlocksGhost           owned, own (the owner), alive, normal ghost ->
//                            a wall: the owner stops, the ghost reverses
// Owned never sets w.frt (siege hook noFright): neither a random energizer
// nor a tower's power frightens the ghosts. Classic and phase A still do.
// Heroes and ghosts move through the real sim (stepTick -> advance ->
// heroWall / ghostWall, killCheck).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("test:gen9-50x70"); // the siege setups: the old seed-9 maze as a map
const Siege = await import("../src/plugins/siege/index.js");
const { loadPlugins } = await import("../src/core/plugins.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { DEFAULTS } = await import("../src/config/numbers.js");
const { SIEGE_SEATS } = Siege;
const { KILL2 } = Core;

const SEED = 9;
const OWNER = 0, FOE = 3;
const N = 0, E = 1, W = 3;                      // DIRS indices

function ownedWorld(seed = SEED){
  const G = Core.createWorld({ seed, mode: "conquest" }).cq.start.n0;
  const w = Core.createWorld({ seed, mode: "conquest", owned: true,
    nHeroes: SIEGE_SEATS, ghosts: G });
  for (const h of w.heroes) h.alive = false;    // nobody in until a test says so
  for (const g of w.ghosts) g.rest = 1e9;       // ghosts stay where they are
  return w;
}

// a straight east-west corridor, walls north and south of every cell, at
// least `len` cells long, away from the ghosts and the towers
function corridor(w, len = 7){
  const far = (x, y) => w.ghosts.every(g =>
    Math.abs(g.x / w.SCALE - x) + Math.abs(g.y / w.SCALE - y) > 6);
  const tw = w.layerState.towers ? w.layerState.towers.list.map(t => t.key) : [];
  const ok = (x, y) => w.cell(x, y) && !w.cell(x, y - 1) && !w.cell(x, y + 1) &&
    far(x, y) && !tw.includes(x * 1000 + y) && !w.energ.has(x * 1000 + y);
  for (let y = 1; y < 200; y++)
    for (let x = 1, s = -1; x < 200; x++){
      if (ok(x, y)){ if (s < 0) s = x; if (x - s + 1 >= len) return [s, y]; }
      else s = -1;
    }
  throw new Error("no corridor");
}

function put(w, seat, x, y, h, pow = 0){
  const p = w.heroes[seat];
  p.alive = true; p.deadTo = null;
  w.setPos(seat, x, y, h);
  p.pow = pow;
  return p;
}
// a hero standing still in the corridor (facing the north wall)
function stand(w, seat, x, y, pow = 0){
  const p = put(w, seat, x, y, N, pow);
  p.moving = false;
  return p;
}
// ghost 0 into the corridor; rest 1e9 = it stands, 0 = it walks
function ghost(w, x, y, h, rest){
  w.ghostSet(0, x, y, h, rest);
  return w.ghosts[0];
}

// a standing owner alone would freeze the ghosts (no hero moving = no
// ghost moves): an attacker walks off east, out of the corridor
function mover(w, x, y){ return put(w, FOE, x + 6, y, E); }

const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const met = (a, b) => d2(a, b) < (Math.sqrt(KILL2) + 200) ** 2;

// every tick: the hero alive, the ghost not eaten, apart (>= KILL2), and
// the ghost still east of the hero (nobody passes)
function wallFor(w, h, g, n, msg){
  for (let t = 0; t < n; t++){
    w.stepTick();
    assert.ok(h.alive, msg + ": hero alive at tick " + t);
    assert.ok(!g.eaten, msg + ": ghost not eaten at tick " + t);
    assert.ok(d2(h, g) >= KILL2, msg + ": apart at tick " + t);
    assert.ok(h.x < g.x, msg + ": nobody passes at tick " + t);
    assert.equal(w.frt, false, msg + ": no fright at tick " + t);
  }
}

test("rows: owned collide hero ghost picks the siege rows", () => {
  const M = createMachine(loadPlugins(Core.STD_PLUGINS).machine, DEFAULTS);
  // aState: the alive hero's state (powered = pow > 0, else plain), shield off
  const calls = (rel, bState, pow, tpl = "none", mode = "owned") =>
    M.calls("collide", "hero", "ghost", { mode, rel, shield: mode === "owned" ? "off" : undefined,
      aState: pow > 0 ? "powered" : "plain", bState, tpl });
  for (const tpl of ["none", "patrol-passive", "patrol-aggressive"]){
    assert.deepEqual(calls("foreign", "normal", 0, tpl), [["killHero", "a"]], "ghostKillsForeign");
    assert.deepEqual(calls("foreign", "normal", 4000, tpl), [["eatGhost", 150]], "foreignPoweredEatsGhost");
    assert.deepEqual(calls("own", "normal", 0, tpl), [["block"]], "ownBlocksGhost");
    assert.deepEqual(calls("own", "normal", 4000, tpl), [["block"]], "ownBlocksGhost powered");
    // eyes stay the calm owned rows
    assert.deepEqual(calls("own", "eyes", 0, tpl), [["pass"]], "ownedTouchOwn");
    assert.deepEqual(calls("foreign", "eyes", 4000, tpl), [["pass"]], "ownedTouchForeign");
  }
  // the three rows are the siege plugin's, under mode owned
  const siege = Core.STD_PLUGINS.find(p => p.id === "siege");
  assert.deepEqual(Object.keys(siege.tables.interaction.collide.hero.ghost), ["owned"]);
  // outside owned nothing changes
  assert.deepEqual(calls("own", "normal", 0, "none", "conquest"), [["killHero", "a"], ["startCool"]]);
  assert.deepEqual(calls("none", "normal", 0, "none", "classic"), [["killHero", "a"]]);
});

test("owner never killed by own ghost", () => {
  for (const pow of [0, 4000]){
    // the owner walks into a standing ghost
    const w = ownedWorld();
    const [x, y] = corridor(w);
    const h = put(w, OWNER, x, y, E, pow), g = ghost(w, x + 4, y, W, 1e9);
    const s0 = h.score;
    wallFor(w, h, g, 60, "owner walks, pow " + pow);
    assert.ok(met(h, g), "the owner reached the ghost");
    assert.equal(h.score, s0, "no ghost eaten");
    // a ghost walks into the standing owner
    const w2 = ownedWorld();
    const h2 = stand(w2, OWNER, x + 0.5, y, pow), g2 = ghost(w2, x + 1.6, y, W, 0);
    mover(w2, x, y);
    wallFor(w2, h2, g2, 60, "ghost walks, pow " + pow);
    assert.ok(g2.x !== Math.round((x + 1.6) * w2.SCALE), "the ghost moved");
    assert.equal(h2.deadTo, null);
  }
});

test("attacker killed", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const h = put(w, FOE, x, y, E), g = ghost(w, x + 4, y, W, 1e9);
  let t = 0;
  while (h.alive && t++ < 60) w.stepTick();
  assert.equal(h.alive, false, "the attacker died");
  assert.deepEqual(h.deadTo, { key: "by.ghost" });
  assert.ok(!g.eaten);
  // the owner's power does not save the attacker
  const w2 = ownedWorld();
  stand(w2, OWNER, x + 6, y, 8000);
  const h2 = put(w2, FOE, x, y, E), g2 = ghost(w2, x + 3, y, W, 1e9);
  t = 0;
  while (h2.alive && t++ < 60) w2.stepTick();
  assert.equal(h2.alive, false, "the owner's power does not shield the attacker");
  assert.ok(!g2.eaten);
});

test("powered attacker eats ghost", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const h = put(w, FOE, x, y, E, 4000), g = ghost(w, x + 4, y, W, 1e9);
  const s0 = h.score;
  let t = 0;
  while (!g.eaten && t++ < 60) w.stepTick();
  assert.ok(g.eaten, "the ghost was eaten (eyes)");
  assert.ok(h.alive);
  assert.equal(h.score, s0 + 150);
  assert.equal(w.frt, false, "eaten without fright");
});

test("owner power does not frighten ghosts", () => {
  // a tower energizer (siege Task 13 ruling: tower power counts too)
  const w = ownedWorld();
  const k = w.layerState.towers.list[0].key;
  const h = w.heroes[OWNER];
  const tx = (k / 1000) | 0, ty = k % 1000;
  h.alive = true; h.moving = true; h.x = tx * w.SCALE; h.y = ty * w.SCALE;
  const d = w.DIRS.findIndex(([dx, dy]) => w.cell(tx + dx, ty + dy));
  h.h = d; h.want = d;
  for (const g of w.ghosts) g.rest = 0;
  w.stepTick();
  assert.ok(h.pow > 0, "the owner took the tower energizer");
  for (let t = 0; t < 40; t++){
    assert.equal(w.frt, false, "tower power: no fright at tick " + t);
    w.stepTick();
  }
  // a random energizer: the owner on pow, attacker plain, still no fright
  const w2 = ownedWorld();
  const [x, y] = corridor(w2);
  const key = (x + 1) * 1000 + y;
  w2.dots.delete(key); w2.energ.add(key);
  const o = put(w2, OWNER, x, y, E);
  put(w2, FOE, x + 6, y, N);
  for (let t = 0; t < 30; t++) w2.stepTick();
  assert.ok(!w2.energ.has(key) && o.pow > 0, "the owner ate the energizer");
  assert.equal(w2.frt, false);
  // control: phase A (conquest) still frightens
  const cq = Core.createWorld({ seed: SEED, mode: "conquest" });
  cq.start();                                   // a conquest world waits in "ready"
  cq.heroes[0].pow = 4000;
  cq.stepTick();
  assert.equal(cq.state, "play", "the conquest control did not run in play");
  assert.equal(cq.frt, true, "conquest fright unchanged");
});

test("owner and ghost block", () => {
  // the ghost walks into the standing owner, reverses, never passes; the
  // whole run is deterministic (two runs, same tickHash every tick)
  const run = () => {
    const w = ownedWorld();
    const [x, y] = corridor(w);
    const h = stand(w, OWNER, x + 0.5, y), g = ghost(w, x + 1.6, y, W, 0);
    mover(w, x, y);
    const hashes = [];
    let reversed = false;
    for (let t = 0; t < 60; t++){
      w.stepTick();
      hashes.push(w.tickHash());
      assert.ok(h.alive && !g.eaten && d2(h, g) >= KILL2 && h.x < g.x, "block at tick " + t);
      if (g.h === E) reversed = true;
    }
    assert.ok(reversed, "the ghost reversed");
    return hashes;
  };
  assert.deepEqual(run(), run());
  // the owner walking into a moving ghost head-on: a wall too
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const h = put(w, OWNER, x, y, E), g = ghost(w, x + 2.5, y, W, 0);
  wallFor(w, h, g, 60, "head-on");
});

test("owner loses a flag: own ghosts turn on the owner", () => {
  // every flag the owner's: the ghost is a wall (control)
  const w0 = ownedWorld();
  const [x, y] = corridor(w0);
  const h0 = put(w0, OWNER, x, y, E), g0 = ghost(w0, x + 4, y, W, 1e9);
  wallFor(w0, h0, g0, 60, "all flags own");
  // one flag held by an attacker (or dropped, -1): the ghost kills the owner
  for (const lost of [FOE, -1]){
    const w = ownedWorld();
    w.layerState.siege.flags[0] = lost;
    const h = put(w, OWNER, x, y, E), g = ghost(w, x + 4, y, W, 1e9);
    let t = 0;
    while (h.alive && t++ < 60) w.stepTick();
    assert.equal(h.alive, false, "flag " + lost + ": the owner died");
    assert.deepEqual(h.deadTo, { key: "by.ghost" });
    assert.ok(!g.eaten);
  }
  // the flag back: the ghost obeys again
  const w = ownedWorld();
  w.layerState.siege.flags[0] = FOE;
  w.layerState.siege.flags[0] = OWNER;
  const h = put(w, OWNER, x, y, E), g = ghost(w, x + 4, y, W, 1e9);
  wallFor(w, h, g, 60, "flag back");
});

test("ghostsObey / ghostFriend", async () => {
  const { ghostsObey, ghostFriend } = await import("../src/core/machine/util.js");
  const w = ownedWorld();
  const own = w.heroes[OWNER], foe = w.heroes[FOE];
  assert.equal(ghostsObey(w), true);
  assert.equal(ghostFriend(w, own), true);
  assert.equal(ghostFriend(w, foe), false);
  w.layerState.siege.flags[1] = FOE;
  assert.equal(ghostsObey(w), false);
  assert.equal(ghostFriend(w, own), false, "the owner is a stranger to the ghosts now");
  // classic / conquest have no siege: nothing changes
  const cq = Core.createWorld({ seed: SEED, mode: "conquest" });
  assert.equal(ghostsObey(cq), true);
});

test("view hint: frightened ghosts only for a powered attacker in owned", async () => {
  const { frightFor } = await import("../src/adapters/render-canvas2d/render.js");
  const hero = (pow, alive = true) => ({ alive, pow });
  const v = (mode, heroes) => ({ mode, heroes, conquest: mode === "classic" ? null : { ownerSeat: 0 } });
  const owned = v("owned", [hero(4000), hero(0), hero(3000), hero(3000, false)]);
  assert.equal(frightFor(owned, 0), false, "the owner's power: no fright look");
  assert.equal(frightFor(owned, 1), false, "a plain attacker sees no fright");
  assert.equal(frightFor(owned, 2), true, "a powered attacker sees fright");
  assert.equal(frightFor(owned, 3), false, "a dead attacker sees no fright");
  // outside owned: as before, any alive powered hero
  for (const mode of ["classic", "conquest"]){
    assert.equal(frightFor(v(mode, [hero(0), hero(10)]), 0), true);
    assert.equal(frightFor(v(mode, [hero(0), hero(10, false)]), 0), false);
  }
});
