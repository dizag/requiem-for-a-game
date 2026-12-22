// render-three-city/hero-paint-math.js: which colour a part of the boat takes, and how light it is by its height
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { paintOf, lightAt, shareOf } from "../src/adapters/render-three-city/hero-paint-math.js";
import { cityLook } from "../src/app/city-look.js";
import { CITY_3D } from "../src/config/city-3d.js";
import { CITY_LOOKS } from "../src/config/city-looks.js";

const fade = { bottom: 0.2, top: 1.4, from: 0.1, to: 0.9 };

test("a part with its own colour keeps it, the others take the player's; both as dark as the look", () => {
  assert.deepEqual(paintOf({ value: 0.5 }, "#ff0000", 0.8), { color: "#ff0000", scale: 0.4 });
  assert.deepEqual(paintOf({ color: 0xe7e4dd }, "#ff0000", 0.8), { color: 0xe7e4dd, scale: 0.8 });
});

test("the boat is dark at its bottom, light at its top, never darker on the way up", () => {
  assert.equal(lightAt(0, fade), 0.2); assert.equal(lightAt(0.1, fade), 0.2);
  assert.equal(lightAt(1, fade), 1.4); assert.ok(Math.abs(lightAt(0.5, fade) - 0.8) < 1e-9);
  let last = 0;
  for (let s = 0; s <= 1; s += 0.05) { assert.ok(lightAt(s, fade) >= last); last = lightAt(s, fade); }
});

test("a height as a share of the hull's; a flat hull is all top", () => {
  assert.equal(shareOf(5, 0, 10), 0.5); assert.equal(shareOf(-3, 0, 10), 0); assert.equal(shareOf(12, 0, 10), 1);
  assert.equal(shareOf(4, 4, 4), 1);
});

test("every look paints the hull in the player's colour, lighter on top", () => {
  for (const n of Object.keys(CITY_LOOKS.list)) {
    const { parts, fade: f } = cityLook(CITY_3D, CITY_LOOKS, n).config.hero.paint;
    assert.ok(parts.body.value > 0 && parts.body.color === undefined, n);
    assert.ok(f.bottom < f.top && f.from < f.to, n);
  }
});

test("the engines are lighter than the hull's bottom, in the player's colour, on every look", () => {
  for (const n of Object.keys(CITY_LOOKS.list)) {
    const { parts, fade: hull } = cityLook(CITY_3D, CITY_LOOKS, n).config.hero.paint, { value, color, fade: f } = parts.engine;
    assert.ok(value > 0 && color === undefined, n);
    assert.ok(f.bottom > hull.bottom && f.bottom < f.top && f.from < f.to, n);
  }
});

test("the boat's model has the parts the paint names", () => {
  const b = readFileSync(new URL("../media/city/models/vehicles/own-hero-main.glb", import.meta.url));
  const names = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))).materials.map((m) => m.name);
  for (const part of Object.keys(CITY_3D.hero.paint.parts)) assert.ok(names.includes(part), part);
});
