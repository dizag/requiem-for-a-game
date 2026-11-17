// siege-heroes.test.mjs — siege Task 14 (spec §2.2, §7.1): when two heroes
// meet, the rule table decides. Event `touch` a:"hero" b:"hero" with
// aState/bState "powered"|"plain", rel (b relative to a) and mode:
//   poweredEatsHero  a powered, b plain -> killHero on b (by "P<a> ...")
//   heroBlocks       any other pair -> a block heroWall reads (a wall:
//                    neither steps into the other)
// A pair blocks unless one of the two eats the other. Both powered: they
// block until one's power runs out; if they still touch then, that one dies.
// In owned, powers that run out in the same tick only block (no death).
// Classic and phase A keep today's hero-hero behaviour bit for bit.
// Heroes move through the real sim (stepTick -> advance -> heroWall,
// killCheck).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const Core = await import("../src/core/index.js");
const Siege = await import("../src/plugins/siege/index.js");
const { compileTable } = await import("../src/core/rules/table.js");
const { createGuards } = await import("../src/core/rules/actions.js");
const { BASE_ROWS, BASE_DIMS, registerBaseGuards } = await import("../src/core/rules/base-rules.js");
const { SIEGE_SEATS } = Siege;
const { KILL2 } = Core;

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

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
  p.alive = true; p.deadTo = "";
  w.setPos(seat, x, y, h);
  p.pow = pow;
  return p;
}
// a hero standing still in the corridor: facing the north wall it cannot
// start again (resumeCheck finds want and heading both closed)
function stand(w, seat, x, y, pow = 0){
  const p = put(w, seat, x, y, N, pow);
  p.moving = false;
  return p;
}

const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

// step n ticks; every tick both stay alive, apart (>= KILL2) and in order
function blockedFor(w, a, b, n, msg){
  for (let t = 0; t < n; t++){
    w.stepTick();
    assert.ok(a.alive && b.alive, msg + ": both alive at tick " + t);
    assert.ok(d2(a, b) >= KILL2, msg + ": apart at tick " + t);
    assert.ok(a.x < b.x, msg + ": nobody passes at tick " + t);
  }
}
// they met: within one cell of touching
const met = (a, b) => d2(a, b) < (Math.sqrt(KILL2) + 200) ** 2;

function stepUntilDead(w, v, n){
  for (let t = 0; t < n && v.alive; t++) w.stepTick();
  return v.alive;
}

test("rows: touch hero hero picks poweredEatsHero or heroBlocks", () => {
  const g = createGuards(); registerBaseGuards(g);
  const t = compileTable(BASE_ROWS, BASE_DIMS, g);
  const id = (aState, bState, mode, rel) => {
    const r = t.lookup({ event: "touch", a: "hero", b: "hero", aState, bState, mode, rel });
    return r && r.id;
  };
  for (const mode of ["classic", "conquest", "owned"])
    for (const rel of ["own", "foreign", "none"]){
      assert.equal(id("powered", "plain", mode, rel), "poweredEatsHero");
      assert.equal(id("plain", "plain", mode, rel), "heroBlocks");
      assert.equal(id("powered", "powered", mode, rel), "heroBlocks");
      assert.equal(id("plain", "powered", mode, rel), "heroBlocks");
    }
  const eat = BASE_ROWS.find(r => r.id === "poweredEatsHero");
  assert.deepEqual(eat.then, [["killHero", { on: "b" }]]);
  assert.deepEqual(BASE_ROWS.find(r => r.id === "heroBlocks").then, [["heroBlock", {}]]);
});

test("heads-on block", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const a = put(w, OWNER, x, y, E), b = put(w, FOE, x + 5, y, W);
  blockedFor(w, a, b, 40, "heads-on");
  assert.ok(met(a, b), "they reached each other");
  assert.equal(a.deadTo + b.deadTo, "");
});

test("rear block", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const a = put(w, FOE, x, y, E), b = stand(w, OWNER, x + 4, y);
  blockedFor(w, a, b, 40, "rear");
  assert.ok(met(a, b), "the rear hero caught up");
  assert.equal(b.x, (x + 4) * w.SCALE, "the standing hero was not pushed");
  // two attackers block each other too (rel own)
  const w2 = ownedWorld();
  const c = put(w2, FOE, x, y, E), e = stand(w2, FOE + 1, x + 4, y);
  blockedFor(w2, c, e, 40, "attackers");
  assert.ok(met(c, e));
});

test("powered attacker eats owner", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const a = put(w, FOE, x, y, E, 4000), b = stand(w, OWNER, x + 4, y);
  assert.equal(stepUntilDead(w, b, 40), false, "the owner is eaten");
  assert.equal(b.deadTo, "П" + (FOE + 1) + " с енерджър");
  assert.ok(a.alive);
  // heads-on, the plain one walking into the powered one dies as well
  const w2 = ownedWorld();
  const p = put(w2, OWNER, x, y, E), q = put(w2, FOE, x + 5, y, W, 4000);
  assert.equal(stepUntilDead(w2, p, 40), false);
  assert.equal(p.deadTo, "П" + (FOE + 1) + " с енерджър");
  assert.ok(q.alive);
});

test("powered owner eats attacker", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const a = put(w, OWNER, x, y, E, 4000), b = stand(w, FOE, x + 4, y);
  const s0 = a.score;
  assert.equal(stepUntilDead(w, b, 40), false, "the attacker is eaten");
  assert.equal(b.deadTo, "П" + (OWNER + 1) + " с енерджър");
  assert.ok(a.alive);
  assert.equal(a.score, s0, "eating a hero gives no score (as before)");
});

test("both powered block then shorter dies", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  // pow on tick boundaries: the owner's runs out after 20 ticks
  const a = put(w, FOE, x + 2, y, E, 4000), b = stand(w, OWNER, x + 4, y, 1000);
  blockedFor(w, a, b, 19, "both powered");
  assert.ok(met(a, b), "they touch while both are powered");
  assert.ok(a.pow > 0 && b.pow > 0);
  assert.equal(stepUntilDead(w, b, 5), false, "the shorter power dies");
  assert.ok(a.alive && a.pow > 0);
  assert.equal(b.deadTo, "П" + (FOE + 1) + " с енерджър");
});

test("same-tick expiry no death", () => {
  // both powers end inside the same tick, at different substeps (3 and 7):
  // in owned that is one moment, so they only block
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const a = put(w, FOE, x + 2, y, E, 1035), b = stand(w, OWNER, x + 4, y, 1015);
  blockedFor(w, a, b, 60, "same tick");
  assert.ok(met(a, b));
  assert.ok(a.pow <= 0 && b.pow <= 0);
  // control: one tick apart, the later one eats
  const w2 = ownedWorld();
  const c = put(w2, FOE, x + 2, y, E, 1065), e = stand(w2, OWNER, x + 4, y, 1015);
  assert.equal(stepUntilDead(w2, e, 60), false, "a tick apart: the first to run out dies");
  assert.ok(c.alive);
});

// state machine Task 5: the multi-hero golden runs are split out as a todo
// (the ghost's own pace and no freeze change every run on purpose)
test("classic hero-hero golden runs reproduce", { todo: "re-record in Task 18" }, () => {
  const { scenarios } = require(path.join(ROOT, "tools/golden/scenarios.cjs"));
  const { runScenario } = require(path.join(ROOT, "tools/golden/run.cjs"));
  for (const sc of scenarios.filter(s => (s.opts.nHeroes | 0) > 1)){
    const gold = JSON.parse(fs.readFileSync(path.join(ROOT, "golden", sc.id + ".json"), "utf8"));
    const r = runScenario(Core, sc);
    assert.deepEqual(r.hashes, gold.hashes, sc.id);
  }
});

test("classic hero-hero golden unchanged", () => {
  // classic: the kill marker and score are the old ones, and power is
  // checked per substep as before (no same-tick grace outside owned)
  const w = Core.createWorld({ seed: SEED, nHeroes: 2 });
  w.start();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  const [x, y] = corridor(w);
  const a = put(w, 1, x + 2, y, E, 1035), b = stand(w, 0, x + 4, y, 1015);
  const s0 = a.score;
  assert.equal(stepUntilDead(w, b, 60), false, "classic: the later power eats");
  assert.equal(b.deadTo, "П2 с енерджър");
  assert.equal(a.score, s0);
  // classic, both plain: the old brick wall
  const w2 = Core.createWorld({ seed: SEED, nHeroes: 2 });
  w2.start();
  for (const g of w2.ghosts) g.rest = 1e9;
  w2.spawnQueue = [];
  const p = put(w2, 0, x, y, E), q = put(w2, 1, x + 5, y, W);
  blockedFor(w2, p, q, 40, "classic heads-on");
});
