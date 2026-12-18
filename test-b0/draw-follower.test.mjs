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

test("follower: points that come after a stall and say it went slower — the actor waits, it never steps back", () => {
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
