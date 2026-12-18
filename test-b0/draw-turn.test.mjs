// draw-turn.test.mjs — my hero's turn as it is DRAWN, the whole path as the page runs it: the
// world (a seen turn lands D + 1 ticks after the press), the Track port (track/feed.js), the
// drawing `lag` ticks behind at 120 Hz (draw/drawing.js) and the camera behind the drawn hero
// (draw/camera.js). Owner 2026-12-18: "at a turn it puts the hero back and turns along the
// diagonal", "the movement of the map stutters". The drawn hero turns at the press, walks only
// in open cells, never jumps, and the camera turns with it — not with the world's own angle.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Core from "./fixtures/core.mjs";
import { withSeen } from "../src/core/input-code.js";
import { seenCell } from "../src/app/draw/seen-cell.js";
import { createTrackFeed } from "../src/app/track/feed.js";
import { createDrawing } from "../src/app/draw/drawing.js";
import { createDrawCam } from "../src/app/draw/camera.js";
import { DRAW } from "../src/config/draw.js";
import { D } from "../src/adapters/net-relay/lockstep-consts.js";

const SCALE = 1000, N = 0, E = 1, TICK = 50, FRAME = 50 / 6, Q = Math.PI / 2;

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
// `drawnOff` mc from its centre; hinted: the drawing is told of the press; lands: false = the
// code is lost on the way. -> per frame: the drawn hero (mc), the camera's goal, the world's angle
function run({ lag = 2, hinted = true, drawnOff = 0, lands = true, pace = 212 }){
  const w = Core.createWorld({ seed: 7, ghosts: 0, numbers: { HERO_PACE: pace } });
  w.start();
  const [cx, cy] = junction(w);
  w.setPos(0, cx - 3, cy, E);
  let ms = 0, pressed = -1, landAt = -1, code = 0;
  const track = createTrackFeed({ now: () => ms });
  const drawing = createDrawing({ track, tickMs: TICK, cfg: { ...DRAW, minLag: lag, maxLag: lag } });
  const cam = createDrawCam();
  const open = (x, y) => w.canEnter("hero", x, y);
  const frames = [];
  track.publish(w);
  for (let f = 0; f < 6 * 40; f++){
    if (f % 6 === 0 && f > 0){
      const c = lands && w.tick === landAt ? code : 0;
      w.beginTick(); w.stepTick([c]); track.publish(w);
    }
    ms += FRAME;
    drawing.advance(ms);
    const me = drawing.hero(0);
    cam.frame(me, FRAME);
    if (pressed < 0 && me.x >= cx * SCALE + drawnOff){
      pressed = f;
      const cell = seenCell({ x: Math.round(me.x), y: Math.round(me.y), h: me.h }, N, open, w.numbers.EARLY_TURN_MC, w.numbers.LATE_TURN_MC);
      assert.deepEqual(cell, [cx, cy], "the press carries the junction");
      code = withSeen(1, cell, w.COLS); landAt = w.tick + D;
      if (hinted) drawing.hint(0, { cell, to: N, most: 3 });
    }
    frames.push({ x: me.x, y: me.y, h: me.h, goal: cam.goal(), world: w.heroes[0].camTarget });
  }
  return { frames, w, cx, cy, h: w.heroes[0], pressed, open };
}
const jumps = (frames) => frames.slice(1).map((b, i) => Math.hypot(b.x - frames[i].x, b.y - frames[i].y));
const WALK = 230 * FRAME / TICK;                  // a frame's walk at the pace the world gives this hero (230 mc a tick)

test("landTicks is the lockstep's input delay and the step", () => {
  assert.equal(DRAW.landTicks, D + 1);
});

for (const lag of [1, 2, 3, 5])
  test(`drawn ${lag} ticks behind, not told of the press: the world's turn is still drawn along the corridors`, () => {
    const { frames, h, cx, cy, open } = run({ lag, hinted: false });
    assert.equal(h.h, N, "the world turned");
    for (const f of frames) assert.ok(open(Math.round(f.x / SCALE), Math.round(f.y / SCALE)), `drawn in a wall at ${f.x}, ${f.y}`);
    assert.ok(frames.every((f) => Math.abs(f.x - cx * SCALE) < 1 || Math.abs(f.y - cy * SCALE) < 1 || (Math.abs(f.x - cx * SCALE) <= SCALE / 2 && Math.abs(f.y - cy * SCALE) <= SCALE / 2)),
              "off the two passages only inside the junction's own cell");
    const last = frames[frames.length - 1];
    assert.ok(Math.abs(last.x - h.x) < 1 && Math.abs(last.y - h.y) <= 230 * (lag + 1), "it ends on the world's passage, the lag behind");
  });

for (const lag of [1, 2, 3, 5])
  for (const drawnOff of [-40, 0, 200, 600])
    test(`drawn ${lag} ticks behind, pressed ${drawnOff} mc from the junction: drawn from the press, no jump, no wall`, () => {
      const { frames, h, cx, cy, open, pressed } = run({ lag, drawnOff });
      assert.equal(h.h, N, "the world turned");
      const most = Math.max(...jumps(frames));
      assert.ok(most <= WALK * (1 + 2 * DRAW.catchUp), `a frame moved the hero ${most.toFixed(1)} mc (a frame's walk: ${WALK.toFixed(1)})`);
      for (const f of frames) assert.ok(open(Math.round(f.x / SCALE), Math.round(f.y / SCALE)), `drawn in a wall at ${f.x}, ${f.y}`);
      // it turns at the press: within a few frames it is on its way north, long before the code lands
      const north = frames.findIndex((f, i) => i > pressed && f.y < cy * SCALE - 1);
      assert.ok(north >= 0 && north - pressed <= 6 * 2, `north ${north - pressed} frames after the press`);
      // and it never walks back along the passage it came by
      const xs = frames.slice(pressed).map((f) => f.x);
      assert.ok(xs.every((x, i) => i === 0 || x <= xs[i - 1] + 1e-6 || x <= cx * SCALE + 1e-6) || drawnOff <= 0, "it never runs on east after the press");
      const last = frames[frames.length - 1];
      assert.ok(Math.abs(last.x - cx * SCALE) < 1 && last.y < cy * SCALE, "it ends in the side passage");
    });

test("a code that never turned the hero: the drawing gives the world's place back, along the corridor", () => {
  const { frames, h, cy, open } = run({ lands: false });
  assert.equal(h.h, E, "the world never turned");
  const last = frames[frames.length - 1];
  assert.equal(last.h, E);
  assert.ok(Math.abs(last.y - cy * SCALE) < 1 && Math.abs(last.x - h.x) <= 212 * 3, "back on the world's passage, near the world's hero");
  for (const f of frames) assert.ok(open(Math.round(f.x / SCALE), Math.round(f.y / SCALE)));
});

for (const lag of [1, 2, 3, 5])
  test(`drawn ${lag} ticks behind: the camera turns with the DRAWN hero, by the world's own rule, once`, () => {
    const { frames, h, pressed } = run({ lag, drawnOff: 0 });
    const g0 = frames[0].goal;                    // behind the hero heading east (setPos turned it, not a walk)
    assert.equal(g0, -Q);
    const turn = frames.findIndex((f) => f.goal !== g0), worldTurn = frames.findIndex((f) => f.world !== 0);
    const drawnTurn = frames.findIndex((f) => f.h === N);
    assert.equal(turn, drawnTurn, "the camera's goal turns in the frame the drawn hero does");
    assert.ok(turn - pressed <= 2, "at the press");
    assert.ok(worldTurn - turn >= 6 * 2, `the world's angle turned ${worldTurn - turn} frames later`);
    assert.deepEqual([...new Set(frames.map((f) => f.goal))], [g0, g0 + h.camTarget], "one quarter turn, the very turn the world makes");
    assert.equal(h.camTarget, Q);
  });
