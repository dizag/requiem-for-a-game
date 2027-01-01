// test-b0/player-tag.test.mjs — owner 2027-01-01: a player is known by the
// first three characters of its ID: in the ring under its ship and, on its map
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

const LOOK = { font: "6px a", fill: "#fff", y: 4, tall: 1.5 };

test("the ring's tag: one plain word, across its middle, a little under it, no rim; none: nothing", () => {
  const ctx = recorder(), none = recorder();
  drawRingTag(ctx, LOOK, "9E1"); drawRingTag(none, LOOK, null);
  assert.deepEqual(texts(ctx), ["9E1"]);
  assert.deepEqual(ctx.calls.find((c) => c[0] === "translate"), ["translate", 0, 4]);
  assert.ok(!ctx.calls.some((c) => c[0] === "strokeText"));
  assert.equal(none.calls.length, 0);
});

test("the map: on my own square the tag is written once, over the here dot", () => {
  const m = mapModel({ t: "map", here: { x: 0, y: 0 }, fog: [], squares: [{ x: 0, y: 0, whose: "mine", tag: "9E1" }] });
  const ctx = recorder();
  paintWorldMap(ctx, m, { cellPx: 100, palette: loadAssets().get("worldmap") });
  const names = ctx.calls.map((c) => c[0] + (c[0] === "fillText" ? c[1] : ""));
  assert.equal(names.filter((n) => n === "fillText9E1").length, 1);
  assert.ok(names.indexOf("fillText9E1") > names.lastIndexOf("arc"));
});

test("every look of the city, and the classic one, says how the tag is written", () => {
  const looks = Object.keys(CITY_LOOKS.list).map((name) => cityLook(CITY_3D, CITY_LOOKS, name).config.decal.tag);
  for (const look of [...looks, loadAssets().get("hero").tag]) assert.deepEqual(Object.keys(LOOK).filter((k) => !look[k]), []);
});

test("the city: dark characters over the night's weaker pool of light, white ones by day", () => {
  const look = (name) => cityLook(CITY_3D, CITY_LOOKS, name).config;
  for (const n of ["neon", "neon-city"]) {
    assert.equal(look(n).decal.tag.fill, "#0a0f1e", n);
    assert.ok(look(n).glowPool.heroPower < look(n).glowPool.power, n);
  }
  const day = look("buildings");
  assert.equal(day.glowPool, null);
  assert.deepEqual(day.decal.tag, { ...CITY_3D.decal.tag, fill: "#ffffff" });
});
