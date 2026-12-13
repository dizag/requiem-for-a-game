// artifacts-jump.test.mjs — artifacts plan 2026-11-22, Task 6: the jump
// (spec §6.6). A = the hero's cell (between cells: the one it moves to) plus
// the heading, B = A plus the heading. The jump needs A a wall or holding a
// ghost or another hero, and B on the map, open to the hero, no portal, no
// tower, not the ghost house, free of ghosts and heroes. It lands on B's
// centre through w.placeHero (pickups fire) and spends 1; otherwise nothing
// happens, nothing is spent and the hero keeps its way (owner 2026-11-28:
// "Пружината на практика сменя посоката" — it used to turn back). Default map (maze-28x31
// 28x31): row 27 the hero's corridor, (9,26) a single wall, (14,26)-(14,25)
// a double one. Use runs on STD without bombs (the bombs plugin answers use
// until Task 7).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { packOf, setPack } = await import("../src/plugins/artifacts/layer.js");
const { jumpTarget } = await import("../src/plugins/artifacts/jump.js");
const { INTENT, DIRS, HALF_TURN, CELL_KEY } = await import("../src/core/units.js");
const { STD_PLUGINS } = await import("../src/plugins/index.js");

const USE = INTENT.indexOf("use");
const NORTH = 0, EAST = 1, SOUTH = 2, WEST = 3;
const NO_PORTALS = STD_PLUGINS.filter(p => p.id !== "portals");
const jumps = (count) => [{ type: "jump", count, left: null, hp: null }];

// a small map: a portal (4,0) above the wall (4,1); a tower (4,2) behind
// the wall (3,2); the nest (8,2) behind the wall (7,2)
const SMALL = [
  "####@######",
  "#...#.....#",
  "#.P#T#.#G.#",
  "#.........#",
  "#.........#",
  "###########"].join("\n");
// a portal (4,2) inside the maze, floor (4,1) behind it
const INNER = [
  "#########",
  "#.......#",
  "#...@...#",
  "#.......#",
  "#G..P...#",
  "#########"].join("\n");

// a started world, ghosts kept away; the hero placed at (cx, cy) heading hd
function world(cx, cy, hd, opts = {}){
  const w = Core.createWorld({ seed: 3, plugins: STD_PLUGINS, ...opts });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  const h = w.heroes[0];
  setPack(w, h, jumps(2));
  set(h, cx, cy, hd);
  return w;
}
// a body put on a cell without entering it
function set(m, cx, cy, hd = m.h){ m.x = cx * 1000; m.y = cy * 1000; m.h = hd; m.want = hd; }
const ghostAt = (w, cx, cy) => set(w.ghosts[0], cx, cy);

// use the jump; it must not happen: null, not spent, the hero keeps its way
function refused(w){
  const h = w.heroes[0];
  assert.equal(jumpTarget(w, h), null);
  const x = h.x, y = h.y, want = h.want;
  w.stepTick([USE]);
  assert.equal(packOf(w, h)[0].count, 2, "not spent");
  assert.equal(h.want, want, "no turn");
  assert.ok(Math.abs(h.x - x) + Math.abs(h.y - y) < 1000, "no jump");
}

test("over a single wall lands and goes on", () => {
  const w = world(9, 27, NORTH);
  const h = w.heroes[0];
  assert.deepEqual(jumpTarget(w, h), { x: 9, y: 25 });
  const cam = h.camTarget;
  w.stepTick([USE]);
  assert.equal(packOf(w, h)[0].count, 1);
  assert.equal(h.x, 9000);
  assert.ok(h.y < 25000 && h.y > 24500, "on (9,25), moving on north: " + h.y);
  assert.equal(h.h, NORTH);
  assert.equal(h.moving, true);
  assert.equal(h.camTarget, cam, "the camera stays on the heading");
});

test("a jump onto a dot eats it", () => {
  const w = world(9, 27, NORTH);
  const key = 9 * CELL_KEY + 25;
  assert.equal(w.dots.has(key), true);
  const score = w.heroes[0].score;
  w.stepTick([USE]);
  assert.equal(w.dots.has(key), false);
  assert.ok(w.heroes[0].score > score);
});

test("over a ghost lands", () => {
  const w = world(14, 27, WEST);
  ghostAt(w, 13, 27);
  assert.deepEqual(jumpTarget(w, w.heroes[0]), { x: 12, y: 27 });
  w.stepTick([USE]);
  assert.equal(packOf(w, w.heroes[0])[0].count, 1);
  assert.equal(Math.round(w.heroes[0].x / 1000), 12);
  assert.equal(w.heroes[0].alive, true);
});

test("over a hero lands", () => {
  const w = world(14, 27, WEST, { nHeroes: 2 });
  set(w.heroes[1], 13, 27, NORTH);
  assert.deepEqual(jumpTarget(w, w.heroes[0]), { x: 12, y: 27 });
  w.stepTick([USE, 0]);
  assert.equal(packOf(w, w.heroes[0])[0].count, 1);
  assert.equal(Math.round(w.heroes[0].x / 1000), 12);
});

test("between cells A follows the cell it moves to", () => {
  const w = world(14, 27, WEST);
  const h = w.heroes[0];
  h.x = 13600;                       // rounds to 14, moving to 13
  ghostAt(w, 12, 27);
  assert.deepEqual(jumpTarget(w, h), { x: 11, y: 27 });
});

test("empty A: null and not spent", () => {
  refused(world(14, 27, WEST));
});

test("double wall (B wall): null", () => {
  refused(world(14, 27, NORTH));
});

test("B off map: null", () => {
  refused(world(1, 27, WEST));
});

test("B a portal: null", () => {
  refused(world(4, 2, NORTH, { layout: SMALL }));
});

test("with no portals plugin a portal cell is floor", () => {
  const w = world(4, 2, NORTH, { layout: SMALL, plugins: NO_PORTALS });
  assert.deepEqual(jumpTarget(w, w.heroes[0]), { x: 4, y: 0 });
});

test("B a tower: null", () => {
  refused(world(2, 2, EAST, { layout: SMALL }));
});

test("B the ghost house: null", () => {
  const w = world(6, 2, EAST, { layout: SMALL });
  ghostAt(w, 1, 4);
  refused(w);
});

test("B house floor (not a G cell): null", () => {
  // default map row 15 `######.--#G--GG--G#--.######`: the house box is
  // x 10..17, y 15; (11,15) is floor, not a G cell, behind the wall (11,14)
  const w = world(11, 13, SOUTH);
  assert.equal(w.gsawns.some(([x, y]) => x === 11 && y === 15), false);
  assert.equal(w.openFor.hero(11, 15), true);
  assert.equal(w.cell(11, 14), false);
  refused(w);
});

test("A a portal: null", () => {
  const w = world(4, 3, NORTH, { layout: INNER });
  assert.equal(w.isPortal(4, 2), true);
  assert.equal(w.openFor.hero(4, 1), true);
  refused(w);
});

test("B occupied: null", () => {
  const w = world(9, 27, NORTH);
  ghostAt(w, 9, 25);
  refused(w);
  const v = world(9, 27, NORTH, { nHeroes: 2 });
  set(v.heroes[1], 9, 25, NORTH);
  assert.equal(jumpTarget(v, v.heroes[0]), null);
});

test("two jumps: count 2 -> 1 -> gone", () => {
  const w = world(9, 27, NORTH);
  const h = w.heroes[0];
  w.stepTick([USE]);
  assert.equal(packOf(w, h)[0].count, 1);
  // back on the start, the second jump spends the last
  w.placeHero(h, 9, 27, NORTH);
  w.stepTick([USE]);
  assert.equal(packOf(w, h).length, 0);
});
