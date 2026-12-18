// draw-follower.test.mjs — the drawing's side of the Track port, pure (no world, no DOM): the
// corridors (src/app/draw/corridor.js), one drawn actor led by its control points
// (draw/follower.js) and the drawing's clock (draw/clock.js). Owner 2026-12-18: "the graphics
// are simply given control points where the animation should go, and those points come from the
// real position". The design held here: along the corridors and never through a wall; late
// points do not stop the actor; points that tell another story are joined smoothly, a little
// faster or by waiting; only a jump of the world (respawn, portal) is drawn at once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { route, sight, lengthOf, pointAt, runAhead } from "../src/app/draw/corridor.js";
import { createFollower } from "../src/app/draw/follower.js";
import { createDrawClock } from "../src/app/draw/clock.js";
import { DRAW } from "../src/config/draw.js";
import { makeFold } from "../src/app/draw/fold.js";

const N = 0, E = 1, S = 2, W = 3, C = 1000;
// a corridor along y = 5 (x 0..10) and a side passage north at x = 5 (y 1..5); the rest is wall
const open = (x, y) => (y === 5 && x >= 0 && x <= 10) || (x === 5 && y >= 1 && y <= 5);
const inOpen = (p) => open(Math.round(p.x / C), Math.round(p.y / C));
const at = (x, y) => ({ x, y });

test("corridor: a way is straight along a corridor or round one corner at a cell's centre, never across a wall", () => {
  assert.deepEqual(route(at(1000, 5000), at(4000, 5000), open), [at(1000, 5000), at(4000, 5000)]);
  assert.deepEqual(route(at(4200, 5000), at(5000, 3500), open, { h: E }), [at(4200, 5000), at(5000, 5000), at(5000, 3500)]);
  assert.equal(route(at(2000, 5000), at(5000, 2000), open, { h: E }).length, 3, "the long way round the corner, not the diagonal");
  assert.equal(route(at(2000, 5000), at(2000, 3000), open), null, "a wall between");
  assert.equal(route(at(5000, 1000), at(9000, 5000), open, { h: S }).length, 3);
  assert.equal(route(at(4400, 5000), at(4400, 4000), open), null, "beside the middle line there is no corridor");
  assert.equal(sight(at(4000, 5000), at(5000, 4000), open, 300), false, "a body does not fit past the wall's corner");
});

test("corridor: a body near the junction cuts across to the side passage's line, a far one walks to the centre first", () => {
  const near = route(at(5300, 5000), at(5000, 4000), open, { h: W, chord: DRAW.bodyMc, to: N });
  assert.deepEqual(near, [at(5300, 5000), at(5000, 4700), at(5000, 4000)], "45 degrees to the line, then along it");
  const far = route(at(5800, 5000), at(5000, 4000), open, { h: W, chord: DRAW.bodyMc, to: N });
  assert.deepEqual(far, [at(5800, 5000), at(5000, 5000), at(5000, 4000)]);
  assert.equal(lengthOf(far), 1800);
  assert.deepEqual(pointAt(far, 1000), { x: 5000, y: 4800, leg: 1 });
});

test("corridor: runAhead goes to the centre of the last open cell", () => {
  assert.equal(runAhead(at(8400, 5000), E, open), 1600);
  assert.equal(runAhead(at(5000, 1200), N, open), 200);
  assert.equal(runAhead(at(5000, 1000), N, open), 0);
});

// frames of a follower fed by `feed(tick)` (a point or null), the clock `lag` ticks behind, 6 frames a tick
function drive(f, { from, to, lag = 1, points, clockOf }){
  const out = [];
  for (let fr = from * 6; fr <= to * 6; fr++){
    const now = fr / 6, t = Math.floor(now);
    if (fr % 6 === 0 && points(t)) f.push(t, points(t));
    const clock = clockOf ? clockOf(now) : now - lag;
    const d = f.frame(clock);
    if (d) out.push({ ...d, clock });
  }
  return out;
}
const steps = (frames) => frames.slice(1).map((b, i) => Math.hypot(b.x - frames[i].x, b.y - frames[i].y));

test("follower: between control points the actor glides at an even pace", () => {
  const f = createFollower({ open });
  const frames = drive(f, { from: 0, to: 20, points: (t) => ({ x: 1000 + 200 * t, y: 5000, h: E }) });
  const st = steps(frames).slice(8);
  for (const s of st) assert.ok(Math.abs(s - 200 / 6) < 1e-6, `a frame moved ${s}`);
  assert.equal(frames.filter((d) => d.snapped).length, 1, "only the first frame is drawn at once");
});

test("follower: a turn is drawn round the corner — every frame in an open cell, on a corridor's middle", () => {
  const f = createFollower({ open });
  // east along y = 5 to the junction at x = 5, then north; 300 mc a tick, the corner inside a tick
  const path = (t) => { const d = 300 * t; return d <= 1400 ? { x: 3600 + d, y: 5000, h: E } : { x: 5000, y: 5000 - (d - 1400), h: N }; };
  const frames = drive(f, { from: 0, to: 14, points: path });
  for (const d of frames){
    assert.ok(inOpen(d), `in a wall at ${d.x}, ${d.y}`);
    assert.ok(Math.abs(d.y - 5000) < 1e-6 || Math.abs(d.x - 5000) < 1e-6, `off the corridors at ${d.x}, ${d.y}`);
  }
  for (const s of steps(frames).slice(8)) assert.ok(Math.abs(s - 50) < 1e-6, `the pace holds round the corner (${s})`);
  assert.equal(frames[frames.length - 1].h, N);
});

test("follower: late points do not stop the actor — it runs on along the corridor, and no further than the corridor", () => {
  const f = createFollower({ open });
  // points up to tick 10 (x = 3000 + 200 t), then none: the clock runs on past the newest tick
  const frames = drive(f, { from: 0, to: 16, points: (t) => t <= 10 ? { x: 3000 + 200 * t, y: 5000, h: E } : null, clockOf: (now) => Math.min(now - 1, 10 + DRAW.coastTicks) });
  const late = frames.filter((d) => d.clock > 10 && d.clock < 10 + DRAW.coastTicks);
  for (const s of steps(late)) assert.ok(Math.abs(s - 200 / 6) < 1e-6, `it stopped or lurched while the ticks were late (${s})`);
  assert.ok(late[late.length - 1].x >= 3000 + 200 * 14, "four ticks past the newest point");
  // at the corridor's end it stands at the last centre: never into the wall
  const g = createFollower({ open });
  const end = drive(g, { from: 0, to: 16, points: (t) => t <= 10 ? { x: 7600 + 200 * t, y: 5000, h: E } : null, clockOf: (now) => Math.min(now - 1, 16) });
  assert.ok(end.every((d) => d.x <= 10000 + 1e-6 && inOpen(d)));
  assert.equal(end[end.length - 1].x, 10000);
});

test("follower: an actor that stood still does not run on when points are late", () => {
  const f = createFollower({ open });
  const frames = drive(f, { from: 0, to: 12, points: (t) => t <= 6 ? { x: 3000, y: 5000, h: E } : null, clockOf: (now) => now - 1 });
  assert.ok(frames.every((d) => d.x === 3000));
});

test("follower: an actor that stood at a wall leaves when the world is seen to walk again — not a lag later (owner: under a slow machine it stood a frame more)", () => {
  // it stands at 4000 from tick 10 to tick 16, then walks west 240 a tick; the clock is 2 ticks behind
  const place = (t) => ({ x: t <= 16 ? 4000 : 4000 - 240 * (t - 16), y: 5000, h: W });
  const f = createFollower({ open, cfg: DRAW });
  const frames = drive(f, { from: 10, to: 24, lag: 2, points: place });
  const seen = frames.findIndex((d) => d.clock >= 15 - 1e-9);                // the frame tick 17 (the first walk) is pushed at
  for (const d of frames.slice(0, seen)) assert.equal(d.x, 4000, "it stands while the world stands");
  const s = steps(frames);
  for (let i = seen; i < s.length; i++) assert.ok(s[i] > 0, "frame " + i + " stood though the world walks");
  for (let i = seen - 1; i < s.length; i++) assert.ok(s[i] <= 240 / 6 + 1e-6 && !frames[i + 1].snapped, "it leaves no faster than it walks");
  const on = frames.find((d) => Math.abs(d.clock - 17) < 1e-9);
  assert.ok(Math.abs(on.x - 3760) < 1e-6, "and is on the world's place when that tick's time comes");
  // a stand shorter than the lead: the step out starts no earlier than the stand did
  const g = createFollower({ open, cfg: DRAW });
  const short = (t) => ({ x: t <= 12 ? 1000 + 240 * (t - 8) : t <= 13 ? 1960 : 1960 + 240 * (t - 13), y: 5000, h: E });
  const fr = drive(g, { from: 8, to: 20, lag: 2, points: short });
  let x = -1; for (const d of fr){ assert.ok(d.x >= x - 1e-6, "never back"); x = d.x; }
  for (const st of steps(fr)) assert.ok(st <= 240 / 6 * DRAW.dash + 1e-6);
});

test("follower: points that come after a stall and say it went slower — the actor never steps back", () => {
  const f = createFollower({ open });
  const truth = (t) => ({ x: 3000 + (t <= 10 ? 200 * t : 2000 + 80 * (t - 10)), y: 5000, h: E });   // from tick 10 on it went slower
  // ticks 11..14 come together at now = 15: until then the drawing ran on
  const frames = [];
  for (let fr = 0; fr <= 22 * 6; fr++){
    const now = fr / 6, t = Math.floor(now);
    if (fr % 6 === 0 && t <= 10) f.push(t, truth(t));
    if (fr === 15 * 6) for (let k = 11; k <= 15; k++) f.push(k, truth(k));
    if (fr % 6 === 0 && t > 15) f.push(t, truth(t));
    frames.push(f.frame(Math.min(now - 1, (now < 15 ? 10 : t) + DRAW.coastTicks)));
  }
  const xs = frames.map((d) => d.x);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] >= xs[i - 1] - 1e-6, `a step back at frame ${i}: ${xs[i - 1]} -> ${xs[i]}`);
  assert.ok(frames.every((d) => !d.snapped || d === frames[0]), "no snap");
  assert.ok(Math.max(...xs) > 5000, "it had run on");
});

test("follower: points that say it is further on — the actor catches up a little faster, without a jump", () => {
  const f = createFollower({ open });
  // 200 mc a tick; while ticks 11..13 were late the world went on at 200, but the drawing's corridor
  // run was held by nothing: here the world SPED UP to 300 from tick 10 on, so the place is ahead
  const truth = (t) => ({ x: 1000 + (t <= 10 ? 200 * t : 2000 + 300 * (t - 10)), y: 5000, h: E });
  const frames = [];
  for (let fr = 0; fr <= 24 * 6; fr++){
    const now = fr / 6, t = Math.floor(now);
    if (fr % 6 === 0 && (t <= 10 || t > 13)) f.push(t, truth(t));
    if (fr === 13 * 6 + 3) for (let k = 11; k <= 13; k++) f.push(k, truth(k));
    frames.push(f.frame(Math.min(now - 1, (now < 13.5 ? 10 : Math.max(13, t)) + DRAW.coastTicks)));
  }
  const st = steps(frames).slice(8);
  assert.ok(Math.max(...st) <= 300 / 6 * (1 + 2 * DRAW.catchUp) + 1e-6, `a lurch of ${Math.max(...st)} mc in a frame`);
  assert.ok(Math.min(...st) > 0, "it never stops");
  assert.ok(frames.every((d, i) => i === 0 || !d.snapped));
  const last = frames[frames.length - 1];
  assert.ok(Math.abs(last.x - (truth(24).x - 300)) < 1, "and it is back on its place");
});

test("follower: a place that comes up behind the actor is met at a walk — never a stand (review: it stood up to 300 ms)", () => {
  const f = createFollower({ open });
  // 200 mc a tick to tick 10; the points 11..16 come together and say it went at 60 from there:
  // the actor, run on meanwhile, is up to ~1000 mc ahead of its place on the same line
  const truth = (t) => ({ x: 1000 + (t <= 10 ? 200 * t : 2000 + 60 * (t - 10)), y: 5000, h: E });
  const frames = [];
  for (let fr = 0; fr <= 40 * 6; fr++){
    const now = fr / 6, t = Math.floor(now);
    if (fr % 6 === 0 && t <= 10) f.push(t, truth(t));
    if (fr === 16 * 6) for (let k = 11; k <= 16; k++) f.push(k, truth(k));
    if (fr % 6 === 0 && t > 16) f.push(t, truth(t));
    frames.push(f.frame(Math.min(now - 1, (now < 16 ? 10 : t) + DRAW.coastTicks)));
  }
  const st = steps(frames), after = st.slice(16 * 6);
  assert.ok(frames[16 * 6 - 1].x - truth(15).x > 500, "it was well ahead of its place");
  assert.ok(Math.min(...after) > 0, `it stood for a frame (least step ${Math.min(...after)})`);
  assert.ok(Math.max(...after) <= 60 / 6 + 1e-6, "and went no faster than its place");
  for (let i = 1; i < frames.length; i++) assert.ok(frames[i].x >= frames[i - 1].x - 1e-9, "never a step back");
  const last = frames[frames.length - 1];
  assert.ok(Math.abs(last.x - truth(39).x) < 1, "the place met it");
  assert.ok(frames.every((d, i) => i === 0 || !d.snapped));
});

test("follower: no frame moves the actor more than dash times its walk unflagged — a place that leapt is walked to; further than snapMc is a flagged snap", () => {
  const cap = (pace, ticks) => DRAW.dash * pace * ticks + 1e-6;
  for (const leap of [300, 600, 840, 1800]){
    const f = createFollower({ open });
    // 150 mc a tick along y = 5; at tick 8 the points say it is `leap` further on (not a jump the
    // feed named, under jumpMc a tick apart is not needed: the points 8.. come late, together)
    const truth = (t) => ({ x: 500 + 150 * t + (t >= 8 ? leap : 0), y: 5000, h: E });
    const frames = [];
    for (let fr = 0; fr <= 30 * 6; fr++){
      const now = fr / 6, t = Math.floor(now);
      if (fr % 6 === 0 && t < 8) f.push(t, truth(t));
      if (fr % 6 === 0 && t >= 8) f.push(t, { ...truth(t), jump: false });
      frames.push({ ...f.frame(now - 1), clock: now - 1 });
    }
    for (let i = 1; i < frames.length; i++){
      const d = Math.hypot(frames[i].x - frames[i - 1].x, frames[i].y - frames[i - 1].y);
      const pace = 150 * (i >= 8 * 6 && i <= 9 * 6 ? DRAW.paceUp : 1);      // the tick after the leap: the pace may have risen paceUp times
      if (!frames[i].snapped) assert.ok(d <= cap(pace, 1 / 6), `leap ${leap}: an unflagged step of ${d.toFixed(1)} mc at frame ${i} (cap ${cap(pace, 1 / 6).toFixed(1)})`);
    }
    const last = frames[frames.length - 1];
    assert.ok(Math.abs(last.x - truth(29).x) < 1, `leap ${leap}: it is on its place in the end`);
  }
  // further than snapMc along the corridor: drawn there at once, and it says so
  const f = createFollower({ open: (x, y) => y === 5 && x >= 0 && x <= 40 });
  f.push(0, { x: 1000, y: 5000, h: E }); f.push(1, { x: 1150, y: 5000, h: E });
  assert.equal(f.frame(1).snapped, true, "the first frame");
  assert.equal(f.frame(1.1).snapped, false);
  for (let t = 2; t <= 4; t++) f.push(t, { x: 1000 + 150 * t + (t >= 3 ? DRAW.snapMc + 2000 : 0), y: 5000, h: E, jump: false });
  const far = f.frame(4);
  assert.equal(far.snapped, true, "a step no walk covers is flagged");
  assert.equal(far.x, 1600 + DRAW.snapMc + 2000);
});

test("follower: a long frame (a slow machine) may step far — its walk is by the clock, and the cap with it", () => {
  const f = createFollower({ open });
  for (let t = 0; t <= 10; t++) f.push(t, { x: 1000 + 150 * t, y: 5000, h: E });
  f.frame(2);
  const a = f.frame(3), b = f.frame(6.5);                              // a frame 3.5 ticks long
  assert.ok(Math.abs(b.x - a.x - 150 * 3.5) < 1e-6 && !b.snapped, "on its place after the long frame, not flagged, not held back");
});

test("follower: my sent turn is drawn from the junction on; it is dropped when the world answers — turned or not", () => {
  const fold = (lands, window = 3000) => makeFold({ cell: [5, 5], to: N, open, window, lands });
  const east = (t) => ({ x: 4000 + 200 * t, y: 5000, h: E });
  {  // the world turns when the code lands: nothing jumps
    const f = createFollower({ open });
    for (let t = 0; t <= 6; t++) f.push(t, east(t));                    // at 5200 by tick 6: past the junction
    f.frame(5);
    f.hint(fold(8));
    const d = f.frame(5.5);
    assert.equal(d.h, N, "drawn into the side passage at once");
    f.push(7, east(7)); f.push(8, east(8));                             // the world runs on: the code is not in yet
    assert.equal(f.frame(7).h, N, "still folded while the code is on its way");
    f.push(9, { x: 5000, y: 5000 - 800 - 200, h: N });                  // put back and on: 800 past at tick 8, a tick's walk
    const frames = [];
    for (let c = 7.2; c <= 9; c += 0.2) frames.push(f.frame(c));
    assert.ok(frames.every((p) => !p.snapped && p.h === N && p.x === 5000), "no jump when the world's turn arrives");
  }
  {  // the world never turned (the code was lost): the drawing goes back to the world's place, at a walk
    const f = createFollower({ open });
    for (let t = 0; t <= 6; t++) f.push(t, east(t));
    f.frame(5); f.hint(fold(8));
    assert.equal(f.frame(5.5).h, N);
    for (let t = 7; t <= 20; t++) f.push(t, east(t));
    let prev = f.frame(8.5);
    for (let c = 8.7; c <= 19; c += 1 / 6){
      const d = f.frame(c);
      assert.ok(!d.snapped && inOpen(d), "walked back, in the corridors");
      assert.ok(Math.hypot(d.x - prev.x, d.y - prev.y) <= DRAW.dash * 200 / 6 + 1e-6, "no leap");
      prev = d;
    }
    assert.deepEqual([prev.h, prev.y], [E, 5000], "back on the world's passage");
    assert.ok(Math.abs(prev.x - (4000 + 200 * 19)) < 200 * 0.2);
  }
  {  // a hint the world will refuse (where the hero stands when the code lands is past the window): not drawn
    const f = createFollower({ open });
    for (let t = 0; t <= 6; t++) f.push(t, east(t));
    f.frame(5); f.hint(fold(9, 400));                                    // at tick 9 it is 800 past; the window is 400
    for (let c = 5.2; c <= 6; c += 0.2) assert.equal(f.frame(c).h, E, "it goes on as the world will");
  }
});

test("follower: a respawn or a portal (jump) is drawn at once, when its tick comes; so is a place with no way to it", () => {
  const f = createFollower({ open });
  const pts = (t) => t < 6 ? { x: 1000 + 200 * t, y: 5000, h: E } : { x: 5000, y: 1000 + 0 * t, h: S, jump: t === 6 };
  const frames = drive(f, { from: 0, to: 10, points: pts });
  const snaps = frames.map((d, i) => d.snapped ? i : -1).filter((i) => i > 0);
  assert.equal(snaps.length, 1);
  const k = snaps[0];
  assert.equal(frames[k].clock, 6, "at the jump's own tick: not before, not slid across the map");
  assert.deepEqual([frames[k].x, frames[k].y], [5000, 1000]);
  assert.ok(frames.slice(0, k).every((d) => d.y === 5000 && d.x <= 2000 + 1e-6), "until then it stays where it walked");
  // not flagged by the world, but no corridor leads there: at once too, never across the walls
  const g = createFollower({ open });
  const far = drive(g, { from: 0, to: 10, points: (t) => t < 6 ? { x: 1000 + 200 * t, y: 5000, h: E } : { x: 5000, y: 1000, h: S } });
  assert.ok(far.every(inOpen));
  assert.ok(far.some((d, i) => i > 0 && d.snapped));
});

test("follower: the clock put back (the world stood still) does not snap the actor", () => {
  const f = createFollower({ open });
  for (let t = 0; t <= 5; t++) f.push(t, { x: 1000 + 200 * t, y: 5000, h: E });
  f.frame(4); const a = f.frame(4.5), b = f.frame(4.2);
  assert.equal(b.snapped, false);
  assert.ok(Math.abs(b.x - a.x) <= 200 * 0.3 + 1e-6);
});

test("clock: it runs behind the newest tick at an even pace; a tick seen late does not twitch it", () => {
  const c = createDrawClock({ tickMs: 50 });
  assert.equal(c.advance(0), null, "no tick yet");
  assert.equal(c.seen(10, 1000), true, "the first tick starts it");
  const out = [];
  for (let ms = 1000, t = 10; ms <= 3000; ms += 10){
    if (ms % 50 === 0 && ms > 1000) c.seen(++t, ms + (t % 7 === 0 ? 9 : 0));     // some ticks noticed 9 ms late
    out.push(c.advance(ms));
  }
  const d = out.slice(1).map((v, i) => v - out[i]);
  for (const s of d) assert.ok(s > 0.2 * 0.75 && s < 0.2 * 1.25, `a frame moved the clock ${s} ticks`);
  assert.ok(c.newest() - c.now() >= DRAW.minLag - 0.5 && c.newest() - c.now() <= DRAW.maxLag);
});

test("clock: late ticks — it runs on past the newest one (coastTicks), but not when the world stands", () => {
  const c = createDrawClock({ tickMs: 50 });
  let ms = 0, t = 0;
  for (; ms <= 1000; ms += 10){ if (ms % 50 === 0) c.seen(t++, ms); c.advance(ms); }
  const newest = c.newest(), before = c.now();
  for (let k = 0; k < 20; k++) c.advance(ms += 10);                 // 200 ms without a tick
  assert.ok(c.now() > newest + 1, `it stopped at the newest tick (${c.now()} of ${newest})`);
  assert.ok(Math.abs((c.now() - before) - 200 / 50) < 0.9, "at the pace of time");
  for (let k = 0; k < 100; k++) c.advance(ms += 10);
  assert.equal(c.now(), newest + DRAW.coastTicks, "and no further than coastTicks");
  assert.equal(c.advance(ms += 10, false), newest, "the world stands (a pause): the newest tick is the last word");
});

test("clock: the world back in time or far ahead (another maze) starts it afresh", () => {
  const c = createDrawClock({ tickMs: 50 });
  c.seen(100, 0); c.advance(10);
  assert.equal(c.seen(101, 50), false);
  assert.equal(c.seen(3, 100), true);
  assert.equal(c.now(), 3 - DRAW.minLag);
  assert.equal(c.seen(3 + DRAW.snapTicks + 1, 150), true);
});
