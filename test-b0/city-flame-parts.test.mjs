// render-three-city/flame-parts.js: a boat's jets are lit or out, and only its jets
import { test } from "node:test";
import assert from "node:assert/strict";
import { flamesOf } from "../src/adapters/render-three-city/flame-parts.js";

const mesh = (name) => ({ isMesh: true, visible: true, material: { name } });
const bodyOf = (...parts) => ({ traverse: (fn) => [{ isMesh: false }, ...parts].forEach(fn) });

test("a boat that is down has its jets out, its hull still shows; up again they burn", () => {
  const hull = mesh("body"), jet = mesh("flame"), f = flamesOf(bodyOf(hull, jet), { flame: {} });
  f.burn(false); assert.deepEqual([hull.visible, jet.visible], [true, false]);
  f.burn(true); assert.deepEqual([hull.visible, jet.visible], [true, true]);
});

test("a boat with no jets in its settings is left alone", () => {
  const hull = mesh("body");
  flamesOf(bodyOf(hull), null).burn(false); assert.equal(hull.visible, true);
});
