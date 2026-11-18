// base-rules.test.mjs — B0 Task 5: eating, touches and deaths; since state
// machine Task 6 these are rows of the interaction layer (no table, no prio,
// no guard): `enterCell hero dot` -> eatDot, `enterCell hero energizer` ->
// eatEnergizer; the world fires them through w.fire(event, a, b, ctx) from
// the same spot in substep.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("../src/core/index.js");
const { STD_PLUGINS } = await import("../src/plugins/index.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { DEFAULTS } = await import("../src/config/numbers.js");
// the base layers alone (no plugin): createMachine throws on a row whose
// method is not registered, so building it checks every name
const M = createMachine(Core.loadPlugins([]).machine, DEFAULTS);
const names = (event, b, keys) => M.calls(event, "hero", b, keys).map(x => x[0]);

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

test("rows: hero entering a dot / energizer picks the matching method", () => {
  const keys = { mode: "classic" };
  assert.deepEqual(names("enterCell", "dot", keys), ["eatDot"]);
  assert.deepEqual(names("enterCell", "energizer", keys), ["eatEnergizer"]);
  assert.deepEqual(names("enterCell", "ghost", keys), []);
  // every method a row names is registered (else createMachine throws)
  assert.doesNotThrow(() => createMachine(Core.loadPlugins(STD_PLUGINS).machine, DEFAULTS));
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
  assert.deepEqual(w.fire("enterCell", "hero", "ghost", { mode: w.mode, subj: { a: h }, key: key(2, 1) }), []);
  assert.equal(w.serialize(), before);
  w.fire("enterCell", "hero", "dot", { mode: w.mode, subj: { a: h }, key: key(2, 1) });
  assert.equal(h.score, 10);
  assert.equal(w.dots.has(key(2, 1)), false);
});

// B0 T7: towers are the towers plugin's layer; a tower cell fires b "tower"
test("conquest: tower energizer is taken with the full window, a stray one is short", () => {
  const w = Core.createWorld({ seed: 4, mode: "conquest" });
  const h = w.heroes[0];
  const tw = w.layerState.towers.list[0];
  w.fire("enterCell", "hero", "tower", { mode: w.mode, subj: { a: h }, key: tw.key });
  assert.equal(tw.taken, true);
  assert.equal(h.pow, 8000);
  const h2 = { score: 0, pow: 0 };
  w.energ.add(key(1, 1));
  w.fire("enterCell", "hero", "energizer", { mode: w.mode, subj: { a: h2 }, key: key(1, 1) });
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

// ---------- B0 Task 6: touch hero/ghost and deaths as interaction rows ----------
// killCheck fires `collide hero ghost` per touching pair; rows queue their
// effects into ctx.out ({victims, repelled, cool}) and killCheck applies them
// after the pass, in the old order (ghost teleports, deaths, end check).
// aState: the hero's one state of dead | powered | plain (states layer).
const ALIVE = "plain", POWERED = "powered";
const touch = (aState, bState, mode) => ({ mode, rel: mode === "classic" ? "none" : "own", aState, bState, tpl: "none" });
const freshOut = () => ({ victims: [], repelled: [], cool: false });
const fireTouch = (w, keys, h, g, out) => w.fire("collide", "hero", "ghost", { ...keys, subj: { a: h, b: g }, out });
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
  const t = (aState, bState, mode) => names("collide", "ghost", touch(aState, bState, mode));
  assert.deepEqual(t(ALIVE, "normal", "classic"), ["killHero"]);
  assert.deepEqual(t(ALIVE, "normal", "conquest"), ["killHero", "startCool"]);
  // R12: fright splits on the state powered (the hero's own pow)
  for (const mode of ["classic", "conquest"]) {
    assert.deepEqual(t(POWERED, "fright", mode), ["eatGhost"]);
    assert.deepEqual(t(ALIVE, "fright", mode), ["pass"], "frightPass");
  }
  // eyes: the row exists and wins for any hero state, with nothing to do
  for (const aState of [ALIVE, POWERED, "dead"])
    assert.deepEqual(t(aState, "eyes", "classic"), ["pass"], "eyes row matches " + aState);
  // a dead hero touching a live ghost: no row
  assert.deepEqual(t("dead", "normal", "classic"), []);
  assert.deepEqual(t("dead", "fright", "conquest"), []);
});

test("w.fire touch: eyes / dead-hero ctx change nothing; killHero only queues", () => {
  const w = tinyWorld();
  const h = w.heroes[0], g = w.ghosts[0];
  const before = w.serialize();
  const out = freshOut();
  assert.deepEqual(fireTouch(w, touch(ALIVE, "eyes", "classic"), h, g, out), [["pass"]], "eyes row returned");
  assert.deepEqual(fireTouch(w, touch("dead", "normal", "classic"), h, g, out), []);
  assert.deepEqual(out, freshOut());
  assert.equal(w.serialize(), before);
  fireTouch(w, touch(ALIVE, "normal", "conquest"), h, g, out);
  assert.deepEqual(out.victims, [{ h, by: { key: "by.ghost" } }]);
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
  assert.deepEqual(h.deadTo, { key: "by.ghost" });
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

// R12 (T8, state machine Task 6): the old guard heroPowered is the state
// powered (the states layer: alive and heroPow); with plain (alive, no pow)
// and dead (alive false) it is one of three states that exclude each other,
// so aState is one value and no prio or order decides; eatGhost itself does
// not check pow.
test("R12: dead | powered | plain: exactly one holds; powered x fright eats, plain x fright passes", () => {
  const w = tinyWorld();
  const h = w.heroes[0];
  const one = () => M.states(w, h).filter(s => ["dead", "powered", "plain"].includes(s));
  h.pow = 1;
  assert.deepEqual(one(), ["powered"]);
  h.pow = 0;
  assert.deepEqual(one(), ["plain"]);
  h.alive = false;
  assert.deepEqual(one(), ["dead"]);
  h.pow = 1;
  assert.deepEqual(one(), ["dead"]);
  assert.deepEqual(M.states(w, w.ghosts[0]).filter(s => ["dead", "powered", "plain"].includes(s)), [],
    "a ghost has none of the three");
  assert.deepEqual(names("collide", "ghost", touch(POWERED, "fright", "classic")), ["eatGhost"]);
  assert.deepEqual(names("collide", "ghost", touch(ALIVE, "fright", "classic")), ["pass"]);
});

test("R12: eatGhost queues the ghost without a pow check (the state decides)", () => {
  const w = tinyWorld();
  const h = { pow: 0, score: 0 }, g = {};
  const out = freshOut();
  fireTouch(w, touch(POWERED, "fright", "classic"), h, g, out);
  assert.deepEqual(out.repelled, [g]);
  assert.equal(h.score, 150);
  fireTouch(w, touch(POWERED, "fright", "classic"), h, g, out);
  assert.deepEqual(out.repelled, [g], "a ghost is queued once");
  assert.equal(h.score, 150);
});

// the real path: killCheck -> ghostTouch fills the keys from the world; a
// spy around w.fire records what it fired and what the row returned
function spyTouches(w){
  const seen = [], fire = w.fire;
  w.fire = (event, a, b, ctx) => {
    const calls = fire(event, a, b, ctx);
    if (event === "collide" && b === "ghost")
      seen.push([ctx.subj.a.id, ctx.aState, ctx.bState, calls]);
    return calls;
  };
  return seen;
}

test("R12 in the world: unpowered hero + fright ghost passes, powered eats", () => {
  // hero 1's power frightens the ghosts; hero 0, unpowered, meets one
  const w = Core.createWorld({ seed: 4, nHeroes: 2 });
  w.start(); freezeGhosts(w);
  w.heroes[1].pow = 8000;
  ghostOnHero(w, 0);
  const seen = spyTouches(w);
  w.stepTick([0, 0]);
  assert.deepEqual(seen.find(r => r[0] === 0), [0, "plain", "fright", [["pass"]]]);
  assert.equal(w.heroes[0].alive, true);
  assert.ok(!w.ghosts[0].eaten);
  // a powered hero meets a frightened ghost: eatGhost
  const w2 = tinyWorld();
  w2.heroes[0].pow = 8000;
  ghostOnHero(w2);
  const seen2 = spyTouches(w2);
  w2.stepTick([0]);
  assert.deepEqual(seen2[0], [0, "powered", "fright", [["eatGhost", 150]]]);
  assert.equal(w2.ghosts[0].eaten, true);
});
