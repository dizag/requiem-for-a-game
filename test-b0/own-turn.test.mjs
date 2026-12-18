// own-turn.test.mjs — my hero's turn drawn from the press (src/app/own-turn.js; owner
// 2026-12-18: "at a turn it puts the hero back and turns along the diagonal"). The whole path
// as the page runs it: the world (the seen turn lands D + 1 ticks after the press), the View,
// the smoother drawing `lag` ticks behind at 120 Hz. Without own-turn.js the drawn hero runs
// on past the junction and then jumps back and sideways in one frame; with it no frame moves
// the hero more than a frame's walk, and it never stands off the two passages.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Core from "./fixtures/core.mjs";
import { withSeen } from "../src/core/input-code.js";
import { seenCell } from "../src/app/seen-cell.js";
import { createSeenTrack } from "../src/app/seen-track.js";
import { createOwnTurn } from "../src/app/own-turn.js";
import { createSmoother } from "../src/app/smooth.js";
import { OWN_TURN } from "../src/config/own-turn.js";
import { SMOOTH } from "../src/config/smooth.js";
import { D } from "../src/adapters/net-relay/lockstep-consts.js";

const SCALE = 1000, N = 0, E = 1, TICK = 50, FRAME = 50 / 6;

function junction(w){
  const ok = (x, y) => w.canEnter("hero", x, y);
  for (let y = 4; y < w.ROWS - 1; y++) for (let x = 4; x < w.COLS - 5; x++){
    let run = ok(x, y - 1) && ok(x, y - 2) && ok(x, y - 3);
    for (let i = -3; i <= 4 && run; i++) run = ok(x + i, y);
    for (let i = -3; i <= 4 && run; i++) run = i === 0 || !ok(x + i, y - 1);
    if (run) return [x, y];
  }
  throw new Error("no long junction on the map");
}

// the hero runs east past a junction open north; the key goes down when the hero is DRAWN
// `drawnOff` mc from its centre. -> the drawn hero of every frame, in mc
function run({ lag, bent, drawnOff = 0, pace = 212 }){
  const w = Core.createWorld({ seed: 7, ghosts: 0, numbers: { HERO_PACE: pace } });
  w.start();
  const [cx, cy] = junction(w);
  w.setPos(0, cx - 3, cy, E);
  const open = (x, y) => w.canEnter("hero", x, y);
  const track = createSeenTrack(), own = createOwnTurn();
  let ms = 0, pressed = false, landAt = -1, code = 0;
  const smooth = createSmoother({ tickMs: TICK, maxStep: 1, now: () => ms,
    cfg: { ...SMOOTH, minLag: lag, maxLag: lag },
    bend: bent ? (h, i, t, clock) => own.bend(h, t, clock, SCALE) : null });
  const view = () => ({ tick: w.tick, heroes: w.heroes.map((h) => ({ x: h.x / SCALE, y: h.y / SCALE, h: h.h })), ghosts: [] });
  const frames = [];
  track.note(w.tick, w.heroes[0]);
  for (let f = 0; f < 6 * 40; f++){
    if (f % 6 === 0 && f > 0){
      const c = w.tick === landAt ? code : 0;
      w.beginTick(); w.stepTick([c]); track.note(w.tick, w.heroes[0]);
    }
    ms += FRAME;
    const d = smooth.frame(view(), w.tick), me = d.view.heroes[0];
    frames.push({ x: me.x * SCALE, y: me.y * SCALE });
    if (!pressed && me.x * SCALE >= cx * SCALE + drawnOff){
      pressed = true;
      const cell = seenCell(track.at(d.at), N, open, w.numbers.EARLY_TURN_MC, w.numbers.LATE_TURN_MC);
      assert.deepEqual(cell, [cx, cy], "the press carries the junction");
      code = withSeen(1, cell, w.COLS); landAt = w.tick + D;
      own.expect({ cell, to: N, tick: w.tick, at: d.at, open, most: 3 });
    }
  }
  return { frames, w, cx, cy, h: w.heroes[0] };
}
const jumps = (frames) => frames.slice(1).map((b, i) => Math.abs(b.x - frames[i].x) + Math.abs(b.y - frames[i].y));

test("landTicks is the lockstep's input delay and the step", () => {
  assert.equal(OWN_TURN.landTicks, D + 1);
});

for (const lag of [1, 2, 5]){
  test(`drawn ${lag} ticks behind: as the world has it, the turn jumps back and sideways in one frame`, () => {
    const { frames, h, cx } = run({ lag, bent: false });
    assert.equal(h.h, N); assert.equal(h.x, cx * SCALE);
    assert.ok(Math.max(...jumps(frames)) > 900, `the bug this fixes: ${Math.max(...jumps(frames))}`);
  });
  for (const drawnOff of [-300, 0, 300]){
    test(`drawn ${lag} ticks behind, pressed ${drawnOff} mc from the junction: drawn from the press, no jump`, () => {
      const { frames, h, cx, cy } = run({ lag, bent: true, drawnOff });
      assert.equal(h.h, N, "the world turned"); assert.equal(h.x, cx * SCALE);
      const walk = 240 * FRAME / TICK;               // a frame's walk at this pace, mc
      // the corner is cut over easeTicks (the hero is drawn a little past the junction when the
      // key goes down): a few frames of up to a quarter cell, not the 1-3 cells of the jump
      const worst = Math.max(...jumps(frames));
      assert.ok(worst <= 250, `a frame moved the hero ${worst} mc (a frame's walk: ${walk})`);
      // never further past the junction along the old way than a tick's walk from where the key went down
      const past = Math.max(...frames.map((p) => p.x - cx * SCALE));
      assert.ok(past <= Math.max(0, drawnOff) + 240, `drawn ${past} mc past the junction`);
      const end = frames[frames.length - 1];
      assert.equal(end.x, cx * SCALE); assert.ok(end.y < cy * SCALE);
    });
  }
}

test("a code that never turned the hero: the drawing gives the world's place back", () => {
  const own = createOwnTurn();
  own.expect({ cell: [5, 5], to: N, tick: 100, at: 99, open: () => true, most: 3 });
  const m = { x: 5600, y: 5000, h: E };
  assert.deepEqual(own.bend(m, 103, 200), { x: 5000, y: 4400, h: N });
  assert.equal(own.bend(m, 100 + OWN_TURN.landTicks + OWN_TURN.slackTicks + 1, 200), m);
});

test("the side passage's first wall holds the drawn hero; other headings and places are untouched", () => {
  const own = createOwnTurn();
  own.expect({ cell: [5, 5], to: N, tick: 100, at: 99, open: (x, y) => y >= 4, most: 3 });
  assert.deepEqual(own.bend({ x: 7200, y: 5000, h: E }, 103, 200), { x: 5000, y: 4000, h: N });
  const before = { x: 4800, y: 5000, h: E }, other = { x: 5600, y: 6000, h: E }, turned = { x: 5000, y: 4400, h: N };
  for (const m of [before, other, turned]) assert.equal(own.bend(m, 103, 200), m);
  assert.deepEqual(own.bend({ x: 5.6, y: 5, h: E, id: 1 }, 103, 200, SCALE), { x: 5, y: 4.4, h: N, id: 1 });
});
