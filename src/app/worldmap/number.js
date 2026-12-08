// src/app/worldmap/number.js — owner 2026-12-08: a maze's number on the
// world map, the same on every screen. It is the square's place on the
// world's spiral (relay-world.cjs spiralAt, the order squares are given out
// in), counted from 1 at the centre. Pure.
//
// mazeNo({x, y}) -> integer >= 1, or null for a bad square.
//
// Ring r >= 1 holds places (2r-1)^2 .. (2r+1)^2 - 1 in four legs of 2r;
// each leg: is (x, y) on it, and its step count along it.
const LEGS = [
  { on: (x, y, r) => x === r && y >= 1 - r,  k: (x, y, r) => y - (1 - r) },
  { on: (x, y, r) => y === r && x <= r - 1,  k: (x, y, r) => 2 * r + (r - 1 - x) },
  { on: (x, y, r) => x === -r && y <= r - 1, k: (x, y, r) => 4 * r + (r - 1 - y) },
  { on: (x, y, r) => y === -r && x >= 1 - r, k: (x, y, r) => 6 * r + (x - (1 - r)) },
];
const isSq = (s) => !!s && Number.isInteger(s.x) && Number.isInteger(s.y);
const ringNo = (x, y, r) => (2 * r - 1) ** 2 + LEGS.find((l) => l.on(x, y, r)).k(x, y, r) + 1;
const BY_RING = { true: () => 1, false: ringNo };

function mazeNo(sq){
  if (!isSq(sq)) return null;
  const r = Math.max(Math.abs(sq.x), Math.abs(sq.y));
  return BY_RING[r === 0](sq.x, sq.y, r);
}

export { mazeNo };
