// base-rules.test.mjs — B0 Task 5: eating as decision-table rows.
// `enterCell hero dot` -> eatDot, `enterCell hero energizer` -> eatEnergizer;
// the world fires them through w.fire(ctx) from the same spot in substep.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("../src/core/index.js");
const { compileTable } = await import("../src/core/rules/table.js");
const { createActions, bindActions, createGuards } = await import("../src/core/rules/actions.js");
const { BASE_ROWS, BASE_DIMS, registerBaseActions, registerBaseGuards } = await import("../src/core/rules/base-rules.js");
// base rows carry guards (T8): compile them with the base guard registry
function baseGuards(){ const g = createGuards(); registerBaseGuards(g); return g; }

// hero starts at (1,1); dot at (2,1), energizer at (3,1), then more dots
const TINY = [
  "###########",
  "#P.o......#",
  "#.#######.#",
  "#.........#",
  "#....G....#",
  "###########",
].join("\n");
const E = 1;                                   // DIRS index: east
const key = (x, y) => x * 1000 + y;

function tinyWorld(opts = {}){
  const w = Core.createWorld({ seed: 1, layout: TINY, ...opts });
  w.start();
  w.setPos(0, 1, 1, E);
  return w;
}
// step until the hero's cell is (x,1) and it has decided there (center hit)
function walkTo(w, x){
  for (let t = 0; t < 40 && w.heroes[0].x < x * w.SCALE; t++) w.stepTick();
}

test("rows: hero entering a dot / energizer picks the matching action", () => {
  const t = compileTable(BASE_ROWS, BASE_DIMS, baseGuards());
  const c = { event: "enterCell", a: "hero" };
  assert.deepEqual(t.lookup({ ...c, b: "dot" }).then.map(x => x[0]), ["eatDot"]);
  assert.deepEqual(t.lookup({ ...c, b: "energizer" }).then.map(x => x[0]), ["eatEnergizer"]);
  assert.equal(t.lookup({ ...c, b: "ghost" }), null);
  // every action a row names is registered
  const acts = createActions();
  registerBaseActions(acts);
  assert.doesNotThrow(() => bindActions(t, acts));
});

test("walking onto a dot: +10 and the dot is gone", () => {
  const w = tinyWorld();
  assert.ok(w.dots.has(key(2, 1)));
  const s0 = w.heroes[0].score;
  walkTo(w, 2);
  assert.equal(w.dots.has(key(2, 1)), false);
  assert.equal(w.heroes[0].score, s0 + 10);
  assert.equal(w.heroes[0].pow, 0);
});

test("walking onto an energizer: +100, energizer gone, fright window starts", () => {
  const w = tinyWorld();
  walkTo(w, 3);
  const h = w.heroes[0];
  assert.equal(w.energ.has(key(3, 1)), false);
  assert.equal(h.score, 10 + 100);
  // the power window (fright) started at 8000 ms and is counting down
  assert.ok(h.pow > 7000 && h.pow <= 8000, "pow " + h.pow);
});

test("w.fire: direct ctx runs the row; unmatched ctx is a no-op", () => {
  const w = tinyWorld();
  const h = w.heroes[0];
  const before = w.serialize();
  assert.equal(w.fire({ event: "enterCell", a: "hero", b: "ghost", hero: h, key: key(2, 1) }), null);
  assert.equal(w.serialize(), before);
  w.fire({ event: "enterCell", a: "hero", b: "dot", hero: h, key: key(2, 1) });
  assert.equal(h.score, 10);
  assert.equal(w.dots.has(key(2, 1)), false);
});

// B0 T7: towers are the towers plugin's layer; a tower cell fires b "tower"
test("conquest: tower energizer is taken with the full window, a stray one is short", () => {
  const w = Core.createWorld({ seed: 4, mode: "conquest" });
  const h = w.heroes[0];
  const tw = w.layerState.towers.list[0];
  w.fire({ event: "enterCell", a: "hero", b: "tower", hero: h, key: tw.key });
  assert.equal(tw.taken, true);
  assert.equal(h.pow, 8000);
  const h2 = { score: 0, pow: 0 };
  w.energ.add(key(1, 1));
  w.fire({ event: "enterCell", a: "hero", b: "energizer", hero: h2, key: key(1, 1) });
  assert.equal(h2.pow, 4000);
  assert.equal(h2.score, 100);
  assert.equal(w.energ.has(key(1, 1)), false);
});

test("w.fire stays out of serialize / tickHash / layerSums", () => {
  const w = tinyWorld();
  assert.equal(typeof w.fire, "function");
  assert.equal(w.serialize().includes("fire"), false);
  const w2 = tinyWorld();
  delete w2.fire;
  assert.equal(w2.serialize(), w.serialize());
  assert.equal(w2.tickHash(), w.tickHash());
  assert.deepEqual(w2.layerSums(), w.layerSums());
});

// ---------- B0 Task 6: touch hero/ghost and deaths as table rows ----------
// killCheck fires `touch hero ghost` per touching pair; rows queue their
// effects into ctx.out ({victims, repelled, cool}) and killCheck applies them
// after the pass, in the old order (ghost teleports, deaths, end check).
const touch = (aState, bState, mode) => ({ event: "touch", a: "hero", b: "ghost", aState, bState, mode });
const freshOut = () => ({ victims: [], repelled: [], cool: false });
// ghost 0 sits on hero i (rest = never moves): the touch happens in substep 1
function ghostOnHero(w, i = 0){
  const h = w.heroes[i];
  h.moving = true;
  w.ghostSet(0, h.x / w.SCALE, h.y / w.SCALE, 0, 1e9);
}
function freezeGhosts(w){
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
}

test("touch rows: each (aState, bState, mode) picks its row", () => {
  const t = compileTable(BASE_ROWS, BASE_DIMS, baseGuards());
  const names = ctx => { const r = t.lookup(ctx); return r && r.then.map(x => x[0]); };
  assert.deepEqual(names(touch("alive", "normal", "classic")), ["killHero"]);
  assert.deepEqual(names(touch("alive", "normal", "conquest")), ["killHero", "startCool"]);
  // R12: fright splits on the guard heroPowered (the hero's own pow)
  const powered = { pow: 8000 }, bare = { pow: 0 };
  for (const mode of ["classic", "conquest"]) {
    assert.deepEqual(names({ ...touch("alive", "fright", mode), hero: powered }), ["eatGhost"]);
    const r = t.lookup({ ...touch("alive", "fright", mode), hero: bare });
    assert.equal(r.id, "frightPass");
    assert.deepEqual(r.then, []);
  }
  // eyes: the row exists and wins for any hero state, with nothing to do
  for (const aState of ["alive", "dead"]) {
    const r = t.lookup(touch(aState, "eyes", "classic"));
    assert.ok(r, "eyes row matches " + aState);
    assert.deepEqual(r.then, []);
  }
  // a dead hero touching a live ghost: no row
  assert.equal(t.lookup(touch("dead", "normal", "classic")), null);
  assert.equal(t.lookup({ ...touch("dead", "fright", "conquest"), hero: powered }), null);
  const acts = createActions();
  registerBaseActions(acts);
  assert.doesNotThrow(() => bindActions(t, acts));
});

test("w.fire touch: eyes / dead-hero ctx change nothing; killHero only queues", () => {
  const w = tinyWorld();
  const h = w.heroes[0], g = w.ghosts[0];
  const before = w.serialize();
  const out = freshOut();
  const eyes = w.fire({ ...touch("alive", "eyes", "classic"), hero: h, ghost: g, out });
  assert.ok(eyes && eyes.then.length === 0, "eyes row returned");
  assert.equal(w.fire({ ...touch("dead", "normal", "classic"), hero: h, ghost: g, out }), null);
  assert.deepEqual(out, freshOut());
  assert.equal(w.serialize(), before);
  w.fire({ ...touch("alive", "normal", "conquest"), hero: h, ghost: g, out });
  assert.deepEqual(out.victims, [{ h, by: "дух" }]);
  assert.equal(out.cool, true);
  assert.equal(h.alive, true, "death is applied by killCheck, not by the row");
  assert.equal(w.serialize(), before);
});

test("classic: ghost touches a hero without power -> dead, game over", () => {
  const w = tinyWorld();
  ghostOnHero(w);
  w.stepTick([0]);
  const h = w.heroes[0];
  assert.equal(h.alive, false);
  assert.equal(h.moving, false);
  assert.equal(h.deadTo, "дух");
  assert.equal(w.state, "over");
  assert.equal(w.msg, "classic.allCaught");
  assert.equal(w.msgArgs, null);
});

// §6.8 (Task 7, named contract change): the 20..6000 clamp moved from the relay
// into createWorld, so the shortest cool the core gives is 20 ticks.
test("conquest: ghost death -> cool for coolTicks, then the attempt resets", () => {
  assert.equal(Core.createWorld({ seed: 4, mode: "conquest", coolTicks: 5 }).cq.coolTicks, 20, "clamped up");
  assert.equal(Core.createWorld({ seed: 4, mode: "conquest", coolTicks: 99999 }).cq.coolTicks, 6000, "clamped down");
  const w = Core.createWorld({ seed: 4, mode: "conquest", coolTicks: 20 });
  w.start(); freezeGhosts(w);
  const t0 = w.tick;
  ghostOnHero(w);
  w.stepTick([0]);
  assert.equal(w.heroes[0].alive, false);
  assert.equal(w.state, "cool");
  assert.equal(w.msg, "attempt.failed");
  assert.equal(w.cq.coolUntil, t0 + 20);
  while (w.tick < t0 + 20) w.stepTick([0]);
  assert.equal(w.state, "ready");
  assert.equal(w.cq.attempt, 2);
  assert.equal(w.cq.coolUntil, -1);
  assert.equal(w.heroes[0].alive, true);
});

test("conquest, 2 heroes: one ghost death does not cool while a hero lives", () => {
  const w = Core.createWorld({ seed: 4, mode: "conquest", nHeroes: 2 });
  w.start(); freezeGhosts(w);
  ghostOnHero(w, 0);
  w.stepTick([0, 0]);
  assert.equal(w.heroes[0].alive, false);
  assert.equal(w.heroes[1].alive, true);
  assert.equal(w.state, "play");
  assert.equal(w.cq.coolUntil, -1);
});

test("fright: a powered hero eats the ghost -> eyes, +150, hero lives", () => {
  const w = tinyWorld();
  const h = w.heroes[0], g = w.ghosts[0];
  h.pow = 8000;
  ghostOnHero(w);
  const s0 = h.score;
  w.stepTick([0]);
  assert.equal(h.alive, true);
  assert.equal(g.eaten, true);
  assert.equal(g.rest > 0, true);
  assert.ok(h.score >= s0 + 150, "score " + h.score);
  assert.equal(w.state, "play");
});

test("fright from another hero's power: an unpowered hero neither dies nor eats", () => {
  const w = Core.createWorld({ seed: 4, nHeroes: 2 });
  w.start(); freezeGhosts(w);
  w.heroes[1].pow = 8000;
  ghostOnHero(w, 0);
  const g = w.ghosts[0], s0 = w.heroes[0].score;
  w.stepTick([0, 0]);
  assert.equal(w.heroes[0].alive, true);
  assert.ok(!g.eaten);
  assert.ok(w.heroes[0].score - s0 < 150);
});

test("eyes: an eaten ghost touching a hero changes nothing", () => {
  const w = tinyWorld();
  const h = w.heroes[0], g = w.ghosts[0];
  ghostOnHero(w);
  g.eaten = true;
  const s0 = h.score;
  w.stepTick([0]);
  assert.equal(h.alive, true);
  assert.equal(w.state, "play");
  assert.ok(h.score - s0 < 150);
});

// F5 from test-conquest.js: the last dot + all 4 towers in the same substep
// as a ghost touch -> win, not cool
test("F5: death in the win substep -> win, not cool", () => {
  const w = Core.createWorld({ seed: 2, mode: "conquest" });
  w.start(); freezeGhosts(w);
  const eatAt = (key) => {
    const x = (key / 1000) | 0, y = key % 1000;
    w.setPos(0, x, y, w.DIRS.findIndex(v => w.cell(x + v[0], y + v[1])));
    w.stepTick([0]);
  };
  const T = w.layerState.towers.list.map(t => t.key);
  const last = [...w.dots].find(k => T.every(t => Math.abs(((k / 1000) | 0) - ((t / 1000) | 0)) + Math.abs(k % 1000 - t % 1000) > 4));
  w.dots = new Set([last]);
  for (let i = 0; i < 4; i++) eatAt(T[i]);
  w.heroes[0].pow = 0;
  w.ghostSet(0, (last / 1000) | 0, last % 1000, 0, 1e9);
  eatAt(last);
  assert.equal(w.state, "win");
  assert.equal(w.conquered, true);
  assert.equal(w.cq.coolUntil, -1);
});

// R12 (T8): the old pow branch inside eatGhost is now the guard heroPowered
// plus the explicit row frightPass; eatGhost itself no longer checks pow.
test("R12: heroEatsGhost is guarded by heroPowered, above frightPass", () => {
  const eat = BASE_ROWS.find(r => r.id === "heroEatsGhost");
  const pass = BASE_ROWS.find(r => r.id === "frightPass");
  assert.equal(eat.guard, "heroPowered");
  assert.ok((eat.prio || 0) > (pass.prio || 0));
  assert.deepEqual(pass.when, eat.when);
  assert.equal(pass.guard, undefined);
  const g = baseGuards();
  assert.equal(g.test("heroPowered", null, { hero: { pow: 1 } }), true);
  assert.equal(g.test("heroPowered", null, { hero: { pow: 0 } }), false);
});

test("R12: eatGhost queues the ghost without a pow check (the guard decides)", () => {
  const acts = createActions();
  registerBaseActions(acts);
  const h = { pow: 0, score: 0 }, g = {};
  const out = freshOut();
  acts.run({}, [["eatGhost", {}]], { hero: h, ghost: g, out });
  assert.deepEqual(out.repelled, [g]);
  assert.equal(h.score, 150);
  acts.run({}, [["eatGhost", {}]], { hero: h, ghost: g, out });
  assert.deepEqual(out.repelled, [g], "a ghost is queued once");
  assert.equal(h.score, 150);
});

test("R12 in the world: unpowered hero + fright ghost fires frightPass", () => {
  const w = tinyWorld();
  const h = w.heroes[0], g = w.ghosts[0];
  const before = w.serialize(), out = freshOut();
  const r = w.fire({ ...touch("alive", "fright", "classic"), hero: h, ghost: g, out });
  assert.equal(r.id, "frightPass");
  assert.deepEqual(out, freshOut());
  assert.equal(w.serialize(), before);
  h.pow = 100;
  assert.equal(w.fire({ ...touch("alive", "fright", "classic"), hero: h, ghost: g, out }).id,
    "heroEatsGhost");
  assert.deepEqual(out.repelled, [g]);
});
