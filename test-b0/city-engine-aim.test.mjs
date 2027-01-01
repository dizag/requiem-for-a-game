// render-three-city/engine-aim.js: where a boat's tilting engines point — back with the speed, apart in a turn
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startAim, stepAim, angleOf } from "../src/adapters/render-three-city/engine-aim.js";
import { cityLook } from "../src/app/city-look.js";
import { CITY_3D } from "../src/config/city-3d.js";
import { CITY_LOOKS } from "../src/config/city-looks.js";

const cfg = { hoverDeg: 5, flyDeg: 45, fullSpeed: 8, steerDegPerRate: 4, maxSteerDeg: 20, settle: 10, maxStepS: 0.05 };
const RAD = Math.PI / 180;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} is not ${b}`);
const settled = (speed, rate) => { let s = startAim(cfg); for (let i = 0; i < 200; i++) s = stepAim(s, speed, rate, 0.05, cfg); return s; };

test("a standing boat holds its engines at the hover angle, left and right alike", () => {
  near(angleOf(startAim(cfg), 1), 5 * RAD); near(angleOf(startAim(cfg), -1), 5 * RAD);
  near(angleOf(settled(0, 0), 1), 5 * RAD);
});

test("the faster it flies the more its jets blow back, no further than flyDeg", () => {
  near(angleOf(settled(4, 0), 1), 25 * RAD); near(angleOf(settled(8, 0), 1), 45 * RAD); near(angleOf(settled(80, 0), 1), 45 * RAD);
});

test("a turn to the left (rate +): the right engines push back more, the left less; at most maxSteerDeg", () => {
  const left = settled(8, 2);
  near(angleOf(left, 1), 37 * RAD); near(angleOf(left, -1), 53 * RAD);
  const right = settled(8, -2);
  near(angleOf(right, 1), 53 * RAD); near(angleOf(right, -1), 37 * RAD);
  near(angleOf(settled(8, 100), -1), 65 * RAD);
});

test("the engines ease to their angle, a long frame does not fling them", () => {
  const one = stepAim(startAim(cfg), 8, 0, 0.016, cfg), long = stepAim(startAim(cfg), 8, 0, 9, cfg);
  assert.ok(angleOf(one, 1) > 5 * RAD && angleOf(one, 1) < 15 * RAD);
  assert.deepEqual(long, stepAim(startAim(cfg), 8, 0, cfg.maxStepS, cfg));
  assert.deepEqual(stepAim(one, 8, 0, 0, cfg), one);
});

const looks = Object.keys(CITY_LOOKS.list).map((n) => [n, cityLook(CITY_3D, CITY_LOOKS, n).config.hero]);

test("every look flies the pod: tilting engines, painted in the player's colour with its hull", () => {
  for (const [n, hero] of looks) {
    assert.ok(hero.boatUrl.endsWith("own-hero-pod.glb") && hero.engines && hero.flames, n);
    for (const part of ["body", "engine"]) assert.ok(hero.paint.parts[part].value > 0 && hero.paint.parts[part].color === undefined, `${n}: ${part}`);
  }
});

test("every look's boat file has the parts its settings name", () => {
  for (const [n, hero] of looks) {
    const b = readFileSync(new URL("../" + hero.boatUrl, import.meta.url)), g = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
    const mats = g.materials.map((m) => m.name), nodes = g.nodes.map((o) => o.name);
    for (const part of [...Object.keys(hero.paint.parts), ...Object.keys(hero.flames ?? {})]) assert.ok(mats.includes(part), `${n}: ${part}`);
    if (!hero.engines) continue;
    for (const corner of Object.keys(hero.engines.sides))
      for (const p of [hero.engines.pivot, ...hero.engines.parts]) assert.ok(nodes.includes(p + corner), `${n}: ${p}${corner}`);
  }
});

test("the pod's speed trail starts at its back nozzles as they point in flight", () => {
  const { hero, fx } = cityLook(CITY_3D, CITY_LOOKS, CITY_LOOKS.fallback).config, b = readFileSync(new URL("../" + hero.boatUrl, import.meta.url));
  const g = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
  const box = (o) => { const a = g.accessors[g.meshes[o.mesh].primitives[0].attributes.POSITION], t = o.translation ?? [0, 0, 0];
    return { min: a.min.map((v, i) => v + t[i]), max: a.max.map((v, i) => v + t[i]) }; };
  const all = g.nodes.filter((o) => o.mesh !== undefined).map(box), named = (n) => box(g.nodes.find((o) => o.name === n));
  const lo = (i) => Math.min(...all.map((x) => x.min[i])), hi = (i) => Math.max(...all.map((x) => x.max[i]));
  const s = hero.lengthM / Math.max(hi(0) - lo(0), hi(2) - lo(2));          // metres per unit of the model, as actors.js fits it
  const mid = (x, i) => (x.min[i] + x.max[i]) / 2, axle = named("gimbal_rl"), noz = named("nozzle_rl");
  const arm = mid(axle, 1) - noz.min[1], a = hero.engines.flyDeg * RAD;
  const want = { sternM: (mid(axle, 0) - (lo(0) + hi(0)) / 2 + arm * Math.sin(a)) * s,
                 dropM: ((lo(1) + hi(1)) / 2 - mid(axle, 1) + arm * Math.cos(a)) * s, engineM: mid(noz, 2) * s };
  for (const [k, v] of Object.entries(want)) assert.ok(Math.abs(fx.trail[k] - v) < 1.5, `${k}: ${fx.trail[k]}, the model's ${v.toFixed(1)}`);
});
