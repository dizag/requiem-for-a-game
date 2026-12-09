// drop-cells.test.mjs — owner 2026-12-09: "a quest item landed inside a
// wall". Root cause: every floor rule (artifacts floor.js isFree, mission
// parcels.js nearestFree, the core's random pickup cell) asked only "floor
// terrain, reachable": the ghost house (G and the "-" cells between them)
// is reachable through its door, and so are the "-" stubs that run into the
// wall blocks towards a portal — drops landed there and looked walled in.
// The rule now (machine/nest.js): a drop lands on a floor cell the hero can
// reach, never inside the ghost house. The houses are written out here by
// hand, from the maps: the G cells, the "-" cells between them and the door.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { artOf } = await import("../src/plugins/artifacts/layer.js");
const { scatterPack } = await import("../src/plugins/artifacts/floor.js");
const { nearestFree } = await import("../src/plugins/mission/parcels.js");
const { keyXY } = await import("../src/core/machine/util.js");

const box = (x0, x1, y0, y1) => { const out = new Set();
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.add(x + "," + y);
  return out; };
// the house of each map: its open cells inside the walls (and the door row)
const HOUSE = {
  "pacman-28x31-portals": new Set([...box(10, 17, 15, 15), "13,14", "14,14"]),
  "weave-50x70-portals":  new Set([...box(22, 27, 33, 36)]),
};
const MAPS = Object.keys(HOUSE);
const rowsOf = (text) => text.split("\n").map((l) => l.replace(/\r$/, ""))
  .filter((l) => l.trim() !== "" && l[0] !== ";");
const FLOORS = new Set([".", "o", "P", "-"]);
// floor of the map, reached by the hero, not inside the house
const okDrop = (name, rows, w, x, y) => FLOORS.has(rows[y]?.[x]) && w.reach.has(y * w.COLS + x)
  && !HOUSE[name].has(x + "," + y);
const make = (layout) => Core.createWorld({ seed: 3, layout, numbers: { ART_ON_MAP: 0 } });

for (const name of MAPS){
  const layout = Core.layoutOf(name), rows = rowsOf(layout);

  test(name + ": a package lands outside walls and the ghost house, from any cell", () => {
    const w = make(layout), bad = [];
    for (let y = 0; y < w.ROWS; y++)
      for (let x = 0; x < w.COLS; x++){
        const c = nearestFree(w, x, y);
        if (c && !okDrop(name, rows, w, c.x, c.y)) bad.push(`${x},${y}->${c.x},${c.y}`);
      }
    assert.deepEqual(bad.slice(0, 5), []);
  });

  test(name + ": a death inside the ghost house scatters outside it", () => {
    const base = make(layout), bad = [];
    const deaths = [...HOUSE[name]].map((c) => c.split(",").map(Number));
    for (const [x, y] of deaths){
      const w = make(layout); w.start();
      const h = w.heroes[0]; h.x = x * w.SCALE; h.y = y * w.SCALE;
      artOf(w).pack[0] = Array.from({ length: 6 }, () => ({ type: "bomb", count: 1, left: null, hp: null }));
      scatterPack(w, h);
      for (const p of artOf(w).floor){
        const [px, py] = keyXY(p.key);
        if (!okDrop(name, rows, w, px, py)) bad.push(`${x},${y}->${px},${py}`);
      }
      assert.equal(artOf(w).floor.length, 6, `all six piles land (${x},${y})`);
    }
    assert.deepEqual(bad.slice(0, 5), []);
  });
}

test("random artifact spawns never land in the ghost house", () => {
  const name = "pacman-28x31-portals", layout = Core.layoutOf(name), rows = rowsOf(layout), bad = [];
  let seen = 0;
  for (let seed = 1; seed <= 40; seed++){
    const w = Core.createWorld({ seed, layout, numbers: { ART_ON_MAP: 6, ART_SPAWN_EVERY: 20 } });
    w.start();
    for (const g of w.ghosts) g.rest = 1e9;
    for (const h of w.heroes) h.moving = false;
    for (let t = 0; t < 130; t++) w.stepTick();
    for (const p of artOf(w).floor){
      const [x, y] = keyXY(p.key);
      seen++;
      if (!okDrop(name, rows, w, x, y)) bad.push(`seed ${seed}: ${x},${y}`);
    }
  }
  assert.ok(seen > 100, "piles did spawn: " + seen);
  assert.deepEqual(bad.slice(0, 5), []);
});
