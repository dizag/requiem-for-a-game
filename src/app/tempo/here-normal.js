// src/app/tempo/here-normal.js — owner 2026-12-08: the maze I am in says
// its normal speed (the map square's `normal`, from the maze's map); the
// tempo line in the maze shows only off it. null: not known (no map, no
// here, no such square or no number) — the line falls back to 100.
const isXY = (p) => !!p && Number.isInteger(p.x) && Number.isInteger(p.y);
const sameXY = (a, b) => a.x === b.x && a.y === b.y;

export function hereNormal(mapMsg){
  if (!mapMsg || !isXY(mapMsg.here) || !Array.isArray(mapMsg.squares)) return null;
  const sq = mapMsg.squares.find((s) => isXY(s) && sameXY(s, mapMsg.here));
  return sq && Number.isInteger(sq.normal) ? sq.normal : null;
}
