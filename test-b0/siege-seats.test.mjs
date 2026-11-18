// siege-seats.test.mjs — siege Task 16 (spec §7.1 "Смърт или излизане на
// нападател", "Къде влиза нападателят"; net §6.7 away / deadMs). In an owned
// maze the seat events are the siege plugin's:
//   in    the hero comes in at its start spot (or the nearest free cell),
//         pow 0, eaten 0, shielded until tick + SHIELD_TICKS: a shielded
//         hero is not eaten (ghost, powered hero) and blocks nobody
//   out   death: alive false; an attacker's counter 0 and flags -1; the
//         owner's flags stay. {k:"exit"} goes through "out": leaving = death
//   away  the hero stays in, alive, and can be eaten; still away after
//         AWAY_TICKS (deadMs, 15 s) = the same death
//   back  nothing changes: the hero goes on from where it is
// out/back apply to every seat; away/deadMs to every seat while an attack
// is on (an alive foreign hero when away starts), else the owner's away is
// the core's default. in applies to an attacker, and to the owner only with
// its re-enter marker (set when eaten or dead by deadMs; the relay's tick-0
// out+in for a never-eaten owner keeps the core's default). The owner's flags
// are never touched by entry or death.
// Heroes and ghosts move through the real sim (stepTick, killCheck).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("test:gen9-50x70"); // the siege setups: the old seed-9 maze as a map
const Siege = await import("../src/plugins/siege/index.js");
const { SIEGE_SEATS, SHIELD_TICKS, AWAY_TICKS } = Siege;
const { KILL2 } = Core;

const SEED = 9;
const OWNER = 0, FOE = 3, OTHER = 5;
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
// least `len` cells long, away from the ghosts, the towers and the start
function corridor(w, len = 7){
  const far = (x, y) => w.ghosts.every(g =>
    Math.abs(g.x / w.SCALE - x) + Math.abs(g.y / w.SCALE - y) > 6) &&
    w.heroes.every(h => Math.abs(h.x / w.SCALE - x) + Math.abs(h.y / w.SCALE - y) > 6);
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
// a seat comes in, then is moved to (x, y) standing; its shield is kept
function enterAt(w, seat, x, y){
  w.applySys(seat, { k: "in" });
  return stand(w, seat, x, y);
}
// a standing crowd freezes the ghosts (no killCheck either): someone walks
// off east; step() turns it round whenever a wall stops it
function mover(w, x, y){ return put(w, OTHER, x + 6, y, E); }
function step(w){
  const m = w.heroes[OTHER];
  if (m.alive && !m.moving) m.want = (m.h + 2) % 4;
  w.stepTick();
}
// ghost 0 onto (x, y), standing
function ghostOn(w, x, y){
  w.ghostSet(0, x, y, E, 1e9);
  return w.ghosts[0];
}

const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const s = w => w.layerState.siege;
// the attacker holds two flags and has eaten 9
function holds(w, seat){
  s(w).flags = [seat, OWNER, seat, OWNER];
  s(w).eaten[seat] = 9;
}
const dropped = [-1, OWNER, -1, OWNER];

test("entry at start with shield", () => {
  const w = ownedWorld();
  const start = [w.heroes[FOE].x, w.heroes[FOE].y];
  const [cx, cy] = corridor(w);
  // the hero was elsewhere with power and a counter
  put(w, FOE, cx, cy, E, 5000);
  w.heroes[FOE].alive = false;
  s(w).eaten[FOE] = 4;
  for (let t = 0; t < 3; t++) w.stepTick();
  w.applySys(FOE, { k: "in" });
  const h = w.heroes[FOE];
  assert.deepEqual([h.x, h.y], start, "in at the start spot");
  assert.equal(h.alive, true);
  assert.equal(h.moving, false);
  assert.equal(h.pow, 0);
  assert.equal(s(w).eaten[FOE], 0);
  assert.equal(s(w).shield[FOE], w.tick + SHIELD_TICKS);
  assert.equal(s(w).away[FOE], -1);

  // the start spot taken: the nearest free cell, one step away
  const w2 = ownedWorld();
  const st2 = [w2.heroes[FOE].x, w2.heroes[FOE].y];
  const sitter = w2.heroes[OTHER];
  sitter.alive = true; sitter.x = st2[0]; sitter.y = st2[1];
  w2.applySys(FOE, { k: "in" });
  const h2 = w2.heroes[FOE];
  assert.equal(Math.abs(h2.x - st2[0]) + Math.abs(h2.y - st2[1]), w2.SCALE, "one cell off");
  assert.ok(d2(h2, sitter) >= KILL2, "free of the sitter");
  // the same on every machine
  const w3 = ownedWorld();
  const s3 = w3.heroes[OTHER];
  s3.alive = true; s3.x = st2[0]; s3.y = st2[1];
  w3.applySys(FOE, { k: "in" });
  assert.equal(w3.wireHash(), w2.wireHash());

  // shielded: a normal ghost on it does not kill
  const w4 = ownedWorld();
  const [x4, y4] = corridor(w4);
  const f4 = enterAt(w4, FOE, x4, y4);
  ghostOn(w4, x4, y4);
  mover(w4, x4, y4);
  for (let t = 0; t < 10; t++) step(w4);
  assert.equal(f4.alive, true, "a shielded hero is not eaten by a ghost");

  // shielded: a powered owner walks through it, eating nothing
  const w5 = ownedWorld();
  const [x5, y5] = corridor(w5);
  const f5 = enterAt(w5, FOE, x5 + 2, y5);
  const o5 = put(w5, OWNER, x5, y5, E, 8000);
  let passed = false;
  for (let t = 0; t < SHIELD_TICKS - 5 && !passed; t++){
    w5.stepTick();
    assert.equal(f5.alive, true, "a shielded hero is not eaten by the owner");
    passed = o5.x > f5.x;
  }
  assert.ok(passed, "a shielded hero does not block");
  assert.equal(o5.alive, true);
});

test("shield ends after SHIELD_TICKS", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const f = enterAt(w, FOE, x, y);
  const t0 = w.tick;
  ghostOn(w, x, y);
  mover(w, x, y);
  for (let t = 0; t < SHIELD_TICKS; t++){
    step(w);
    assert.equal(f.alive, true, "shielded at tick " + (t0 + t));
  }
  step(w);
  assert.equal(f.alive, false, "eaten the first tick after the shield");
  assert.equal(w.tick, t0 + SHIELD_TICKS + 1);
});

test("death clears counter and flags to -1", () => {
  // eaten by a ghost
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const f = stand(w, FOE, x, y);
  holds(w, FOE);
  ghostOn(w, x, y);
  mover(w, x, y);
  w.stepTick();
  assert.equal(f.alive, false);
  assert.equal(s(w).eaten[FOE], 0);
  assert.deepEqual(s(w).flags, dropped);
  // eaten by the powered owner
  const w2 = ownedWorld();
  const [x2, y2] = corridor(w2);
  const f2 = stand(w2, FOE, x2 + 3, y2);
  put(w2, OWNER, x2, y2, E, 8000);
  holds(w2, FOE);
  for (let t = 0; t < 30 && f2.alive; t++) w2.stepTick();
  assert.equal(f2.alive, false);
  assert.equal(s(w2).eaten[FOE], 0);
  assert.deepEqual(s(w2).flags, dropped);
  // out from the net
  const w3 = ownedWorld();
  const f3 = stand(w3, FOE, x, y);
  holds(w3, FOE);
  w3.applySys(FOE, { k: "out" });
  assert.equal(f3.alive, false);
  assert.equal(f3.moving, false);
  assert.equal(s(w3).eaten[FOE], 0);
  assert.deepEqual(s(w3).flags, dropped);
});

test("exit counts as death", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const f = stand(w, FOE, x, y);
  holds(w, FOE);
  assert.equal(w.applyCmd(FOE, { k: "exit" }), true);
  assert.equal(f.alive, false);
  assert.equal(s(w).eaten[FOE], 0);
  assert.deepEqual(s(w).flags, dropped);
  // the relay's later out changes nothing
  const h = w.wireHash();
  w.applySys(FOE, { k: "out" });
  assert.equal(w.wireHash(), h);
});

test("owner eaten keeps flags", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const o = stand(w, OWNER, x + 3, y);
  put(w, FOE, x, y, E, 8000);
  s(w).flags = [OWNER, FOE, OWNER, -1];
  for (let t = 0; t < 30 && o.alive; t++) w.stepTick();
  assert.equal(o.alive, false, "the owner is eaten");
  assert.deepEqual(s(w).flags, [OWNER, FOE, OWNER, -1]);
  // the owner's out keeps them too
  const w2 = ownedWorld();
  stand(w2, OWNER, x, y);
  s(w2).flags = [OWNER, FOE, OWNER, -1];
  w2.applySys(OWNER, { k: "out" });
  assert.equal(w2.heroes[OWNER].alive, false);
  assert.deepEqual(s(w2).flags, [OWNER, FOE, OWNER, -1]);
});

test("away hero can be eaten", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const f = stand(w, FOE, x, y);
  holds(w, FOE);
  w.applySys(FOE, { k: "away" });
  assert.equal(f.alive, true, "away stays in the maze");
  assert.equal(s(w).eaten[FOE], 9);
  assert.equal(s(w).away[FOE], w.tick);
  ghostOn(w, x, y);
  mover(w, x, y);
  w.stepTick();
  assert.equal(f.alive, false, "eaten while away");
  assert.equal(s(w).eaten[FOE], 0);
  assert.deepEqual(s(w).flags, dropped);
  assert.equal(s(w).away[FOE], -1);
  // coming back does not bring it back to life
  w.applySys(FOE, { k: "back" });
  assert.equal(f.alive, false);
});

test("back resumes in place", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const f = stand(w, FOE, x, y, 3000);
  holds(w, FOE);
  mover(w, x, y);
  w.applySys(FOE, { k: "away" });
  for (let t = 0; t < 20; t++) w.stepTick();
  const at = [f.x, f.y, f.pow];
  w.applySys(FOE, { k: "back" });
  assert.deepEqual([f.x, f.y, f.pow], at);
  assert.equal(f.alive, true);
  assert.equal(s(w).eaten[FOE], 9);
  assert.deepEqual(s(w).flags, [FOE, OWNER, FOE, OWNER]);
  assert.equal(s(w).away[FOE], -1);
});

test("away past deadMs is death", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const f = stand(w, FOE, x, y);
  holds(w, FOE);
  mover(w, x, y);
  w.applySys(FOE, { k: "away" });
  for (let t = 0; t < AWAY_TICKS; t++){
    w.stepTick();
    assert.equal(f.alive, true, "still in at step " + t);
  }
  w.stepTick();
  assert.equal(f.alive, false, "out after deadMs");
  assert.equal(s(w).eaten[FOE], 0);
  assert.deepEqual(s(w).flags, dropped);
  assert.equal(s(w).away[FOE], -1);
  // back before deadMs: the timer is gone
  const w2 = ownedWorld();
  const f2 = stand(w2, FOE, x, y);
  mover(w2, x, y);
  w2.applySys(FOE, { k: "away" });
  for (let t = 0; t < AWAY_TICKS - 1; t++) w2.stepTick();
  w2.applySys(FOE, { k: "back" });
  for (let t = 0; t < 5; t++) w2.stepTick();
  assert.equal(f2.alive, true);
  // the away tick is in the snapshot and the wire hash
  const w3 = ownedWorld();
  stand(w3, FOE, x, y);
  const h = w3.wireHash();
  w3.applySys(FOE, { k: "away" });
  assert.notEqual(w3.wireHash(), h);
  const r = ownedWorld();
  r.restore(w3.serialize());
  assert.equal(r.layerState.siege.away[FOE], w3.layerState.siege.away[FOE]);
});

test("owner in keeps the default unless eaten; owner away/back are the siege's", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const o = stand(w, OWNER, x, y, 3000);
  stand(w, FOE, x + 4, y);                        // an attack is on
  const at = [o.x, o.y, o.pow];
  w.applySys(OWNER, { k: "in" });                 // the relay's tick-0 in
  assert.deepEqual([o.x, o.y, o.pow, o.alive], [...at, true], "in where it stands");
  assert.equal(s(w).shield[OWNER], 0, "no shield for an alive owner");
  w.applySys(OWNER, { k: "away" });
  assert.equal(o.alive, true, "away: stays in the maze");
  assert.equal(s(w).away[OWNER], w.tick);
  w.applySys(OWNER, { k: "back" });
  assert.equal(o.alive, true, "back: goes on");
  assert.deepEqual([o.x, o.y, o.pow], at, "back: in place");
  assert.equal(s(w).away[OWNER], -1);
  // the relay's reference replay: out then in at tick 0 for the owner
  w.applySys(OWNER, { k: "out" });
  w.applySys(OWNER, { k: "in" });
  assert.deepEqual([o.x, o.y, o.pow, o.alive], [...at, true], "out+in: where it stood");
  assert.equal(s(w).shield[OWNER], 0, "out+in: no shield");
  // a stale deadTo (a snapshot from older code) does not make it an entry
  o.deadTo = "g0";
  w.applySys(OWNER, { k: "out" });
  w.applySys(OWNER, { k: "in" });
  assert.deepEqual([o.x, o.y, o.pow, o.alive], [...at, true], "stale deadTo: where it stood");
  assert.equal(s(w).shield[OWNER], 0, "stale deadTo: no shield");
  assert.equal(s(w).reenter[OWNER], 0);
});

test("owner alone: away is the core's default (no attack, no deadMs)", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const o = stand(w, OWNER, x, y);
  w.applySys(OWNER, { k: "away" });
  assert.equal(o.alive, false, "off the scene");
  assert.equal(s(w).away[OWNER], -1, "no deadMs timer");
  for (let t = 0; t < AWAY_TICKS + 5; t++) w.stepTick();
  assert.equal(s(w).reenter[OWNER], 0, "not dead by deadMs");
  w.applySys(OWNER, { k: "back" });
  assert.equal(o.alive, true, "back on");
  assert.deepEqual([o.x, o.y], [x * w.SCALE, y * w.SCALE], "where it was");
  assert.equal(s(w).shield[OWNER], 0);
});

test("attack on is decided when away starts", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const o = stand(w, OWNER, x, y);
  const m = mover(w, x, y);                       // the attack
  w.applySys(OWNER, { k: "away" });
  assert.equal(s(w).away[OWNER], w.tick, "the siege's away");
  for (let t = 0; t < 10; t++) step(w);
  w.applySys(OTHER, { k: "out" });                // the attacker leaves
  assert.equal(m.alive, false);
  for (let t = 10; t < AWAY_TICKS; t++){
    w.stepTick();
    assert.equal(o.alive, true, "still in at step " + t);
  }
  w.stepTick();
  assert.equal(o.alive, false, "deadMs still runs");
});

test("owner away can be eaten, flags kept", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const o = stand(w, OWNER, x + 3, y);
  s(w).flags = [OWNER, FOE, OWNER, -1];
  put(w, FOE, x, y, E, 8000);                     // the owner's ghosts spare it
  w.applySys(OWNER, { k: "away" });               // the attack is on
  for (let t = 0; t < 30 && o.alive; t++) w.stepTick();
  assert.equal(o.alive, false, "eaten while away");
  assert.equal(s(w).away[OWNER], -1);
  assert.deepEqual(s(w).flags, [OWNER, FOE, OWNER, -1]);
  w.applySys(OWNER, { k: "back" });
  assert.equal(o.alive, false, "back does not revive");
});

test("owner away past deadMs dies, flags kept, re-enters", () => {
  const w = ownedWorld();
  const start = [w.heroes[OWNER].x, w.heroes[OWNER].y];
  const [x, y] = corridor(w);
  const o = stand(w, OWNER, x, y);
  s(w).flags = [OWNER, FOE, OWNER, -1];
  mover(w, x, y);
  w.applySys(OWNER, { k: "away" });
  for (let t = 0; t < AWAY_TICKS; t++){
    w.stepTick();
    assert.equal(o.alive, true, "still in at step " + t);
  }
  w.stepTick();
  assert.equal(o.alive, false, "out after deadMs");
  assert.equal(s(w).away[OWNER], -1);
  assert.deepEqual(s(w).flags, [OWNER, FOE, OWNER, -1]);
  assert.equal(s(w).reenter[OWNER], 1, "may re-enter");
  w.applySys(OWNER, { k: "back" });
  assert.equal(o.alive, false, "back does not revive");
  w.applySys(OWNER, { k: "in" });
  assert.equal(o.alive, true);
  assert.deepEqual([o.x, o.y], start, "in at the entry spot");
  assert.equal(s(w).shield[OWNER], w.tick + SHIELD_TICKS);
  assert.equal(s(w).reenter[OWNER], 0, "entry clears the marker");
  assert.deepEqual(s(w).flags, [OWNER, FOE, OWNER, -1]);
});

test("eaten owner comes in at the entry spot with a shield", () => {
  const w = ownedWorld();
  const start = [w.heroes[OWNER].x, w.heroes[OWNER].y];
  const [x, y] = corridor(w);
  const o = stand(w, OWNER, x + 3, y);
  put(w, FOE, x, y, E, 8000);
  s(w).flags = [OWNER, FOE, OWNER, -1];
  for (let t = 0; t < 30 && o.alive; t++) w.stepTick();
  assert.equal(o.alive, false, "the owner is eaten");
  assert.equal(s(w).reenter[OWNER], 1, "eaten: may re-enter");
  o.want = 2; o.inWall = 3; o.rest = 4; o.lastTurnDir = 1; o.h = W;
  w.applySys(OWNER, { k: "in" });
  assert.deepEqual([o.x, o.y], start, "in at the start spot");
  assert.equal(o.alive, true);
  assert.equal(o.moving, false);
  assert.equal(o.pow, 0);
  assert.equal(s(w).shield[OWNER], w.tick + SHIELD_TICKS);
  assert.deepEqual([o.h, o.want, o.inWall, o.rest, o.lastTurnDir], [0, 0, 0, 0, -1],
    "per-life fields as a new hero");
  assert.deepEqual(s(w).flags, [OWNER, FOE, OWNER, -1], "flags untouched by entry");
});

test("attacker entry resets the per-life fields", () => {
  const w = ownedWorld();
  const f = w.heroes[FOE];
  f.want = 2; f.inWall = 3; f.rest = 4; f.lastTurnDir = 1; f.h = W;
  w.applySys(FOE, { k: "in" });
  assert.deepEqual([f.h, f.want, f.inWall, f.rest, f.lastTurnDir], [0, 0, 0, 0, -1]);
});

test("classic and phase A keep the default seat events", () => {
  for (const mode of ["classic", "conquest"]){
    const a = Core.createWorld({ seed: SEED, mode, nHeroes: 3 });
    a.heroes[1].x += 3000;
    a.applySys(1, { k: "out" });
    a.applySys(1, { k: "in" });
    assert.equal(a.heroes[1].alive, true, mode);
    assert.equal(a.heroes[1].x, Core.createWorld({ seed: SEED, mode, nHeroes: 3 }).heroes[1].x + 3000,
      mode + ": in where it stood");
  }
});
