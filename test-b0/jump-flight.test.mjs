// jump-flight.test.mjs — owner 2026-11-28: the spring's hop "все едно се
// уголемява пакмана тъй като се приближава до човека зад монитора". The
// renderer plays a jump note as a flight: the hero moves from the start cell
// to the landing cell over the theme's jumpFrames frames, bigger in the
// middle (1 + jumpGrow at the top) and its own size as it lands.
import { test } from "node:test";
import assert from "node:assert/strict";

const { createFlights } = await import("../src/adapters/render-canvas2d/jump.js");
const { PIXEL_NIGHT } = await import("../src/adapters/assets-pixelnight/theme.js");

const T = { art: PIXEL_NIGHT.art };
const note = { id: 0, tick: 40, x0: 2, y0: 5, x1: 4, y1: 5 };

test("theme: the hop's frames and growth live in the theme", () => {
  assert.ok(Number.isInteger(T.art.jumpFrames) && T.art.jumpFrames >= 8, "long enough to be seen");
  assert.ok(T.art.jumpGrow > 0.3, "visibly bigger at the top");
});

test("flight: the hero flies from x0 to x1, biggest midway, its own size on landing", () => {
  const fl = createFlights(T), n = T.art.jumpFrames, seen = [];
  for (let i = 0; i < n + 2; i++){ fl.step({ jumps: [note] }); seen.push(fl.at(0)); }
  const live = seen.slice(0, n);
  assert.ok(live.every(Boolean), "in flight every frame of the hop");
  assert.equal(seen[n], null, "then it is over: the note still in the view is no second hop");
  assert.ok(live[0].x > 2 && live[0].x < 4 && live[0].y === 5, "between the cells");
  assert.equal(live[n - 1].x, 4, "lands on the landing cell");
  assert.ok(Math.abs(live[n - 1].k - 1) < 1e-9, "its own size as it lands");
  const top = Math.max(...live.map((f) => f.k));
  assert.ok(Math.abs(top - (1 + T.art.jumpGrow)) < 0.05, "1 + jumpGrow at the top");
  assert.ok(live[Math.floor(n / 2)].k > live[0].k, "grows toward the viewer");
  assert.equal(fl.at(1), null, "a hero that is not jumping is not in flight");
});

test("flight: a new jump of the same hero (new tick) flies again", () => {
  const fl = createFlights(T);
  fl.step({ jumps: [note] });
  for (let i = 0; i < T.art.jumpFrames; i++) fl.step({ jumps: [] });
  assert.equal(fl.at(0), null);
  fl.step({ jumps: [{ ...note, tick: 90 }] });
  assert.ok(fl.at(0), "the second hop plays");
});
