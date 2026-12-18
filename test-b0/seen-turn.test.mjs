// seen-turn.test.mjs — the turn at the junction a press was made at (owner
// 2026-12-18: "the real game, not the visualisation, must be as responsive
// as possible; no delay in the graphics may affect how the controller is
// perceived"). The press goes out with the junction it means, named from
// the WORLD's hero at the press (src/app/seen-cell.js with the input side's
// windows, src/config/steer.js; packed by src/core/input-code.js); the core
// turns there (controllers/seen-turn.js) if the hero ran past it by at most
// hero.seenTurn. Here the whole path: the key goes down with the world's
// hero somewhere round the junction, the code lands D + 1 ticks later (or
// more: a stamp that slipped on a slow machine), at the base and the top pace.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Core from "./fixtures/core.mjs";
import { intentOf, seenOf, withSeen, SEEN_BASE } from "../src/core/input-code.js";
import { seenCell } from "../src/app/seen-cell.js";
import { STEER } from "../src/config/steer.js";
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

// the hero runs east toward the junction; the key (left) goes down at the
// first tick the WORLD's hero is `off` mc or more from the junction's centre
// (minus = before it); the code runs `wait` ticks after the press (D + 1; more
// when the stamp slipped). seen: false = the old code without the junction.
// -> off: where the hero really was at the press (a tick's step past `off` at most)
function play({ pace, off = 0, wait = D + 1, seen = true, side = LEFT, junction }){
  const w = world(pace ? { HERO_PACE: pace } : undefined);
  const [cx, cy] = junction || findJunction(w, side !== LEFT);
  w.setPos(0, cx - 3, cy, E);
  const step = (code) => { w.beginTick(); w.stepTick([code]); };
  while (w.heroes[0].x < cx * SCALE + off) step(0);
  const at = w.heroes[0].x - cx * SCALE;
  const d = (E + 4 - side) % 4;
  const cell = seen ? seenCell(w.heroes[0], d, open(w), STEER.earlyMc, STEER.lateMc) : null;
  const code = withSeen(side === LEFT ? 1 : 2, cell, w.COLS);
  for (let i = 0; i < wait; i++) step(0);            // the code lands `wait` ticks later
  const pastAtExec = w.heroes[0].x - cx * SCALE;
  step(code);
  // a press made well before the junction: the code is in, the hero walks up to it
  for (let i = 0; i < 20 && w.heroes[0].h === E && w.heroes[0].x <= cx * SCALE; i++) step(0);
  return { w, h: w.heroes[0], cx, cy, cell, pastAtExec, off: at };
}

// the rule (owner): a press turns at a junction only while the hero is still at it, or just before
for (const pace of [333, 212]){
  for (const wait of [D + 1, D + 2, D + 3]){
    test(`pace ${pace}, the code ${wait} ticks after the press: a press at or before the junction turns there, one made past it does not`, () => {
      let turned = 0, refused = 0, named = 0;
      // every tick of the run-up and of the cell after the junction is a press
      for (let off = -2400; off <= 1000; off += 100){
        const r = play({ pace, wait, off });
        if (r.off > 1000) break;
        const at = `pressed ${r.off} mc from the centre`;
        if (r.off <= STEER.lateMc){
          turned++;
          assert.equal(r.h.h, N, `${at}: heads north`);
          assert.equal(r.h.x, r.cx * SCALE, `${at}: on the junction's column`);
          if (r.off >= -STEER.earlyMc){ named++; assert.deepEqual(r.cell, [r.cx, r.cy], `${at}: the code carries the junction`); }
          else assert.equal(r.cell, null, `${at}: too far before, the want waits by the world's own rules`);
        } else {
          refused++;
          assert.equal(r.cell, null, `${at}: the hero is past the junction, the code names none`);
          assert.equal(r.h.h, E, `${at}: it is not pulled back, it runs on east`);
          assert.equal(r.h.want, N, `${at}: the want waits for the next opening`);
        }
      }
      assert.ok(turned > 8 && named > 3 && refused > 1, `all three were met (${turned} turns, ${named} named, ${refused} refused)`);
    });
  }
  test(`pace ${pace}: a press right on the centre has run past the late turn by the time it lands, and turns by its junction`, () => {
    const { h, cx, cell, pastAtExec } = play({ pace });
    assert.ok(cell, "the press carries the junction");
    assert.ok(pastAtExec > 0, "the hero had run past it when the code ran");
    assert.equal(h.h, N); assert.equal(h.x, cx * SCALE);
  });
}

test("the world's window covers the input delay and no more: the input's late window plus the run of a slipped stamp, at the top powered pace", () => {
  const w = world({ HERO_PACE: 212 });
  const tick = Math.ceil(SCALE * 50 / 212 * w.numbers.HPOW / 1000);       // mc a tick, powered, at the top pace
  assert.ok(STEER.lateMc + (D + 3) * tick <= w.numbers.SEEN_TURN_MC, `${STEER.lateMc} + ${D + 3} ticks of ${tick} mc fit in ${w.numbers.SEEN_TURN_MC}`);
  assert.ok(w.numbers.SEEN_TURN_MC <= 2 * SCALE, "and it is no wider than two cells");
});

test("the bug it fixes: the old code (no junction) at the top pace misses the turn", () => {
  const { h, pastAtExec } = play({ pace: 212, seen: false });
  assert.ok(pastAtExec > 750, "the hero is past the late turn's window");
  assert.equal(h.h, E, "still heads east");
});

test("the turn keeps the distance: as far up the side passage as it ran past", () => {
  const { h, cy, pastAtExec, w } = play({ pace: 333 });
  const tickMc = 150;                                  // 333 ms a cell: 15 mc a substep
  assert.equal(h.y, cy * SCALE - pastAtExec - tickMc, "the past mc, then this tick's own");
  assert.ok(!w.loopErr, w.loopErr);
});

test("a blocked side does not turn: the want waits", () => {
  // a right press (south) at the junction, whose south is closed
  const { h, cy, cell } = play({ pace: 333, side: 2 });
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
  const a = play({ pace: 212, wait: D + 3 }), b = play({ pace: 212, wait: D + 3 });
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

test("seen-cell: the centre behind (late) or ahead (early) that opens toward the side, else none", () => {
  const all = () => true, none = (x, y) => !(x === 5 && y === 2);   // (5,2) is a wall
  const W = 3;
  // heading west at x 5.2: the centre behind is 6, ahead is 5
  assert.deepEqual(seenCell({ x: 5800, y: 3000, h: W }, N, all, 400, 3000), [6, 3]);
  assert.deepEqual(seenCell({ x: 5200, y: 3000, h: W }, N, all, 400, 100), [5, 3], "too late behind: the one ahead");
  assert.equal(seenCell({ x: 5200, y: 3000, h: W }, N, none, 400, 100), null, "ahead opens into a wall");
  assert.equal(seenCell({ x: 5200, y: 3000, h: W }, E, all, 400, 3000), null, "not a side");
});

test("seen-cell with the input side's windows: just before, at, slightly past and clearly past the centre", () => {
  // a corridor along y = 5, one side passage north at x = 5; the world's hero heads east
  const corridor = (x, y) => y === 5 || (x === 5 && y === 4);
  const at = (off) => seenCell({ x: 5000 + off, y: 5000, h: E }, N, corridor, STEER.earlyMc, STEER.lateMc);
  assert.deepEqual(at(-STEER.earlyMc), [5, 5], "just before (the pre-turn's edge)");
  assert.deepEqual(at(-150), [5, 5], "a tick before");
  assert.deepEqual(at(0), [5, 5], "on the centre");
  assert.deepEqual(at(236), [5, 5], "a tick past at the top pace: the screen still shows it on the centre");
  assert.deepEqual(at(STEER.lateMc), [5, 5], "the late edge");
  assert.equal(at(STEER.lateMc + 1), null, "past the late edge");
  assert.equal(at(600), null, "clearly past: the press no longer means that junction");
  assert.equal(at(900), null, "nearly a cell past");
  assert.equal(at(-STEER.earlyMc - 1), null, "too far before: the want waits by the world's own rules");
  assert.equal(seenCell({ x: 5000, y: 5000, h: E }, 2, corridor, STEER.earlyMc, STEER.lateMc), null, "the closed side");
  assert.ok(STEER.lateMc < 500, "the late window ends inside the junction's own cell");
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
