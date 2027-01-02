// the 3D city's looks (src/app/city-look.js, src/config/city-looks.js): ?look= lays a look over CITY_3D
import { test } from "node:test";
import assert from "node:assert/strict";
import { cityLook } from "../src/app/city-look.js";
import { CITY_3D } from "../src/config/city-3d.js";
import { CITY_LOOKS } from "../src/config/city-looks.js";

const looks = { key: "look", fallback: "a", list: { a: {}, b: { x: { y: 2, l: [9] }, off: null } } };
const base = { x: { y: 1, z: 3, l: [1, 2] }, off: { n: 1 }, k: 5 };

test("a look changes only what it names; objects merge, lists and null replace", () => {
  const { name, config } = cityLook(base, looks, "b");
  assert.equal(name, "b");
  assert.deepEqual(config, { x: { y: 2, z: 3, l: [9] }, off: null, k: 5 });
  assert.deepEqual(base.x, { y: 1, z: 3, l: [1, 2] });   // the base is not touched
});

test("no look or an unknown one is the fallback", () => {
  assert.equal(cityLook(base, looks, null).name, "a");
  assert.equal(cityLook(base, looks, "zzz").name, "a");
  assert.deepEqual(cityLook(base, looks, null).config, base);
});

test("every real look picks a quarter kind the renderer knows", () => {
  for (const n of Object.keys(CITY_LOOKS.list))
    assert.ok(["towers", "kits"].includes(cityLook(CITY_3D, CITY_LOOKS, n).config.quarter.kind), n);
  const day = cityLook(CITY_3D, CITY_LOOKS, "buildings").config;
  assert.equal(day.skyline, null); assert.equal(day.plinths.block.neon, null); assert.equal(day.yard.color, 0x9ccf7e);
  assert.equal(day.glowPool, null); assert.equal(day.mazeStreets, null); assert.equal(day.quarter.maxHeightM, 42);
  // owner 2027-01-02: no skyscrapers beside the landmarks; every kit a zone names exists
  for (const z of day.quarter.zones) for (const k of Object.keys(z.mix)) assert.ok(k !== "tall" && day.quarter.kits[k], k);
  // owner 2026-12-12: the day buildings inside the moving night city — not wanted
  assert.equal(CITY_LOOKS.list["buildings-night"], undefined);
});

test("a phone gets the lighter city (owner 2026-12-12: iPhone went black), a computer does not", () => {
  const pc = cityLook(CITY_3D, CITY_LOOKS, "neon").config, ph = cityLook(CITY_3D, CITY_LOOKS, "neon", { phone: true }).config;
  assert.equal(pc.light.shadowMapPx, CITY_3D.light.shadowMapPx); assert.equal(pc.gpu.antialias, true);
  assert.equal(ph.light.shadowMapPx, CITY_3D.phone.light.shadowMapPx); assert.equal(ph.gpu.maxDpr, CITY_3D.phone.gpu.maxDpr);
  assert.equal(ph.gpu.antialias, false); assert.equal(ph.decal.pxPerCell, pc.decal.pxPerCell);   // only what phone names
  assert.equal(ph.light.sun, pc.light.sun);
});

test("ghost3 only on the night map, the day keeps ghost5, on a phone too (owner 2026-12-13)", () => {
  const url = (n, phone) => cityLook(CITY_3D, CITY_LOOKS, n, { phone }).config.ghost.model.url;
  assert.match(url("neon", false), /veh-ghost3\.glb$/); assert.match(url("neon", true), /veh-ghost3-phone\.glb$/);
  assert.match(url("buildings", false), /veh-ghost5\.glb$/); assert.match(url("buildings", true), /veh-ghost5-phone\.glb$/);
  assert.equal(cityLook(CITY_3D, CITY_LOOKS, "buildings").config.ghost.model.glowOwn, false);
});
