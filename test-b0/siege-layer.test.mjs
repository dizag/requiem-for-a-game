// siege-layer.test.mjs — siege Task 12: the owned world has SIEGE_SEATS
// seats, its ghost count is the one at conquest (opts.ghosts), its dots are
// full again, and the `siege` layer (flags, towerBack, dotBack, eaten, need,
// shield) round-trips through serialize/restore and is checked on restore.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("weave"); // size matters: the 50x70 map
const Siege = await import("../src/plugins/siege/index.js");
const { SIEGE_SEATS, NEED_PCT, siegeOn } = Siege;

const SEED = 9;

// the ghost count a 1-seat conquest world starts with (the conquest run)
function conquestGhosts(seed){
  return Core.createWorld({ seed, mode: "conquest" }).cq.start.n0;
}

function ownedWorld(seed = SEED){
  return Core.createWorld({ seed, mode: "conquest", owned: true,
    nHeroes: SIEGE_SEATS, ghosts: conquestGhosts(seed) });
}

test("owned world has SIEGE_SEATS heroes, ghosts as at conquest", () => {
  assert.equal(SIEGE_SEATS, 8);
  const G = conquestGhosts(SEED);
  const w = ownedWorld();
  assert.equal(w.mode, "owned");
  assert.equal(w.heroes.length, SIEGE_SEATS);
  assert.equal(w.ghosts.length, G);
  assert.equal(w.ghosts.length, Core.createWorld({ seed: SEED, mode: "conquest" }).ghosts.length);
  // without opts.ghosts the default from nHeroes stays (classic/phase A)
  const d = Core.createWorld({ seed: SEED, mode: "conquest", nHeroes: SIEGE_SEATS });
  assert.notEqual(d.ghosts.length, G);
  assert.throws(() => Core.createWorld({ seed: SEED, ghosts: -1 }), /ghosts/);
  assert.throws(() => Core.createWorld({ seed: SEED, ghosts: 1.5 }), /ghosts/);
  // the layer starts with the owner on every flag and nothing coming back
  const s = w.layerState.siege;
  assert.deepEqual(s.flags, [0, 0, 0, 0].map(() => w.ownerSeat));
  assert.deepEqual(s.towerBack, [-1, -1, -1, -1]);
  assert.deepEqual(s.dotBack, []);
  assert.deepEqual(s.eaten, new Array(SIEGE_SEATS).fill(0));
  assert.equal(s.shield.length, SIEGE_SEATS);
  assert.deepEqual(s.away, new Array(SIEGE_SEATS).fill(-1));
  assert.deepEqual(s.reenter, new Array(SIEGE_SEATS).fill(0));
  assert.equal(s.need, Math.ceil(NEED_PCT / 100 * w.cq.start.dots.length));
  // only the owner is in: no siege
  for (let i = 1; i < SIEGE_SEATS; i++) w.heroes[i].alive = false;
  assert.equal(siegeOn(w), false);
  w.heroes[3].alive = true;
  assert.equal(siegeOn(w), true);
});

test("owned via own cmd equals owned:true world", () => {
  const G = conquestGhosts(SEED);
  const w = Core.createWorld({ seed: SEED, mode: "conquest", nHeroes: SIEGE_SEATS, ghosts: G });
  // win it by hand: no dots, every tower taken
  w.dots.clear();
  for (const t of w.layerState.towers.list){ w.energ.delete(t.key); t.taken = true; }
  w.conquered = true;
  w.state = "win";
  assert.equal(w.applyCmd(0, { k: "own" }), true);
  const o = ownedWorld();
  assert.equal(w.mode, "owned");
  assert.deepEqual(w.layerState.siege, o.layerState.siege);
  assert.equal(w.wireHash(), o.wireHash());
});

test("siege layer serialize/restore roundtrip", () => {
  const w = ownedWorld();
  const s = w.layerState.siege;
  s.flags = [0, 3, -1, 0];
  s.towerBack = [-1, 640, -1, -1];
  s.dotBack = [[4005, 420], [6007, 430]];
  s.eaten[3] = 12;
  s.shield[3] = 55;
  s.away[3] = 30;
  s.reenter[0] = 1;
  const snap = w.serialize();
  const h = w.wireHash();
  const r = ownedWorld();
  assert.notEqual(r.wireHash(), h);
  r.restore(snap);
  assert.deepEqual(r.layerState.siege, w.layerState.siege);
  assert.equal(r.wireHash(), h);
  assert.equal(r.serialize(), snap);
});

test("bad flags length refused by check", () => {
  const w = ownedWorld();
  const j = JSON.parse(w.serialize());
  j.layers.siege.flags = [0, 0, 0];
  const r = ownedWorld();
  const before = r.serialize();
  assert.throws(() => r.restore(JSON.stringify(j)), /siege/);
  assert.equal(r.serialize(), before);
});

test("dots full in owned", () => {
  const w = ownedWorld();
  assert.equal(w.dots.size, w.cq.start.dots.length);
  assert.deepEqual([...w.dots], w.cq.start.dots);
  assert.ok(w.dots.size > 0);
});

// fix round 1 (C1): the relay builds a world from a client's worldOpts on
// every create, so a huge ghosts count must be refused at once, not looped
test("huge ghosts refused fast, never looped", () => {
  for (const ghosts of [9007199254740991, 1e8, 17, -1, 1.5, "3"]){
    const t0 = performance.now();
    assert.throws(() => Core.createWorld({ seed: SEED, mode: "conquest", ghosts }), /ghosts/);
    assert.ok(performance.now() - t0 < 100, "ghosts " + ghosts + " took too long");
  }
  // above this world's maxGhosts is refused too, also with a huge maxGhosts
  assert.throws(() => Core.createWorld({ seed: SEED, ghosts: 6 }), /maxGhosts/);
  const t0 = performance.now();
  assert.throws(() => Core.createWorld({ seed: SEED, maxGhosts: 1e9, ghosts: 1e9 }), /ghosts/);
  assert.ok(performance.now() - t0 < 100);
  // the bound itself still builds
  assert.equal(Core.createWorld({ seed: SEED, maxGhosts: 16, ghosts: 16 }).ghosts.length, 16);
});

// fix round 1 (I1, spec §7.1): owned keeps the conquest ghost count — the
// refilled dots never re-arm the spawn queue, whatever maxGhosts the seats give
test("8-seat owned keeps conquest ghost count after 220+ dots eaten", () => {
  const G = conquestGhosts(SEED);
  const w = ownedWorld();
  assert.equal(w.maxGhosts > G, true, "precondition: the seats allow more ghosts");
  assert.ok(w.dots.size > 230, "precondition: enough dots");
  const keep = [...w.dots].slice(0, 5);
  w.dots = new Set(keep);                       // 220+ eaten
  for (let t = 0; t < 600; t++){ w.stepTick(); assert.equal(w.ghosts.length, G); }
  assert.deepEqual(w.spawnQueue, []);
  // via the own cmd too
  const c = Core.createWorld({ seed: SEED, mode: "conquest", nHeroes: SIEGE_SEATS, ghosts: G });
  c.dots.clear();
  for (const t of c.layerState.towers.list){ c.energ.delete(t.key); t.taken = true; }
  c.conquered = true;
  c.state = "win";
  assert.equal(c.applyCmd(0, { k: "own" }), true);
  c.stepTick();
  assert.deepEqual(c.spawnQueue, []);
});
