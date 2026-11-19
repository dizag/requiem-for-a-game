// portal-maps.test.mjs — world map (2026-11-19, Task 1): the portal is data.
// The legend symbol "@" is kind portal (src/config/maps.json); cells.json
// gives it terrain portal (code 2) and the list portals (cell keys); the
// passage layer opens it to the hero only. Two map forms carry one portal in
// the middle of each border side, at the cells src/config/world.json names.
// "Old maps give the same world" is golden-new / golden-old.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const Core = await import("./fixtures/core.mjs");
const { CELL_KINDS } = await import("../src/core/cells.js");
const { BASE_TABLES } = await import("../src/config/layers/index.js");
const { keyOf } = await import("../src/core/machine/util.js");

const WORLD = JSON.parse(fs.readFileSync(new URL("../src/config/world.json", import.meta.url), "utf8"));
const SIDES = ["N", "E", "S", "W"];

// (x, y) -> its four neighbours
const around = (x, y) => [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]];

test("portal kind is data", () => {
  assert.deepEqual(CELL_KINDS.kinds.portal, { terrain: "portal", code: 2, lists: ["portals"] });
});

test("passage opens the portal to the hero only", () => {
  const rows = BASE_TABLES.passage.default;
  assert.deepEqual(rows.hero.portal, [["open"]]);
  assert.deepEqual(rows.ghost.portal, [["shut"]]);
});

test("world.json sides and opposites", () => {
  assert.deepEqual(WORLD.sides, { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] });
  assert.deepEqual(WORLD.opposite, { N: "S", E: "W", S: "N", W: "E" });
  assert.equal(WORLD.pick, "byOrder");
  assert.deepEqual(WORLD.forms.map(f => f.map), ["pacman-28x31-portals", "weave-50x70-portals"]);
});

for (const form of WORLD.forms){
  test("each portal form matches world.json: " + form.map, () => {
    const L = Core.parseLayout(Core.layoutOf(form.map));
    assert.equal(L.portals.length, 4, "four portal cells");
    assert.deepEqual(Object.keys(form.portals).sort(), [...SIDES].sort());
    assert.deepEqual([...L.portals].sort(), SIDES.map(s => keyOf(...form.portals[s])).sort());
    const edge = { N: ([, y]) => y === 0, S: ([, y]) => y === L.ROWS - 1,
                   W: ([x]) => x === 0, E: ([x]) => x === L.COLS - 1 };
    const floor = (x, y) => x >= 0 && x < L.COLS && y >= 0 && y < L.ROWS && L.maze[y * L.COLS + x] === 0;
    for (const s of SIDES){
      const [x, y] = form.portals[s];
      assert.ok(edge[s]([x, y]), s + " is on its border");
      assert.equal(L.maze[y * L.COLS + x], 2, s + " is portal terrain");
      assert.equal(around(x, y).filter(([a, b]) => floor(a, b)).length, 1, s + " has one floor neighbour");
    }
  });

  test("every dot is reachable from the hero start: " + form.map, () => {
    const w = Core.createWorld({ seed: 1, layout: Core.layoutOf(form.map) });
    const [sx, sy] = [w.heroes[0].x, w.heroes[0].y].map(v => Math.round(v / Core.SCALE));
    const seen = new Set([keyOf(sx, sy)]), todo = [[sx, sy]];
    while (todo.length){
      const [x, y] = todo.pop();
      for (const [a, b] of around(x, y)){
        const k = keyOf(a, b);
        if (seen.has(k) || !w.canEnter("hero", a, b)) continue;
        seen.add(k); todo.push([a, b]);
      }
    }
    assert.ok(w.dots.size > 0);
    for (const k of w.dots) assert.ok(seen.has(k), "dot " + k + " reachable");
    for (const s of SIDES) assert.ok(seen.has(keyOf(...form.portals[s])), "portal " + s + " reachable");
  });

  test("no random pickup and no start on a portal: " + form.map, () => {
    const w = Core.createWorld({ seed: 1, mode: "conquest", layout: Core.layoutOf(form.map) });
    for (const s of SIDES){
      const [px, py] = form.portals[s];
      assert.equal(w.cell(px, py), false, s + " takes no random pickup");
      assert.equal(w.canEnter("hero", px, py), true, s + " is open to the hero");
      assert.equal(w.canEnter("ghost", px, py), false, s + " is shut to ghosts");
      for (const b of [...w.heroes, ...w.ghosts])
        assert.ok(!(Math.round(b.x / Core.SCALE) === px && Math.round(b.y / Core.SCALE) === py),
                  s + ": no body starts on it");
    }
  });
}
