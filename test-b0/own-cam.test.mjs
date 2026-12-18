// own-cam.test.mjs — the camera turns with my hero's drawn turn (src/app/own-cam.js; owner
// 2026-12-18: "the movement of the map stutters"). The path as the page runs it: the world
// (the seen turn lands D ticks after the press), the loop's seen part (loop-seen.js), the
// smoother at 120 Hz. The hero is drawn turning from the press; the world's camTarget turns
// only when the code lands — eased to that, the camera started ~180 ms after the boat and the
// map slid one way, then swung the other. Asked through the loop (seenCam), the camera turns
// no later than the frame the hero is first drawn off its old line, and nothing steps when the
// code lands.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Core from "./fixtures/core.mjs";
import { withSeen } from "../src/core/input-code.js";
import { installSeen } from "../src/app/loop-seen.js";
import { createSmoother } from "../src/app/smooth.js";
import { createOwnTurn } from "../src/app/own-turn.js";
import { ownCamTarget } from "../src/app/own-cam.js";
import { camTurn } from "../src/core/cam-turn.js";
import { SMOOTH } from "../src/config/smooth.js";
import { D } from "../src/adapters/net-relay/lockstep-consts.js";

const SCALE = 1000, N = 0, E = 1, S_ = 2, W = 3, TICK = 50, FRAME = 50 / 6, Q = Math.PI / 2;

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
// `drawnOff` mc from its centre; lands: false = the code is lost on the way.
// -> per frame: the drawn hero's y (mc), the world's camTarget, the angle the loop asks for
function run({ lag = 2, drawnOff = 0, lands = true }){
  const w = Core.createWorld({ seed: 7, ghosts: 0, numbers: { HERO_PACE: 212 } });
  w.start();
  const [cx, cy] = junction(w);
  w.setPos(0, cx - 3, cy, E);
  const L = { S: { world: w, seat: 0 }, net: {} };
  installSeen(L);
  let ms = 0, pressed = -1, landAt = -1, code = 0;
  const smooth = createSmoother({ tickMs: TICK, maxStep: 1, now: () => ms,
    cfg: { ...SMOOTH, minLag: lag, maxLag: lag }, bend: L.seenBend });
  const view = () => ({ tick: w.tick, heroes: w.heroes.map((h) => ({ x: h.x / SCALE, y: h.y / SCALE, h: h.h })), ghosts: [] });
  const frames = [];
  L.seenNote();
  for (let f = 0; f < 6 * 40; f++){
    if (f % 6 === 0 && f > 0){
      const c = lands && w.tick === landAt ? code : 0;
      w.beginTick(); w.stepTick([c]); L.seenNote();
    }
    ms += FRAME;
    const d = smooth.frame(view(), w.tick), me = d.view.heroes[0];
    L.seenDrawn(d.at);
    if (pressed < 0 && me.x * SCALE >= cx * SCALE + drawnOff){
      pressed = f;
      const cell = L.seenCellFor(N);
      assert.deepEqual(cell, [cx, cy], "the press carries the junction");
      code = withSeen(1, cell, w.COLS); landAt = w.tick + D;
      L.seenSent(cell, N);
    }
    frames.push({ y: me.y * SCALE, world: w.heroes[0].camTarget, asked: L.seenCam(w.heroes[0]) });
  }
  return { frames, cy, h: w.heroes[0], pressed };
}
const firstOf = (frames, pick, from) => frames.findIndex((f) => pick(f) !== from);

test("the camera's turn is the world's own rule", () => {
  assert.equal(camTurn(E, E, -1), 0);
  assert.equal(camTurn(E, N, -1), Q); assert.equal(camTurn(N, E, -1), -Q);
  assert.equal(camTurn(E, W, -1), Math.PI); assert.equal(camTurn(E, W, 1), -Math.PI);
  const w = Core.createWorld({ seed: 7, ghosts: 0 });
  w.start();
  const [cx, cy] = junction(w);
  w.setPos(0, cx - 1, cy, E);
  const h = w.heroes[0], before = h.camTarget;
  for (let i = 0; i < 12; i++){ w.beginTick(); w.stepTick([i === 0 ? 1 : 0]); }
  assert.equal(h.h, N, "the world turned north");
  assert.equal(h.camTarget, before + camTurn(E, N, -1), "by this rule");
});

for (const lag of [1, 2, 5]) for (const drawnOff of [-300, 0, 300]){
  test(`drawn ${lag} ticks behind, pressed ${drawnOff} mc from the junction: the camera turns with the drawn hero`, () => {
    const { frames, cy, h } = run({ lag, drawnOff });
    assert.equal(h.h, N, "the world turned");
    const from = frames[0].world, drawnTurn = firstOf(frames, (f) => f.y, cy * SCALE);
    const worldTurn = firstOf(frames, (f) => f.world, from), askedTurn = firstOf(frames, (f) => f.asked, from);
    assert.ok(drawnTurn > 0 && worldTurn > 0 && askedTurn > 0, "all three turn");
    if (drawnOff >= 0)   // the bug this fixes: the world's angle turns ticks after the hero is drawn turning
      assert.ok(worldTurn - drawnTurn >= 2 * 6, `the world's camTarget turned ${worldTurn - drawnTurn} frames after the drawn hero`);
    assert.ok(askedTurn <= drawnTurn, `the camera was asked ${askedTurn - drawnTurn} frames after the hero was drawn off its line`);
    // one step, to the angle the world ends at: nothing moves when the code lands
    const asked = [...new Set(frames.map((f) => f.asked))];
    assert.deepEqual(asked, [from, h.camTarget]);
    assert.equal(h.camTarget, from + Q);
  });
}

test("a code that never turned the hero: the camera is asked back to the world's angle", () => {
  const { frames, h } = run({ lands: false, drawnOff: 0 });
  assert.equal(h.h, E, "the world never turned");
  const from = frames[0].world;
  assert.ok(frames.some((f) => f.asked === from + Q), "asked for the turn while the code was due");
  assert.equal(frames[frames.length - 1].asked, from);
  assert.ok(frames.every((f) => f.world === from));
});

test("two pressed turns are quarter turns one after the other, not a half turn round the wrong side", () => {
  const own = createOwnTurn();
  own.expect({ cell: [5, 5], to: N, tick: 100, at: 99, open: () => true, most: 3 });
  own.expect({ cell: [5, 4], to: W, tick: 101, at: 100, open: () => true, most: 3 });
  const hero = { x: 6500, y: 5000, h: E, camTarget: 1, lastTurnDir: 1 };
  assert.deepEqual(own.heads(hero, 103), [N, W]);
  assert.equal(ownCamTarget(hero, own.heads(hero, 103)), 1 + Q + Q);
  assert.deepEqual(own.heads({ ...hero, x: 4800 }, 103), [], "before the junction: none");
  assert.deepEqual(own.heads(hero, 200), [], "long due: forgotten");
  assert.equal(ownCamTarget(hero, []), 1);
});

test("another seat's hero and a solo game keep the world's angle", () => {
  const w = Core.createWorld({ seed: 7, ghosts: 0 });
  w.start();
  const solo = { S: { world: w, seat: 0 }, net: null };
  installSeen(solo);
  assert.equal(solo.seenCam(w.heroes[0]), w.heroes[0].camTarget);
  const net = { S: { world: w, seat: 0 }, net: {} };
  installSeen(net);
  const other = { x: 1000, y: 1000, h: E, camTarget: 0.5, lastTurnDir: -1 };
  assert.equal(net.seenCam(other), 0.5);
});
