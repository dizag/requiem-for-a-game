// src/adapters/render-three-city/gates/facing.js — which way an edge portal
// looks: along its longest street, into the maze. Pure: (view, gate) -> the
// turn about the vertical axis that points the model's +X there.
const WALL = 1;
const WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const openAt = (view, x, y) =>
  x >= 0 && y >= 0 && x < view.cols && y < view.rows && view.maze[y * view.cols + x] !== WALL;

function run(view, gate, [dx, dy]){
  let n = 0;
  while (openAt(view, gate.x + dx * (n + 1), gate.y + dy * (n + 1))) n++;
  return n;
}

export function facing(view, gate){
  const len = WAYS.map((w) => run(view, gate, w));
  const [dx, dy] = WAYS[len.indexOf(Math.max(...len))];
  return Math.atan2(0 - dy, dx);
}
