// plan-path.test.mjs — the ghost's real way through the maze on the
// COMMAND plan (owner 2026-12-08: not a straight line, the true path)
import { test } from "node:test";
import assert from "node:assert/strict";
import { mazePath, routePath } from "../src/adapters/hud-dom/plan-path.js";

// 5x5: a wall bar across row 2 except its right end (4,2)
//   . . . . .
//   . . . . .
//   # # # # .
//   . . . . .
//   . . . . .
function view(){
  const maze = new Array(25).fill(0);
  for (let x = 0; x < 4; x++) maze[2 * 5 + x] = 1;
  return { cols: 5, rows: 5, maze };
}
const isStep = (p, q) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) === 1;

test("the path goes round the wall, one cell a step, never through it", () => {
  const V = view();
  const p = mazePath(V, [0, 1], [0, 3]);
  assert.deepEqual(p[0], [0, 1]);
  assert.deepEqual(p.at(-1), [0, 3]);
  assert.equal(p.length, 11, "4 right, 2 down, 4 left: 10 steps");
  for (let i = 1; i < p.length; i++) assert.ok(isStep(p[i - 1], p[i]));
  assert.ok(p.every(([x, y]) => V.maze[y * 5 + x] !== 1));
  assert.ok(p.some(([x, y]) => x === 4 && y === 2), "through the gap");
});

test("a tie goes as the ghost turns: N E S W first", () => {
  const V = { cols: 3, rows: 3, maze: new Array(9).fill(0) };
  assert.deepEqual(mazePath(V, [0, 0], [1, 1]), [[0, 0], [1, 0], [1, 1]], "east before south");
});

test("a wall end or a closed-off target: the straight hop, as before", () => {
  const V = view();
  assert.deepEqual(mazePath(V, [0, 2], [0, 4]), [[0, 2], [0, 4]]);
  const shut = { cols: 3, rows: 1, maze: [0, 1, 0] };
  assert.deepEqual(mazePath(shut, [0, 0], [2, 0]), [[0, 0], [2, 0]]);
});

test("a route of three points is walked round, back to the first, no point twice at a join", () => {
  const V = { cols: 3, rows: 3, maze: new Array(9).fill(0) };
  const p = routePath(V, [[0, 0], [2, 0], [2, 2]]);
  assert.deepEqual(p[0], [0, 0]);
  assert.deepEqual(p.at(-1), [0, 0]);
  for (let i = 1; i < p.length; i++) assert.ok(isStep(p[i - 1], p[i]));
  assert.equal(p.length, 2 + 2 + 4 + 1);
  assert.deepEqual(routePath(V, [[0, 0], [2, 0]]), [[0, 0], [1, 0], [2, 0]], "two points: there only");
});
