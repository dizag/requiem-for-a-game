// src/adapters/render-three-city/gates/facing.js — which way a portal looks:
// through it runs the street it stands on. Pure: (view, gate) -> the turn
// about the vertical axis that points the model's +X along the street.
const WALL = 1;
const WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const openAt = (view, x, y) =>
  x >= 0 && y >= 0 && x < view.cols && y < view.rows && view.maze[y * view.cols + x] !== WALL;

function run(view, gate, [dx, dy]){
  let n = 0;
  while (openAt(view, gate.x + dx * (n + 1), gate.y + dy * (n + 1))) n++;
  return n;
}

// an edge portal looks into the maze; the centre one stands across its
// longest street, and across the x street when both are as long
const PICK = {
  true: (len) => (len[2] + len[3] > len[0] + len[1] ? WAYS[2] : WAYS[0]),
  false: (len) => WAYS[len.indexOf(Math.max(...len))],
};

export function facing(view, gate){
  const [dx, dy] = PICK[!!gate.centre](WAYS.map((w) => run(view, gate, w)));
  return Math.atan2(0 - dy, dx);
}
