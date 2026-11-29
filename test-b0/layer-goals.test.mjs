// layer-goals.test.mjs — state machine Task 11: how a run ends is the
// machine's `goals` layer, goals[state].world[check] (src/config/layers/
// goals.json, methods and checks in src/core/machine/goals.js). Two checks:
// world.dots (the hero's cell center, after eating: every dot gone) and
// world.death (after the collision pass's deaths, subject {cool}). The
// outcomes are exclusive states, never tried by list order: classicCleared /
// conquestCleared by the conquest run, attemptLost / exitWon / allCaught by
// "the attempt fails" and "a hero is done"; owned has no row (never ends).
// The towers' old hook winCheck is the plugin's goals row world.pending
// (untaken towers, summed); the base check goalsMet wants none pending.
// The methods win(key), over(key), cool(), conquered() write today's fields;
// the text stays a key (the lang files hold the English).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { BASE_TABLES } = await import("../src/config/layers/index.js");
const { HOOKS, loadPlugins } = await import("../src/core/plugins.js");
const { GOAL, MESSAGES } = await import("../src/core/machine/goals.js");
const towers = (await import("../src/plugins/towers/index.js")).default;
const EN = (await import("../src/lang/en.js")).default;

const goals = (w, check, subject = w) => w.machine.value("goals", "world", check, w, subject);
const towerList = (w) => w.layerState.towers.list;
const killAll = (w) => { for (const h of w.heroes) h.alive = false; };
// a world in play (start: ready -> play)
const play = (opts) => { const w = Core.createWorld(opts); w.start(); return w; };
const ends = (w) => ({ state: w.state, msg: w.msg, msgArgs: w.msgArgs });

test("goals: classic all dots → win classic.allDots", () => {
  const { "//": note, ...rows } = BASE_TABLES.goals;
  assert.equal(typeof note, "string");
  assert.deepEqual(rows, {
    classicCleared:  { world: { dots:  [["win", "classic.allDots"]] } },
    conquestCleared: { world: { dots:  [["win", "conquest.won"], ["conquered"]] } },
    attemptLost:     { world: { death: [["cool"]] } },
    exitWon:         { world: { death: [["win", "classic.exitWon"]] } },
    allCaught:       { world: { death: [["over", "classic.allCaught"]] } },
  });
  // the text keys the rows may name, each one in the lang file
  for (const k of [...MESSAGES, "attempt.failed"]) assert.equal(typeof EN[k], "string", k);
  const w = play({ seed: 7 });
  assert.equal(goals(w, "dots"), undefined, "dots left: no end");
  assert.equal(w.state, "play");
  w.dots = new Set();
  assert.equal(goals(w, "dots"), GOAL.end);
  assert.deepEqual(ends(w), { state: "win", msg: "classic.allDots", msgArgs: null });
  assert.equal(w.conquered, false, "classic conquers nothing");
  // in play: the hero eats the last dot, the world stops on win
  const p = play({ seed: 7 });
  p.spawnQueue = [];
  const h = p.heroes[0];
  const hx = Math.round(h.x / p.SCALE), hy = Math.round(h.y / p.SCALE);
  const d = p.DIRS.findIndex(v => p.cell(hx + v[0], hy + v[1]));
  p.dots = new Set([(hx + p.DIRS[d][0]) * 1000 + hy + p.DIRS[d][1]]);
  p.setPos(0, hx, hy, d);
  for (let t = 0; t < 40 && p.state === "play"; t++) p.stepTick();
  assert.deepEqual(ends(p), { state: "win", msg: "classic.allDots", msgArgs: null });
});

test("goals: conquest every plugin goal (+ conquest.needPct of the dots) → win conquest.won", () => {
  const w = play({ seed: 4, mode: "conquest" });
  w.out = [];
  w.dots = new Set();
  assert.equal(goals(w, "pending"), towerList(w).length, "every tower stands");
  assert.equal(goals(w, "dots"), undefined, "a tower standing is not a win");
  assert.equal(w.state, "play");
  for (const t of towerList(w).slice(1)) t.taken = true;
  assert.equal(goals(w, "pending"), 1);
  assert.equal(goals(w, "dots"), undefined, "one tower standing is not a win");
  towerList(w)[0].taken = true;
  assert.equal(goals(w, "pending"), 0);
  assert.equal(goals(w, "dots"), GOAL.end);
  assert.deepEqual(ends(w), { state: "win", msg: "conquest.won", msgArgs: null });
  assert.equal(w.conquered, true);
  assert.deepEqual(w.out, [{ k: "conquered" }]);
  // owner 2026-11-29 ("само знамената"): conquest.needPct 0 = every tower
  // taken is the win with the dots still there
  const d = play({ seed: 4, mode: "conquest" });
  for (const t of towerList(d)) t.taken = true;
  assert.ok(d.dots.size > 0);
  assert.equal(goals(d, "dots"), GOAL.end);
  assert.equal(d.msg, "conquest.won");
  // conquest.needPct 100: towers taken but a dot left is no win
  const a = play({ seed: 4, mode: "conquest", numbers: { CQ_NEED_PCT: 100 } });
  for (const t of towerList(a)) t.taken = true;
  assert.equal(goals(a, "dots"), undefined);
  a.dots = new Set();
  assert.equal(goals(a, "dots"), GOAL.end);
  // no plugin goal (no towers): every dot gone is the win
  const n = play({ seed: 4, mode: "conquest", plugins: [] });
  n.out = [];
  n.dots = new Set();
  assert.equal(goals(n, "pending"), undefined, "no plugin row");
  assert.equal(goals(n, "dots"), GOAL.end);
  assert.equal(n.msg, "conquest.won");
  assert.equal(n.conquered, true);
});

test("goals: no one alive + cool → cool with coolUntil", () => {
  const w = play({ seed: 4, mode: "conquest" });
  for (let t = 0; t < 5; t++) w.stepTick();
  assert.equal(goals(w, "death", { cool: true }), undefined, "someone alive: no end");
  assert.equal(w.state, "play");
  killAll(w);
  goals(w, "death", { cool: true });
  assert.deepEqual(ends(w), { state: "cool", msg: "attempt.failed", msgArgs: null });
  assert.equal(w.cq.coolUntil, w.tick + w.cq.coolTicks);
  // conquest: a death without the cool flag (hero vs hero) fails it too
  const b = play({ seed: 4, mode: "conquest" });
  killAll(b);
  goals(b, "death", { cool: false });
  assert.equal(b.state, "cool");
  assert.equal(b.cq.coolUntil, b.tick + b.cq.coolTicks);
  // classic: no cool; all caught is over, a hero done is the exit win
  const c = play({ seed: 7, nHeroes: 2 });
  killAll(c);
  goals(c, "death", { cool: false });
  assert.deepEqual(ends(c), { state: "over", msg: "classic.allCaught", msgArgs: null });
  const e = play({ seed: 7, nHeroes: 2 });
  killAll(e);
  e.heroes[1].done = true;
  goals(e, "death", { cool: false });
  assert.deepEqual(ends(e), { state: "win", msg: "classic.exitWon", msgArgs: null });
});

test("goals: owned mode never ends", () => {
  const G = Core.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0;
  const w = play({ seed: 9, mode: "conquest", owned: true, nHeroes: 4, ghosts: G });
  w.out = [];
  const before = ends(w);
  w.dots = new Set();
  assert.equal(goals(w, "pending"), 0, "every tower taken");
  assert.equal(goals(w, "dots"), undefined, "the empty maze wins nothing again");
  killAll(w);
  assert.equal(goals(w, "death", { cool: true }), undefined, "no cool, no end");
  assert.deepEqual(ends(w), before);
  assert.equal(w.state, "play");
  assert.equal(w.cq.coolUntil, -1);
  assert.deepEqual(w.out, []);
});

test("goals: winCheck hook gone", () => {
  assert.ok(!HOOKS.includes("winCheck"), "no such hook");
  assert.equal(towers.hooks.winCheck, undefined);
  const stray = { id: "stray", version: 1, hooks: { winCheck: () => true } };
  assert.throws(() => loadPlugins([stray]), /unknown hook winCheck/);
  // the towers' goal is a check and a row of their own
  assert.deepEqual(towers.tables.goals, { towersStand: { world: { pending: [["untakenTowers"]] } } });
  assert.equal(typeof towers.checks.hasTowers, "function");
  // a goals row naming an unknown text key does not load
  const bad = { id: "bad", version: 1, tables: { states: { badGoal: ["dotsGone"] },
    goals: { badGoal: { world: { dots: [["win", "no.such.key"]] } } } } };
  assert.throws(() => loadPlugins([bad]), /unknown argument no\.such\.key/);
});
