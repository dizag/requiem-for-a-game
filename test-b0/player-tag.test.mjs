// test-b0/player-tag.test.mjs — owner 2027-01-01: a player is known by the
// first three characters of its ID: on the ring under its ship and, tiny, on its map
// squares (they replace the signs). The CID itself never leaves the relay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { tagOf, createSeatTints } from "../src/app/worldmap/tint.js";
import { mapModel } from "../src/app/worldmap/model.js";
import { paintWorldMap } from "../src/adapters/render-canvas2d/world-map.js";
import { drawRingTag } from "../src/adapters/render-canvas2d/ring-tag.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";
import { CITY_3D } from "../src/config/city-3d.js";
import { CITY_LOOKS } from "../src/config/city-looks.js";
import { cityLook } from "../src/app/city-look.js";
const { playerTag } = createRequire(import.meta.url)("../server/world/player-tag.cjs");

const recorder = () => {
  const calls = [], o = { calls };
  return new Proxy(o, { get: (t, k) => (k in t ? t[k] : (...a) => calls.push([k, ...a])), set: (t, k, v) => { t[k] = v; return true; } });
};
const texts = (ctx) => ctx.calls.filter((c) => c[0] === "fillText").map((c) => c[1]);

test("a tag is the ID's first three characters, upper case; too short or none: null", () => {
  assert.equal(playerTag("9e1f6a00-1234"), "9E1");
  assert.equal(playerTag("a-b-c-d"), "ABC");
  for (const bad of ["", "9e", "zzz", null, undefined]) assert.equal(playerTag(bad), null);
});

test("the page takes only a well-formed tag from the relay", () => {
  assert.equal(tagOf("9E1"), "9E1");
  for (const bad of ["9e1", "9E1F", "<b>", 912, null, undefined]) assert.equal(tagOf(bad), null);
  const st = createSeatTints();
  assert.equal(st.tag(0), null);
  st.onMap({ t: "map", tags: ["9E1", null, "<x>"] });
  assert.deepEqual([0, 1, 2, 7].map((i) => st.tag(i)), ["9E1", null, null, null]);
});

test("the map: an owned square carries its owner's tag, written in its bottom-right corner", () => {
  const m = mapModel({ t: "map", here: null, fog: [{ x: 1, y: 0 }], squares: [{ x: 0, y: 0, whose: "foreign", tag: "9E1" }, { x: 2, y: 0, whose: "empty" }] });
  assert.deepEqual(m.cells.map((c) => c.tag), ["9E1", null, null]);
  const ctx = recorder();
  paintWorldMap(ctx, m, { cellPx: 100, palette: loadAssets().get("worldmap") });
  const t = ctx.calls.filter((c) => c[0] === "fillText" && c[1] === "9E1");
  assert.equal(t.length, 1);
  assert.ok(t[0][2] > 80 && t[0][2] < 100 && t[0][3] > 80 && t[0][3] < 100);
});

const LOOK = { font: "9px a", fill: "#fff", rim: "#000", edge: 3, stepDeg: 30, tall: 1.5 };

test("the ring's tag: letters left to right along its lower side, the middle one lowest; none: nothing", () => {
  const ctx = recorder(), none = recorder();
  drawRingTag(ctx, LOOK, "9E1", 20); drawRingTag(none, LOOK, null, 20);
  assert.deepEqual(texts(ctx), ["9", "E", "1"]);
  const spots = ctx.calls.filter((c) => c[0] === "translate").slice(0, 3);
  assert.ok(spots[0][1] < 0 && spots[1][1] === 0 && spots[2][1] > 0);
  assert.ok(spots[1][2] === 20 && spots[0][2] < 20 && spots[0][2] > 0);
  const kinds = ctx.calls.map((c) => c[0]).filter((k) => k.endsWith("Text"));
  assert.deepEqual(kinds, ["strokeText", "strokeText", "strokeText", "fillText", "fillText", "fillText"]);
  assert.equal(none.calls.length, 0);
});

test("every look of the city, and the classic one, says how the tag is written", () => {
  const looks = Object.keys(CITY_LOOKS.list).map((name) => cityLook(CITY_3D, CITY_LOOKS, name).config.decal.tag);
  for (const look of [...looks, loadAssets().get("hero").tag]) assert.deepEqual(Object.keys(LOOK).filter((k) => !look[k]), []);
});
