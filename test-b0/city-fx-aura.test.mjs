// The power aura's bolt planner (render-three-city/fx/fx-aura-arcs.js): where the static goes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { onShell, planAura } from "../src/adapters/render-three-city/fx/fx-aura-arcs.js";
import { rng } from "../src/adapters/render-three-city/fx/fx-lightning.js";
import { CITY_3D } from "../src/config/city-3d.js";

const close = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} ~ ${b}`));

test("the shell turns with the boat: angle 0 is its nose, the top is straight up", () => {
  close(onShell({ x: 1, z: 0 }, [40, 15, 26], 0, 0), [40, 0, 0]);
  close(onShell({ x: 0, z: -1 }, [40, 15, 26], 0, 0), [0, 0, -40]);
  close(onShell({ x: 0, z: -1 }, [40, 15, 26], 0, 1), [0, 15, 0]);
});

test("one re-fork: n bolts of each family, crawl on the shell, reach going out of it", () => {
  const o = CITY_3D.fx.aura, f = { x: 0.6, z: 0.8 }, arcs = planAura(rng(3), f, o.shellM, o.arcs);
  assert.equal(arcs.length, o.arcs.crawl.n + o.arcs.reach.n);
  const [L, H, W] = o.shellM, inEgg = (p) => {
    const a = p[0] * f.x + p[2] * f.z, s = -p[0] * f.z + p[2] * f.x;
    return (a / L) ** 2 + (p[1] / H) ** 2 + (s / W) ** 2;
  };
  for (const c of arcs.slice(0, o.arcs.crawl.n)) { assert.ok(Math.abs(inEgg(c.a) - 1) < 1e-6); assert.ok(Math.abs(inEgg(c.b) - 1) < 1e-6); }
  for (const c of arcs.slice(o.arcs.crawl.n)) assert.ok(inEgg(c.b) > 1, "out of the shell");
  for (const c of arcs) assert.ok(c.color !== undefined);
});
