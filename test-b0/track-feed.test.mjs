// track-feed.test.mjs — the world's side of the Track port (src/app/track/feed.js, the contract
// in src/ports/track.js). The proof the drawing cannot touch the game: the feed only READS the
// world, so a world that is published every tick — and drawn, hinted and followed by a camera —
// runs to the very same serialized state and wire hash, tick by tick, as one nobody looks at.
// And the control points themselves: plain copies, a jump named only when the actor did not walk.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Core from "./fixtures/core.mjs";
import { withSeen } from "../src/core/input-code.js";
import { buildView } from "../src/core/view.js";
import { createTrackFeed } from "../src/app/track/feed.js";
import { createDrawing } from "../src/app/draw/drawing.js";
import { createDrawCam } from "../src/app/draw/camera.js";
import { seenCell } from "../src/app/seen-cell.js";
import { DRAW } from "../src/config/draw.js";

const TICKS = 600, FRAME = 50 / 6;
const make = () => { const w = Core.createWorld({ seed: 11, ghosts: 4 }); w.start(); return w; };
// the same keys for both worlds: a turn every few ticks, some carrying a junction (seen turns)
function codeAt(w, t){
  if (t % 7 !== 3) return 0;
  const intent = 1 + (t % 2), h = w.heroes[0];
  const cell = t % 3 === 0 ? [Math.round(h.x / 1000), Math.round(h.y / 1000)] : null;
  return withSeen(intent, cell, w.COLS);
}

test("a world that is published, drawn and followed is the same world: state and wire hash, every tick", () => {
  const plain = make(), watched = make();
  let ms = 0;
  const track = createTrackFeed({ now: () => ms });
  const drawing = createDrawing({ track, tickMs: 50 }), cam = createDrawCam();
  const open = (x, y) => watched.canEnter("hero", x, y);
  track.publish(watched);
  let drawnFrames = 0;
  for (let t = 0; t < TICKS; t++){
    const c = codeAt(plain, t);
    assert.equal(codeAt(watched, t), c, "the same key for both");
    plain.beginTick(); plain.stepTick([c]);
    watched.beginTick(); watched.stepTick([c]); track.publish(watched);
    for (let f = 0; f < 6; f++){
      ms += FRAME; track.sync(watched, true); drawing.advance(ms);
      const me = drawing.hero(0);
      cam.frame(me, FRAME);
      if (me){
        drawnFrames++;
        const cell = seenCell({ x: Math.round(me.x), y: Math.round(me.y), h: me.h }, (me.h + 1) % 4, open, watched.numbers.EARLY_TURN_MC, watched.numbers.LATE_TURN_MC);
        if (cell && f === 0) drawing.hint(0, { cell, to: (me.h + 1) % 4, most: 3 });
        drawing.draw(buildView(watched, 0, {}), { angle: 0 });
      }
    }
    assert.equal(watched.wireHash(), plain.wireHash(), `wire hash at tick ${watched.tick}`);
    if (t % 50 === 0) assert.equal(watched.serialize(), plain.serialize(), `state at tick ${watched.tick}`);
  }
  assert.equal(watched.serialize(), plain.serialize());
  assert.ok(drawnFrames > TICKS * 5, "and it really was drawn all the while");
});

test("a tick's control points are copies: the world's actors as plain numbers, a hero by its seat", () => {
  const w = make(); let ms = 100;
  const track = createTrackFeed({ now: () => ms });
  track.publish(w, 30);
  const [tk] = track.take();
  assert.equal(tk.tick, w.tick); assert.equal(tk.at, 70, "when the tick was due"); assert.equal(tk.fresh, true);
  assert.deepEqual(tk.heroes.map((p) => [p.x, p.y, p.h]), w.heroes.map((h) => [h.x, h.y, h.h]));
  assert.equal(tk.ghosts.length, w.ghosts.length);
  const before = w.serialize();
  tk.heroes[0].x += 5000; tk.ghosts.length = 0;                       // a drawing that scribbles on what it took
  assert.equal(w.serialize(), before, "the world does not feel it");
  assert.deepEqual(track.take(), [], "taken once");
});

test("jump: the first point, a respawn or a far step — not a walk, and not the world's own turn back to a junction", () => {
  const actor = (x, y, h, alive = true) => ({ x, y, h, alive });
  const world = { tick: 0, heroes: [actor(5000, 5000, 1)], ghosts: [], COLS: 20, ROWS: 20, canEnter: () => true };
  const track = createTrackFeed({ now: () => 0, turnMc: () => 3000 });
  const next = (x, y, h, alive) => { world.tick++; world.heroes = [actor(x, y, h, alive)]; track.publish(world); return track.take().pop().heroes[0]; };
  track.publish(world);
  assert.equal(track.take()[0].heroes[0].jump, true, "the first");
  assert.equal(next(5200, 5000, 1).jump, false, "a walk");
  assert.equal(next(5000, 4800, 0).jump, false, "a turn at the junction just passed");
  assert.equal(next(5000, 4600, 0).jump, false);
  assert.equal(next(5000, 4600, 0, false).jump, true, "it died");
  assert.equal(next(9000, 9000, 0, true).jump, true, "and came back elsewhere");
  assert.equal(next(9000, 6000, 0).jump, true, "a far step on one heading: a portal");
  assert.equal(next(11000, 4500, 1).jump, false, "put back to a junction it saw and as far into the side passage");
  assert.equal(next(11000 + 2 * 3000 + DRAW.jumpMc + 1, 4500, 2).jump, true, "further than that rule ever puts it");
  world.tick += 5; track.publish(world);
  const skipped = track.take()[0];
  assert.equal(skipped.fresh, true, "ticks were skipped (a resume, a replay): afresh");
  assert.equal(skipped.heroes[0].jump, true);
});

test("live and open are the world's word, read only", () => {
  const w = make();
  const track = createTrackFeed({ now: () => 0 });
  assert.equal(track.open("hero", 1, 1), false, "no world yet");
  track.sync(w, false);
  assert.equal(track.live(), false);
  assert.equal(track.take().length, 1, "sync publishes a world it has not seen");
  track.sync(w, true);
  assert.equal(track.take().length, 0, "the same tick is not published twice");
  assert.equal(track.live(), true);
  let any = false;
  for (let y = 0; y < w.ROWS; y++) for (let x = 0; x < w.COLS; x++){ assert.equal(track.open("hero", x, y), !!w.canEnter("hero", x, y)); any = any || track.open("hero", x, y); }
  assert.ok(any);
});

// ---- review 2026-12-18: what a tick is to the feed, and what "afresh" means ----
const still = (tick, x = 5000) => ({ tick, heroes: [{ x, y: 5000, h: 1, alive: true }], ghosts: [], COLS: 12, ROWS: 12, canEnter: () => true });

test("a world that did not step is not published again; afresh only back in time or over a gap", () => {
  const track = createTrackFeed({ now: () => 0 });
  const w = still(4);
  track.publish(w); track.publish(w); track.sync(w); track.sync(w, false);
  let got = track.take();
  assert.deepEqual(got.map((t) => [t.tick, t.fresh]), [[4, true]], "one point for one tick, the first is afresh");
  w.tick = 5; w.heroes = [{ x: 5200, y: 5000, h: 1, alive: true }]; track.publish(w); track.sync(w);
  w.tick = 6; track.sync(w); track.publish(w);
  got = track.take();
  assert.deepEqual(got.map((t) => [t.tick, t.fresh, t.heroes[0].jump]), [[5, false, false], [6, false, false]], "the next ticks follow on");
  w.tick = 8; track.publish(w);
  assert.deepEqual(track.take().map((t) => [t.tick, t.fresh]), [[8, true]], "a tick skipped: afresh");
  w.tick = 3; track.publish(w);
  assert.deepEqual(track.take().map((t) => [t.tick, t.fresh]), [[3, true]], "back in time: afresh");
  const other = still(4); track.publish(other);
  assert.deepEqual(track.take().map((t) => [t.tick, t.fresh]), [[4, true]], "another world at the next tick number is another world");
});

test("ticks that pile up untaken are trimmed, but a world that began among them still reads afresh", () => {
  const track = createTrackFeed({ now: () => 0 });
  const a = still(0); track.publish(a);
  assert.equal(track.take().length, 1);
  const b = still(100);                                    // another world; nobody takes for a while (a hidden tab)
  for (let i = 0; i < DRAW.feedKeep + 9; i++){ b.tick = 100 + i; track.publish(b); }
  const got = track.take();
  assert.equal(got.length, DRAW.feedKeep);
  assert.equal(got[0].tick, 100 + 9);
  assert.equal(got[0].fresh, true, "the oldest kept carries the mark of the world's start that was trimmed away");
  assert.ok(got.slice(1).every((t) => !t.fresh));
});

test("the open cells are a copy made once per world: the drawing's questions never reach the world", () => {
  let asked = 0;
  const w = still(0); w.canEnter = (kind, x, y) => { asked++; return kind === "hero" ? x !== 3 : y !== 2; };
  const track = createTrackFeed({ now: () => 0 });
  track.publish(w);
  const once = asked;
  assert.equal(once, 2 * 12 * 12, "each kind's cells read once");
  for (let i = 1; i < 50; i++){ w.tick = i; track.publish(w); track.sync(w); }
  assert.equal(track.open("hero", 3, 4), false); assert.equal(track.open("hero", 4, 4), true);
  assert.equal(track.open("ghost", 3, 2), false); assert.equal(track.open("ghost", 3, 3), true);
  assert.equal(track.open("hero", -1, 0), false); assert.equal(track.open("hero", 12, 0), false, "off the map is closed");
  assert.equal(track.open("bird", 1, 1), false, "a kind nobody copied");
  assert.equal(asked, once, "the world was not asked again");
  w.canEnter = () => { throw new Error("the world was asked"); };
  assert.equal(track.open("hero", 4, 4), true);
  const next = still(0); next.canEnter = () => false; track.publish(next);
  assert.equal(track.open("hero", 4, 4), false, "another world: its own copy");
});

test("how far a turn puts a hero back is the caller's number, not read from the world", () => {
  const far = (turnMc) => {
    const track = createTrackFeed({ now: () => 0, ...(turnMc === undefined ? {} : { turnMc: () => turnMc }) });
    const w = still(0); track.publish(w);
    w.tick = 1; w.heroes = [{ x: 3000, y: 4500, h: 0, alive: true }]; track.publish(w);      // 2000 back, 500 into the side
    return track.take()[1].heroes[0].jump;
  };
  assert.equal(far(3000), false, "within the rule's reach: a turn, not a jump");
  assert.equal(far(undefined), true, "no such rule told: a jump");
  assert.equal(far(0), true);
});
