// src/app/mission/route.js — which side of this square leads to the
// delivery's square, by what the player's map knows. The world is a spiral:
// a neighbour square may not exist, and its door only wraps to the opposite
// side of the same maze (a guide arrow at it was a dead end). Pure.
//   routeSide(here, dest, map) -> "N"|"S"|"E"|"W"|null
//   map: the relay's {t:"map"} {squares: [{x, y}], fog: [{x, y}]} —
//     squares are the ones I know, fog the EXISTING squares next to them
//     (server/world/map-knowledge.cjs mapOf). So around a known square the
//     truth is known: a neighbour in neither list does not exist. Anything
//     farther is unknown and taken as passable.
//   The shortest way from here to dest over that (breadth-first, sides in
//   the order N S W E: north/south first, as before), inside the box of
//   everything known plus one; its first step's side. null: here = dest,
//   or no way (every door of this square leads nowhere).
const SIDES = [["N", 0, -1], ["S", 0, 1], ["W", -1, 0], ["E", 1, 0]];
const keyOf = (x, y) => x + "," + y;
const list = (v) => (Array.isArray(v) ? v : []);

// the squares known not to exist: a known square's neighbours in no list
function holesOf(map){
  const real = new Set([...list(map.squares), ...list(map.fog)].map((c) => keyOf(c.x, c.y)));
  const holes = new Set();
  for (const s of list(map.squares))
    for (const [, dx, dy] of SIDES){
      const k = keyOf(s.x + dx, s.y + dy);
      if (!real.has(k)) holes.add(k);
    }
  return holes;
}

// the box of every square named, one wider on each side
function boxOf(cells){
  const xs = cells.map((c) => c.x), ys = cells.map((c) => c.y);
  return { x0: Math.min(...xs) - 1, x1: Math.max(...xs) + 1, y0: Math.min(...ys) - 1, y1: Math.max(...ys) + 1 };
}
const inBox = (b, x, y) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;

function routeSide(here, dest, map){
  if (here.x === dest.x && here.y === dest.y) return null;
  const holes = holesOf(map);
  holes.delete(keyOf(dest.x, dest.y));          // the relay named it: it exists
  const box = boxOf([here, dest, ...list(map.squares), ...list(map.fog)]);
  const seen = new Set([keyOf(here.x, here.y)]);
  const q = [{ x: here.x, y: here.y, side: null }];
  for (let i = 0; i < q.length; i++){
    const c = q[i];
    if (c.x === dest.x && c.y === dest.y) return c.side;
    for (const [side, dx, dy] of SIDES){
      const x = c.x + dx, y = c.y + dy, k = keyOf(x, y);
      if (seen.has(k) || holes.has(k) || !inBox(box, x, y)) continue;
      seen.add(k);
      q.push({ x, y, side: c.side || side });
    }
  }
  return null;
}

export { routeSide };
