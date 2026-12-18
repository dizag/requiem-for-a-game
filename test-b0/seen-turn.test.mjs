// seen-turn.test.mjs — the turn where the player saw the hero (owner
// 2026-12-18: on a slow Mac a press made while the hero was drawn at a
// junction never turned). The press goes out with the junction it saw
// (src/app/seen-cell.js from src/app/seen-track.js, packed by
// src/core/input-code.js); the core turns there (controllers/seen-turn.js)
// if the hero ran past it by at most hero.seenTurn. Here the whole path:
// the hero drawn `lag` ticks behind the newest tick, the code landing
// D + 1 ticks after the press, at the base pace and the top pace.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Core from "./fixtures/core.mjs";
import { intentOf, seenOf, withSeen, SEEN_BASE } from "../src/core/input-code.js";
import { seenCell } from "../src/app/seen-cell.js";
import { createSeenTrack } from "../src/app/seen-track.js";
import { D } from "../src/adapters/net-relay/lockstep-consts.js";

const SCALE = 1000, N = 0, E = 1, LEFT = 1;

function world(numbers){
  const w = Core.createWorld({ seed: 7, ghosts: 0, ...(numbers ? { numbers } : {}) });
  w.start();
  return w;
}
const open = (w) => (x, y) => w.canEnter("hero", x, y);
// an east run: 3 cells before junction c, open north at c, then 4 open cells
// east with the north closed (no other turn on the way). south: the same
// with south for north, and that side closed at c too (the blocked side)
function findJunction(w, south = false){
  const ok = open(w), sy = south ? 1 : -1;
  for (let y = 1; y < w.ROWS - 1; y++) for (let x = 4; x < w.COLS - 5; x++){
    let run = south ? !ok(x, y + 1) : ok(x, y - 1);
    for (let i = -3; i <= 4 && run; i++) run = ok(x + i, y);
    for (let i = -3; i <= 4 && run; i++) run = i === 0 || !ok(x + i, y + sy);
    if (run) return [x, y];
  }
  throw new Error("no long junction on the map");
}

// the hero runs east toward the junction; the player presses left while the
// hero is DRAWN `drawnOff` mc from the junction's centre (minus = before it),
// the drawing `lag` ticks behind the newest tick; the code runs D + 1 ticks
// after the press. seen: false = the old code without the junction.
function play({ pace, lag, drawnOff = 0, seen = true, side = LEFT, junction }){
  const w = world(pace ? { HERO_PACE: pace } : undefined);
  const [cx, cy] = junction || findJunction(w, side !== LEFT);
  w.setPos(0, cx - 3, cy, E);
  const track = createSeenTrack();
  const step = (code) => { w.beginTick(); w.stepTick([code]); track.note(w.tick, w.heroes[0]); };
  track.note(w.tick, w.heroes[0]);
  // the drawn tick: the first whose hero is at or past cx + drawnOff
  while (w.heroes[0].x < cx * SCALE + drawnOff) step(0);
  const drawn = w.tick;
  for (let i = 0; i < lag; i++) step(0);             // the newest tick, when the key goes down
  const d = (E + 4 - side) % 4;
  const cell = seen ? seenCell(track.at(drawn), d, open(w), w.numbers.EARLY_TURN_MC, w.numbers.LATE_TURN_MC) : null;
  const code = withSeen(side === LEFT ? 1 : 2, cell, w.COLS);
  for (let i = 0; i < D + 1; i++) step(0);           // the code lands D + 1 ticks later
  const pastAtExec = w.heroes[0].x - cx * SCALE;
  step(code);
  return { w, h: w.heroes[0], cx, cy, cell, pastAtExec };
}

for (const pace of [333, 212]){
  for (let lag = 1; lag <= 7; lag++){
    test(`pace ${pace}, drawn ${lag} ticks behind: a press at the drawn junction turns there`, () => {
      const { h, cx, cell, pastAtExec } = play({ pace, lag });
      assert.ok(cell, "the press carries the junction");
      assert.ok(pastAtExec > 0, "the hero had run past it when the code ran");
      assert.equal(h.h, N, "heads north");
      assert.equal(h.x, cx * SCALE, "on the junction's column");
    });
    test(`pace ${pace}, drawn ${lag} ticks behind: a press drawn just before the junction turns there`, () => {
      const { h, cx } = play({ pace, lag, drawnOff: -400 });
      assert.equal(h.h, N);
      assert.equal(h.x, cx * SCALE);
    });
  }
}

test("the bug it fixes: the old code (no junction) at the top pace misses the turn", () => {
  const { h, pastAtExec } = play({ pace: 212, lag: 5, seen: false });
  assert.ok(pastAtExec > 750, "the hero is past the late turn's window");
  assert.equal(h.h, E, "still heads east");
});

test("the turn keeps the distance: as far up the side passage as it ran past", () => {
  const { h, cy, pastAtExec, w } = play({ pace: 333, lag: 4 });
  const tickMc = 150;                                  // 333 ms a cell: 15 mc a substep
  assert.equal(h.y, cy * SCALE - pastAtExec - tickMc, "the past mc, then this tick's own");
  assert.ok(!w.loopErr, w.loopErr);
});

test("a blocked side does not turn: the want waits", () => {
  // a right press (south) at the junction, whose south is closed
  const { h, cy, cell } = play({ pace: 333, lag: 3, side: 2 });
  assert.equal(cell, null, "the client sends no junction for a closed side");
  assert.equal(h.h, E);
  assert.equal(h.y, cy * SCALE, "stays on its row");
  // even a forged code with that junction does not turn
  const w = world();
  const [cx] = findJunction(w, true);
  w.setPos(0, cx + 1.5, cy, E);
  w.beginTick(); w.stepTick([withSeen(2, [cx, cy], w.COLS)]);
  assert.equal(w.heroes[0].h, E, "no turn into a wall");
  assert.equal(w.heroes[0].y, cy * SCALE);
});

test("a junction too far behind (past hero.seenTurn) does not turn", () => {
  const w = world();
  const [cx, cy] = findJunction(w);
  w.setPos(0, cx + 3.2, cy, E);
  w.beginTick(); w.stepTick([withSeen(1, [cx, cy], w.COLS)]);
  assert.equal(w.heroes[0].h, E);
  assert.equal(w.heroes[0].want, N, "the want stays");
});

test("a junction off the hero's line does not turn (it turned since)", () => {
  const w = world();
  const [cx, cy] = findJunction(w);
  w.setPos(0, cx + 1.5, cy, E);
  w.beginTick(); w.stepTick([withSeen(1, [cx, cy + 1], w.COLS)]);
  assert.equal(w.heroes[0].h, E);
});

test("determinism: two worlds given the same codes stay identical", () => {
  const a = play({ pace: 212, lag: 6 }), b = play({ pace: 212, lag: 6 });
  for (let i = 0; i < 40; i++){
    const c = i % 7 === 0 ? withSeen(2, [a.cx, a.cy], a.w.COLS) : (i % 5 === 0 ? 1 : 0);
    a.w.beginTick(); a.w.stepTick([c]); b.w.beginTick(); b.w.stepTick([c]);
  }
  assert.equal(a.w.serialize(), b.w.serialize());
  assert.equal(a.w.tickHash(), b.w.tickHash());
});

test("solo play unchanged: plain codes step the same with the seen turn on or off", () => {
  const a = world(), b = world({ SEEN_TURN_MC: 0 });
  let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 600; i++){
    const c = rnd() < 0.15 ? 1 + ((rnd() * 3) | 0) : 0;
    a.beginTick(); a.stepTick([c]); b.beginTick(); b.stepTick([c]);
  }
  assert.equal(a.snapshot(), b.snapshot());
});

test("input-code: old codes read as before, the seen cell round-trips", () => {
  for (let c = 0; c <= 5; c++){ assert.equal(intentOf(c), c); assert.equal(seenOf(c, 28, 31), null); }
  const c = withSeen(2, [5, 9], 28);
  assert.ok(c >= SEEN_BASE);
  assert.equal(intentOf(c), 2);
  assert.deepEqual(seenOf(c, 28, 31), [5, 9]);
  assert.equal(seenOf(withSeen(1, [5, 40], 28), 28, 31), null, "off the map: no cell");
  assert.equal(withSeen(1, null, 28), 1);
  assert.equal(intentOf(-3), 0); assert.equal(intentOf(1.5), 0);
});

test("seen-track: between two ticks on one heading it reads the drawn place; time back clears it", () => {
  const t = createSeenTrack();
  t.note(10, { x: 1000, y: 2000, h: E }); t.note(11, { x: 1150, y: 2000, h: E });
  assert.deepEqual(t.at(10.5), { x: 1075, y: 2000, h: E });
  assert.deepEqual(t.at(9), { x: 1000, y: 2000, h: E }, "before the first: the first");
  t.note(12, { x: 1150, y: 1850, h: N });
  assert.deepEqual(t.at(11.5), { x: 1150, y: 2000, h: E }, "a turn between: no blend across it");
  t.note(3, { x: 0, y: 0, h: E });                    // a new world
  assert.deepEqual(t.at(11), { x: 0, y: 0, h: E });
  assert.equal(createSeenTrack().at(1), null);
});

test("seen-cell: the centre behind (late) or ahead (early) that opens toward the side, else none", () => {
  const all = () => true, none = (x, y) => !(x === 5 && y === 2);   // (5,2) is a wall
  const W = 3;
  // heading west at x 5.2: the centre behind is 6, ahead is 5
  assert.deepEqual(seenCell({ x: 5800, y: 3000, h: W }, N, all, 400, 3000), [6, 3]);
  assert.deepEqual(seenCell({ x: 5200, y: 3000, h: W }, N, all, 400, 100), [5, 3], "too late behind: the one ahead");
  assert.equal(seenCell({ x: 5200, y: 3000, h: W }, N, none, 400, 100), null, "ahead opens into a wall");
  assert.equal(seenCell({ x: 5200, y: 3000, h: W }, E, all, 400, 3000), null, "not a side");
});

test("a hero that ran on into a wall and stopped still turns at the junction it was drawn at", () => {
  const w = world();
  const [cx, cy] = findJunction(w);
  w.setPos(0, cx + 2, cy, E);
  w.heroes[0].moving = false;                          // stopped at a centre
  w.beginTick(); w.stepTick([withSeen(1, [cx, cy], w.COLS)]);
  assert.equal(w.heroes[0].h, N);
  assert.equal(w.heroes[0].x, cx * SCALE);
  assert.ok(w.heroes[0].moving);
});

test("two junctions in reach: the press means the nearer one, not the one left behind", () => {
  const all = () => true, early = 600, late = 750;
  // drawn 600 mc past (5, 5) and 400 mc before (6, 5), both open north
  assert.deepEqual(seenCell({ x: 5600, y: 5000, h: E }, N, all, early, late), [6, 5]);
  assert.deepEqual(seenCell({ x: 5300, y: 5000, h: E }, N, all, early, late), [5, 5]);
  // only the one behind is open north: it is the one, as before
  const onlyFive = (x, y) => y === 5 || x === 5;
  assert.deepEqual(seenCell({ x: 5600, y: 5000, h: E }, N, onlyFive, early, late), [5, 5]);
});
