// numbers-world.test.mjs — the game reads its balance numbers from the world
// (src/config/numbers.js): createWorld merges worldOpts.numbers over the
// defaults into w.numbers, and the core, base rules and plugins read them
// there. No override = the game exactly as before (golden tests are the
// authority for that; here a default world and numbers:{} hash the same).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { DEFAULTS, NUMBERS } = await import("../src/config/numbers.js");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");

// a fixed bot input: turns now and then, a double press once in a while
const frame = t => [t % 97 === 0 ? 3 : t % 37 === 0 ? 1 : t % 53 === 0 ? 2 : 0];

function hashes(opts, n){
  const w = Core.createWorld(opts);
  w.start();
  const out = [];
  for (let t = 0; t < n; t++){ w.stepTick(frame(t)); out.push(w.tickHash()); }
  return out;
}

test("default world numbers are the defaults", () => {
  const w = Core.createWorldLive({ seed: 1 });
  assert.deepEqual({ ...w.numbers }, { ...DEFAULTS });
  assert.ok(Object.isFrozen(w.numbers));
});

test("numbers:{} plays exactly like no numbers", () => {
  assert.deepEqual(hashes({ seed: 1, numbers: {} }, 600), hashes({ seed: 1 }, 600));
  assert.deepEqual(hashes({ seed: 4, mode: "conquest", numbers: {} }, 600),
                   hashes({ seed: 4, mode: "conquest" }, 600));
});

// total distance the ghosts travel (per-tick Manhattan steps), heroes idle
function ghostTravel(numbers){
  const w = Core.createWorld({ seed: 3, ...(numbers ? { numbers } : {}) });
  w.start();
  for (const h of w.heroes) h.moving = false;
  let sum = 0;
  const last = new Map();
  for (let t = 0; t < 300; t++){
    w.stepTick([0]);
    w.ghosts.forEach((g, i) => {
      const p = last.get(i);
      if (p && !g.eaten) sum += Math.abs(g.x - p[0]) + Math.abs(g.y - p[1]);
      last.set(i, [g.x, g.y]);
    });
  }
  return sum;
}

// state machine Task 5: GSPD (‰ of the hero's pace) is gone; the ghost has its
// own pace in ms per cell, so "faster" is a smaller GHOST_PACE
test("GHOST_PACE override makes ghosts faster", () => {
  const def = ghostTravel(null), fast = ghostTravel({ GHOST_PACE: 350 });
  assert.ok(def > 0, "ghosts moved: " + def);
  assert.ok(fast > def, "GHOST_PACE 350 travel " + fast + " > default " + def);
});

function trackPow(h){   // highest value ever written to h.pow
  let pv = h.pow; const r = { max: 0 };
  Object.defineProperty(h, "pow", { configurable: true, enumerable: true,
    get(){ return pv; }, set(v){ if (v > r.max) r.max = v; pv = v; } });
  return r;
}

test("POW_MS override: tower energizer gives that power (conquest)", () => {
  const w = Core.createWorld({ seed: 1, mode: "conquest", numbers: { POW_MS: 2000 } });
  const t2 = w.layerState.towers.list[2].key, tx = (t2 / 1000) | 0, ty = t2 % 1000;
  w.start();
  const pt = trackPow(w.heroes[0]);
  w.setPos(0, tx, ty, w.DIRS.findIndex(v => w.cell(tx + v[0], ty + v[1])));
  w.stepTick([0]);
  assert.equal(w.layerState.towers.list[2].taken, true);
  assert.equal(pt.max, 2000);
});

test("POW_SHORT_MS override: random energizer in conquest", () => {
  const w = Core.createWorld({ seed: 1, mode: "conquest", numbers: { POW_SHORT_MS: 1500 } });
  const towers = w.layerState.towers.list.map(t => t.key);
  w.start();
  // put an energizer on a free reachable cell and step the hero onto it
  const k = [...w.dots][0];
  w.dots.delete(k); w.energ.add(k);
  assert.ok(towers.indexOf(k) < 0);
  const x = (k / 1000) | 0, y = k % 1000;
  const pt = trackPow(w.heroes[0]);
  w.setPos(0, x, y, w.DIRS.findIndex(v => w.cell(x + v[0], y + v[1])));
  w.stepTick([0]);
  assert.equal(w.energ.has(k), false);
  assert.equal(pt.max, 1500);
});

function ownedWorld(numbers){
  const G = Core.createWorld({ seed: 9, mode: "conquest", numbers }).cq.start.n0;
  const opts = { seed: 9, mode: "conquest", owned: true, nHeroes: SIEGE_SEATS,
                 ghosts: G, numbers };
  return { w: Core.createWorld(opts), opts };
}

test("NEED_PCT override sets the siege need; survives serialize/restore", () => {
  const { w, opts } = ownedWorld({ NEED_PCT: 50 });
  const dots = w.cq.start.dots.length;
  assert.equal(w.layerState.siege.need, Math.ceil(50 * dots / 100));
  assert.notEqual(w.layerState.siege.need, Math.ceil(75 * dots / 100));
  for (let i = 0; i < 20; i++) w.stepTick();
  const snap = w.serialize();
  const r = Core.createWorld(opts);
  r.restore(snap);
  assert.equal(r.numbers.NEED_PCT, 50);
  assert.equal(r.layerState.siege.need, Math.ceil(50 * dots / 100));
  assert.equal(r.serialize(), snap);
  assert.equal(r.tickHash(), w.tickHash());
});

test("bad numbers refuse the world", () => {
  for (const numbers of [{ FOO: 1 }, { GHOST_PACE: "604" }, { GHOST_PACE: 604.5 }, { NEED_PCT: -1 }, []])
    assert.throws(() => Core.createWorld({ seed: 1, numbers }), /^Error: numbers:/,
                  JSON.stringify(numbers));
});

test("coolTicks wins over COOLDOWN_TICKS", () => {
  const both = Core.createWorld({ seed: 1, mode: "conquest", coolTicks: 100,
                                  numbers: { COOLDOWN_TICKS: 900 } });
  assert.equal(both.cq.coolTicks, 100);
  const num = Core.createWorld({ seed: 1, mode: "conquest", numbers: { COOLDOWN_TICKS: 900 } });
  assert.equal(num.cq.coolTicks, 900);
});

function sctSeq(opts){
  const w = Core.createWorld({ seed: 2, ...opts });
  w.start();
  const out = [];
  for (let t = 0; t < 400; t++){ w.stepTick(frame(t)); out.push(w.sct ? 1 : 0); }
  return out.join("");
}

test("sctPeriod / sctWindow win over SCT_PERIOD / SCT_WINDOW", () => {
  const opt = sctSeq({ sctPeriod: 100, sctWindow: 30 });
  const both = sctSeq({ sctPeriod: 100, sctWindow: 30,
                        numbers: { SCT_PERIOD: 900, SCT_WINDOW: 500 } });
  const num = sctSeq({ numbers: { SCT_PERIOD: 100, SCT_WINDOW: 30 } });
  const def = sctSeq({});
  assert.equal(both, opt);
  assert.equal(num, opt, "the numbers alone drive the scatter too");
  assert.notEqual(def, opt);
});

// eat ghost 0 with a powered hero; return the rest it gets (the respawn wait)
function eatenRest(opts){
  const w = Core.createWorld({ seed: 1, ...opts });
  w.start();
  for (let t = 0; t < 60; t++) w.stepTick([0]);
  const g = w.ghosts[0], h = w.heroes[0];
  assert.ok(g && h.alive, "a ghost and a living hero");
  h.pow = 5000;
  g.x = h.x; g.y = h.y; g.rest = 0; g.eaten = false;
  let rest = -1;
  for (let i = 0; i < 3 && rest < 0; i++){
    w.stepTick([0]);
    if (g.eaten) rest = g.rest;
  }
  return rest;
}

test("respawnMs wins over RESPAWN_MS", () => {
  const opt = eatenRest({ respawnMs: 1234 });
  const both = eatenRest({ respawnMs: 1234, numbers: { RESPAWN_MS: 9000 } });
  const num = eatenRest({ numbers: { RESPAWN_MS: 9000 } });
  assert.ok(opt > 0 && opt <= 1234, "eaten with rest " + opt);
  assert.equal(both, opt);
  assert.ok(num > DEFAULTS.RESPAWN_MS && num <= 9000, "RESPAWN_MS alone: " + num);
});

// ---- every number reaches the game (no stale module copy left)

// keep hero 0 moving: when it stops, turn it to the first open way
function walker(w, t){
  const h = w.heroes[0];
  if (!h.alive || h.moving) return;
  const x = Math.round(h.x / w.SCALE), y = Math.round(h.y / w.SCALE);
  for (let k = 0; k < 4; k++){
    const d = (t + k) % 4, v = w.DIRS[d];
    if (w.cell(x + v[0], y + v[1])){ w.setPos(0, x, y, d); return; }
  }
}
function walkHashes(opts, n, each){
  const w = Core.createWorld({ seed: 1, ...opts });
  w.start();
  const out = [];
  for (let t = 0; t < n; t++){
    walker(w, t);
    if (each) each(w, t);
    w.stepTick([0]);
    out.push(w.tickHash());
  }
  return out.join(",");
}
const powered = w => { w.heroes[0].pow = 5000; };

test("GSPD_FRT and HPOW change a powered run", () => {
  const def = walkHashes({}, 400, powered);
  assert.notEqual(walkHashes({ numbers: { GSPD_FRT: 1500 } }, 400, powered), def);
  assert.notEqual(walkHashes({ numbers: { HPOW: 2000 } }, 400, powered), def);
});

test("GSPD_DOT, RECHARGE_TICKS and ENERG_MAX change the run", () => {
  // seed 2: in the seed 1 run no guard ever stands on a dot
  const def = walkHashes({ seed: 2 }, 600);
  assert.notEqual(walkHashes({ seed: 2, numbers: { GSPD_DOT: 900 } }, 600), def);
  // owner 2026-12-09: the default recharge (180 s) is past this run and the
  // default cap (2) is under the map's own energizers, so ENERG_MAX is
  // compared on a fast recharge with room under the cap
  const fast = { RECHARGE_TICKS: 100 };
  assert.notEqual(walkHashes({ numbers: { ...fast, ENERG_MAX: 0 } }, 600),
    walkHashes({ numbers: { ...fast, ENERG_MAX: 5 } }, 600));
  // maps are data: the map's energizers and the towers fill ENERG_MAX at the
  // start, so the run clears them at tick 0 (room for the recharge)
  const room = (w, t) => { if (t === 0) w.energ.clear(); };
  const cq = walkHashes({ mode: "conquest" }, 600, room);
  assert.notEqual(walkHashes({ mode: "conquest", numbers: { RECHARGE_TICKS: 100 } }, 600, room), cq);
});

test("CHASE_MC: a ghost 6..8 cells away chases only within reach", () => {
  // after 60 ticks put ghost 0 near the walking hero, freeze the others
  const near = (w, t) => {
    if (t !== 60) return;
    const h = w.heroes[0], hx = Math.round(h.x / w.SCALE), hy = Math.round(h.y / w.SCALE);
    let c = null;
    for (let r = 6; r < 9 && !c; r++)
      for (let dx = -r; dx <= r && !c; dx++)
        for (const sg of [1, -1]){
          const x = hx + dx, y = hy + sg * (r - Math.abs(dx));
          if (!c && w.cell(x, y) && w.reach.has(y * w.COLS + x)) c = [x, y];
        }
    w.ghostSet(0, c[0], c[1], w.DIRS.findIndex(v => w.cell(c[0] + v[0], c[1] + v[1])), 0);
    w.ghosts[0].eaten = false;
    for (let i = 1; i < w.ghosts.length; i++) w.ghosts[i].rest = 1e9;
    w.spawnQueue = [];
  };
  assert.notEqual(walkHashes({ numbers: { CHASE_MC: 1000 } }, 200, near),
                  walkHashes({}, 200, near));
});

test("KILL_MC: a ghost 400 mc away catches only with the default reach", () => {
  const caught = numbers => {
    const w = Core.createWorld({ seed: 1, numbers });
    w.start();
    for (let t = 0; t < 60; t++) w.stepTick([0]);
    const h = w.heroes[0], g = w.ghosts[0];
    g.x = h.x + 400; g.y = h.y; g.rest = 1e9; g.moving = true; g.eaten = false;
    w.stepTick([0]);
    return !h.alive;
  };
  assert.equal(caught({}), true);
  assert.equal(caught({ KILL_MC: 300 }), false);
});

// owned siege world, nobody in, ghosts frozen (as siege-towers/seats tests)
function siegeWorld(numbers){
  const { w } = ownedWorld(numbers);
  for (const h of w.heroes) h.alive = false;
  for (const g of w.ghosts) g.rest = 1e9;
  return w;
}
function visit(w, seat, key){
  const h = w.heroes[seat];
  const x = (key / 1000) | 0, y = key % 1000;
  h.alive = true; h.moving = true; h.x = x * w.SCALE; h.y = y * w.SCALE;
  const d = w.DIRS.findIndex(([dx, dy]) => w.cell(x + dx, y + dy));
  h.h = d; h.want = d;
  w.stepTick();
  return h;
}
const FOE = 3;

test("TOWER_BACK and DOT_BACK overrides in siege", () => {
  // a foreigner's tower power is the short window (owner 2026-12-09)
  const w = siegeWorld({ TOWER_BACK: 77, DOT_BACK: 55, POW_SHORT_MS: 3000 });
  const s = w.layerState.siege;
  const t0 = w.tick;
  const pt = trackPow(w.heroes[FOE]);
  visit(w, FOE, w.layerState.towers.list[1].key);
  assert.equal(s.towerBack[1], t0 + 77);
  assert.equal(pt.max, 3000);
  const w2 = siegeWorld({ DOT_BACK: 55 });
  const k = [...w2.dots][0];
  const t1 = w2.tick;
  visit(w2, FOE, k);
  const e = w2.layerState.siege.dotBack.find(q => q[0] === k);
  assert.ok(e, "the dot is queued");
  assert.equal(e[1], t1 + 55);
});

test("SHIELD_TICKS and AWAY_TICKS overrides in siege", () => {
  const w = siegeWorld({ SHIELD_TICKS: 7, AWAY_TICKS: 30 });
  const s = w.layerState.siege;
  w.applySys(FOE, { k: "in" });
  assert.equal(s.shield[FOE], w.tick + 7);
  const f = w.heroes[FOE];
  w.applySys(FOE, { k: "away" });
  assert.notEqual(s.away[FOE], -1, "away timer started");
  for (let t = 0; t < 30; t++) w.stepTick();
  assert.equal(f.alive, true, "still in before AWAY_TICKS");
  w.stepTick();
  assert.equal(f.alive, false, "out after AWAY_TICKS");
});

// ---- the speed caps are safe (final review, Minor 5)
// One substep moves a hero at most floor(5000/HERO_MIN=200)=25 mc, powered
// 25*HPOW/1000 (+1 from the carry) = 76 at HPOW 3000; a ghost at most
// floor(5000/GHOST_MIN=200)=25 mc times two factors (fright or onDot, then
// hunt or rush: 2000*2000/1000 = 4000 ‰) (+1) = 101. advance() stops on every
// cell centre (a step is never longer than the budget, < 1000), and killCheck
// runs every substep: a catch needs |gap| < KILL_MC >= 100, a window 199 mc
// wide, and a pair closes at most 76+101 = 177 mc per substep, so no pair can
// jump over it. (state machine Task 5: the paces are numbers now; their lower
// bound 200 keeps this sum under 199.)
const MAXSPD = { HERO_MIN: NUMBERS.HERO_MIN.min, GHOST_MIN: NUMBERS.GHOST_MIN.min,
                 GSPD_FRT: NUMBERS.GSPD_FRT.max, GSPD_DOT: NUMBERS.GSPD_DOT.max,
                 HUNT_GSPD: NUMBERS.HUNT_GSPD.max, RUSH_GSPD: NUMBERS.RUSH_GSPD.max,
                 HPOW: NUMBERS.HPOW.max, KILL_MC: NUMBERS.KILL_MC.min };
// a world past 4000 eaten dots runs at the floor pace (200), the fastest budget
const fastest = w => { w.dots0 = w.dots.size + 4000; };

test("a world at every speed max runs 600 ticks with a bot: on the grid, no phase error", () => {
  for (const fast of [false, true]) {
    const w = Core.createWorld({ seed: 1, numbers: MAXSPD });
    w.start();
    if (fast) fastest(w);
    for (let t = 0; t < 600 && w.state === "play"; t++) {
      walker(w, t);
      if (t % 200 === 0) w.heroes[0].pow = 5000;   // powered windows
      w.stepTick([0]);
      assert.equal(w.loopErr, "", "no phase error at tick " + t);
      for (const m of [...w.heroes, ...w.ghosts])
        assert.ok(m.x % 1000 === 0 || m.y % 1000 === 0,
                  "on a grid line at tick " + t + ": " + m.x + "," + m.y);
    }
    if (fast) assert.equal(w.ct, NUMBERS.HERO_MIN.min, "the fast run is at the floor pace");
  }
});

// a straight tube: hero at the west end, ghost at the east end; the dots
// sit in a sealed row (never eaten, so no win), no random energizers
const TUBE = ["##############################",
              "#............................#",
              "##############################",
              "#P--------------------------G#",
              "##############################"].join("\n");
function tube(extra, nHeroes) {
  const w = Core.createWorld({ seed: 1, layout: TUBE, nHeroes,
                               numbers: { ...MAXSPD, ENERG_MAX: 0, SCT_WINDOW: 0, ...extra } });
  w.start();
  fastest(w);
  return w;
}

test("speed max: a ghost head-on with a hero in a tube catches, never passes", () => {
  // every start gap: a too-fast ghost (budget > 2*KILL_MC per substep,
  // e.g. a ghost pace of 20) passes through from 6 of these 24 starts
  for (let gx = 5; gx <= 28; gx++) {
    const w = tube({}, 1);
    w.setPos(0, 1, 3, 1);          // east
    w.ghostSet(0, gx, 3, 3, 0);    // west
    for (let t = 0; t < 200 && w.heroes[0].alive; t++) {
      w.stepTick([0]);
      if (w.heroes[0].alive)
        assert.ok(w.heroes[0].x < w.ghosts[0].x,
                  "ghost from cell " + gx + ": the hero is still west of it at tick " + t);
    }
    assert.equal(w.heroes[0].alive, false, "the ghost from cell " + gx + " caught the hero");
    assert.equal(w.ct, NUMBERS.HERO_MIN.min);
  }
});

test("speed max: two powered heroes head-on in a tube never pass each other", () => {
  const w = tube({}, 2);
  w.setPos(0, 1, 3, 1);
  w.setPos(1, 28, 3, 3);
  w.ghostSet(0, 1, 1, 1, 1e9);     // the ghost waits in the sealed row
  const K = NUMBERS.KILL_MC.min;
  for (let t = 0; t < 100; t++) {
    w.heroes[0].pow = 5000; w.heroes[1].pow = 5000;
    w.stepTick([0, 0]);
    const [a, b] = w.heroes;
    assert.ok(a.alive && b.alive, "both alive at tick " + t);
    assert.ok(b.x - a.x >= K, "apart by at least KILL_MC at tick " + t + ": " + a.x + " " + b.x);
  }
  assert.equal(w.heroes[0].moving || w.heroes[1].moving, false, "they stopped face to face");
});
