// test-b0/smooth.test.mjs — the drawn frame between two ticks (src/app/smooth.js)
import test from "node:test";
import assert from "node:assert/strict";
import { createSmoother } from "../src/app/smooth.js";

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
