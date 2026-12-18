// test-b0/smooth.test.mjs — the drawn frame between two ticks (src/app/smooth.js)
import test from "node:test";
import assert from "node:assert/strict";
import { createSmoother } from "../src/app/smooth.js";
import { createLateness } from "../src/app/smooth-late.js";
import { SMOOTH } from "../src/config/smooth.js";

const view = (x, gx = 5) => ({ me: 0, heroes: [{ x, y: 2 }], ghosts: [{ x: gx, y: 3 }], dots: "keep" });
const clock = () => { let ms = 0; return { now: () => ms, go: (d) => { ms += d; } }; };

test("between two ticks the hero and the ghosts slide by the time passed", () => {
  const c = clock(), s = createSmoother({ tickMs: 50, maxStep: 1, now: c.now });
  s.frame(view(1, 5), 10);
  c.go(50);
  let d = s.frame(view(1.1, 5.2), 11);
  assert.equal(d.view.heroes[0].x, 1);
  c.go(25);
  d = s.frame(view(1.1, 5.2), 11);
  assert.ok(Math.abs(d.view.heroes[0].x - 1.05) < 1e-9);
  assert.ok(Math.abs(d.view.ghosts[0].x - 5.1) < 1e-9);
  assert.equal(d.view.dots, "keep");
  assert.equal(d.alpha, 0.5);
  c.go(100);
  d = s.frame(view(1.1, 5.2), 11);
  assert.equal(d.view.heroes[0].x, 1.1);        // never past this tick
});

test("a long move (portal, respawn) is drawn at once", () => {
  const c = clock(), s = createSmoother({ tickMs: 50, maxStep: 1, now: c.now });
  s.frame(view(1), 10);
  c.go(10);
  const d = s.frame(view(20), 11);
  assert.equal(d.view.heroes[0].x, 20);
});

test("the world going back in time is drawn as is; the world is not touched", () => {
  const c = clock(), s = createSmoother({ tickMs: 50, maxStep: 1, now: c.now });
  s.frame(view(1), 10);
  const v = view(1.1);
  c.go(10);
  s.frame(v, 11);
  assert.equal(v.heroes[0].x, 1.1);
  const d = s.frame(view(3), 4);
  assert.equal(d.view.heroes[0].x, 3);
  assert.equal(d.alpha, 1);
});

test("a tick seen late does not twitch the drawing: it moves at an even pace", () => {
  const c = clock(), s = createSmoother({ tickMs: 50, maxStep: 1, now: c.now });
  let t = 10, x = 1, ms = 0;
  s.frame(view(x), t);
  const seen = [];
  for (let f = 0; f < 400; f++) {                 // 8 ms frames; a tick every 50 ms, seen at the next frame
    c.go(8); ms += 8;
    if (ms >= 50) { ms -= 50; t++; x += 0.15; }
    seen.push(s.frame(view(x), t).view.heroes[0].x);
  }
  const steps = seen.slice(200).map((v, i, a) => (i ? v - a[i - 1] : null)).slice(1);
  const pace = 0.15 * 8 / 50;
  assert.ok(steps.every((d) => Math.abs(d - pace) < pace * 0.3), `uneven: ${Math.min(...steps)}..${Math.max(...steps)}`);
});

test("the drawn hero is the newest one, only its place on the way", () => {
  const c = clock(), s = createSmoother({ tickMs: 50, maxStep: 1, now: c.now });
  s.frame(view(1), 10); c.go(50); s.frame(view(1.1), 11); c.go(25);
  const v = view(1.2); v.heroes[0].pow = 9;
  const d = s.frame(v, 12);
  assert.equal(d.view.heroes[0].pow, 9);
});

test("ticks that come unevenly (wifi): the maze does not stop between them", () => {
  const c = clock(), s = createSmoother({ tickMs: 50, maxStep: 1, now: c.now });
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const at = []; let prev = 0;                    // tick n made at n*50 ms, seen up to ~60 ms late
  for (let n = 0; n < 1300; n++) { prev = Math.max(prev, n * 50 + 15 * -Math.log(1 - rnd())); at.push(prev); }
  let t = 0, ms = 0; const seen = [];
  for (let f = 0; f < 3600; f++) {                // 60 Hz frames for a minute
    c.go(1000 / 60); ms += 1000 / 60;
    while (t + 1 < at.length && at[t + 1] <= ms) t++;
    seen.push(s.frame(view(t * 0.1), t).view.heroes[0].x);
  }
  const pace = 0.1 * (1000 / 60) / 50;
  const stops = seen.slice(600).filter((v, i, a) => i && v - a[i - 1] < pace * 0.5).length;
  assert.equal(stops, 0);
});

test("how late ticks come sets how far behind the drawing runs (smooth-late.js)", () => {
  const cfg = { minLag: 1, maxLag: 5, windowTicks: 4, marginTicks: 0.2 };
  const l = createLateness(50, cfg);
  l.reset(0, 0); l.seen(1, 50); l.seen(2, 100);
  assert.equal(l.lag(), 1);                       // even: one tick
  l.seen(3, 175);                                 // half a tick late
  assert.ok(Math.abs(l.lag() - 1.7) < 1e-9);
  l.seen(4, 350);                                 // three ticks late
  assert.ok(Math.abs(l.lag() - 4.2) < 1e-9);
  for (let n = 5; n < 10; n++) l.seen(n, 350 + (n - 4) * 50);
  assert.equal(l.lag(), 1);                       // out of the window: even again
  l.seen(10, 5000);                               // later than maxLag: a pause, this tick is on time now
  assert.equal(l.lag(), 1);
  assert.ok(l.goal(5000) <= 10);                  // never past the newest tick
});

test("one hitch (a burst of late ticks) raises the lag for about 3 s, not 20 (SMOOTH.windowTicks)", () => {
  const l = createLateness(50, SMOOTH);
  l.reset(0, 0);
  let t = 0;
  for (; t < 100; t++) l.seen(t, t * 50);              // even
  assert.equal(l.lag(), SMOOTH.minLag);
  l.seen(t, t * 50 + 200); t++;                       // one slow frame: a tick 4 ticks late
  assert.ok(l.lag() > 4, "the hitch raises the lag");
  for (let n = 0; n < SMOOTH.windowTicks; n++, t++) l.seen(t, t * 50);   // 3 s even again
  assert.equal(l.lag(), SMOOTH.minLag, "forgotten after the window");
  assert.ok(SMOOTH.windowTicks * 50 <= 3000, "the window is about 3 s at most");
});

test("after a pause (no ticks for a while) the maze slides again, not in tick steps", () => {
  const c = clock(), s = createSmoother({ tickMs: 50, maxStep: 1, now: c.now });
  let t = 0, due = 50;
  const run = (frames) => { const xs = []; for (let f = 0; f < frames; f++) { c.go(8); if (c.now() >= due) { t++; due += 50; }
    xs.push(s.frame(view(t * 0.1), t).view.heroes[0].x); } return xs; };
  run(200);
  c.go(3000); due += 3000;                 // a pause between attempts: no ticks for 3 s
  const xs = run(60).slice(30);            // 30 frames, about 5 ticks
  assert.ok(new Set(xs.map((x) => x.toFixed(4))).size > 20, "drawn between the ticks");
});

// owner 2026-12-13: after a map change the ring under the boat chopped for 10-30 s
const steady = (s, c, from, n, spd, every = 50) => {
  const xs = [];
  for (let t = from; t < from + n; t++) for (let f = 0; f < 3; f++) { c.go(every / 3); xs.push(s.frame(view(t * spd), t).view.heroes[0].x); }
  return xs;
};
const jerky = (xs, spd) => xs.slice(1).filter((x, i) => { const d = x - xs[i]; return d < 0 || d > spd; }).length;

test("a fast hero, drawn several ticks behind, still slides (not the newest tick every other frame)", () => {
  const c = clock(), s = createSmoother({ tickMs: 50, maxStep: 1, now: c.now, cfg: { ...SMOOTH, minLag: 4 } });
  const xs = steady(s, c, 10, 60, 0.4);
  assert.equal(jerky(xs.slice(30), 0.4), 0);
});

test("a jump far ahead (another maze) starts the drawing afresh: no lag left from the old maze", () => {
  const c = clock(), s = createSmoother({ tickMs: 50, maxStep: 1, now: c.now });
  steady(s, c, 10, 100, 0.3);
  const xs = steady(s, c, 5000, 60, 0.3);
  assert.equal(jerky(xs.slice(3), 0.3), 0);
});

// measured 2026-12-18 (main 20185d7 and before): after a hero's death the ticks stop for
// 175-250 ms and go on that much later for good. The lag is then at maxLag and still short of
// it: the clock stands under a tick behind the newest one, and every tick that is seen a few
// ms late (the pump's and the frames' beat) stops the maze for a frame, for the whole window
for (const lostMs of [210, 225]){
  test(`ticks ${lostMs} ms later for good (a death's pause): the maze does not stop on the next ticks`, () => {
    const c = clock(), s = createSmoother({ tickMs: 50, maxStep: 1, now: c.now });
    let r = 7;
    const rnd = () => (r = (r * 1103515245 + 12345) >>> 0) / 4294967296;
    let t = 10, x = 1, due = 50;
    s.frame(view(x), t);
    // 120 Hz frames; a tick is seen up to 9 ms early or late
    const frame = () => { c.go(50 / 6); if (c.now() >= due + (rnd() - 0.5) * 18){ due += 50; t++; x += 0.15; } return s.frame(view(x), t).view.heroes[0].x; };
    for (let f = 0; f < 600; f++) frame();
    due += lostMs;                                 // the pause: every later tick is this late
    for (let f = 0; f < 60; f++) frame();          // the pause itself
    const seen = [];
    for (let f = 0; f < 360; f++) seen.push(frame());
    const stops = seen.filter((v, i) => i && v === seen[i - 1]).length;
    assert.ok(stops <= 1, `${stops} stopped frames of 360 after the pause`);
  });
}
