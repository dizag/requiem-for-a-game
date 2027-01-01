// src/adapters/render-canvas2d/house-middle.js — the middle of the guards'
// house round the centre portal's cell, where both pictures draw that
// portal. Pure: (view, {x, y}) -> {x, y} in cells, halves too.
// Across, it is the cell itself: the ship flies out along that line, through
// the middle of the rings (owner 2027-01-01: always straight ahead).
// The house is the open run along the cell's row; its height is the
// shortest upright run of those columns (a longer one goes out by a door).
const WALL = 1;
const openAt = (v, x, y) => x >= 0 && y >= 0 && x < v.cols && y < v.rows && v.maze[y * v.cols + x] !== WALL;

function span(v, x, y, dx, dy){
  let a = 0, b = 0;
  while (openAt(v, x - dx * (a + 1), y - dy * (a + 1))) a++;
  while (openAt(v, x + dx * (b + 1), y + dy * (b + 1))) b++;
  return { from: -a, to: b, length: a + b + 1 };
}
const middle = (at, s) => at + (s.from + s.to) / 2;

export function houseMiddle(v, { x, y }){
  const wide = span(v, x, y, 1, 0);
  let tall = span(v, x, y, 0, 1);
  for (let i = wide.from; i <= wide.to; i++){
    const s = span(v, x + i, y, 0, 1);
    if (s.length < tall.length) tall = s;
  }
  return { x, y: middle(y, tall) };
}
