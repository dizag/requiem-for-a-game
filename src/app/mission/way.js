// src/app/mission/way.js — where the delivery goes, said from where the
// player is now (owner 2026-12-05: "Take it to …" alone did not say where;
// a square's label is the owner's own name for it and is mostly empty).
// Pure: no DOM, no time.
//   wayTo(here, dest) -> {key, args} for the window's way line, or null:
//     dest not a square            -> null (nothing to say)
//     here unknown                 -> mission.wayAt {x, y} (the square itself)
//     here = dest                  -> mission.wayHere
//     else                         -> mission.way {a} / mission.way2 {a, b},
//       a and b each a leg {key, args:{n}}: n squares north/south, then
//       east/west (y grows to the south, as in world.json's sides). The view
//       fills a leg with t() before the line (an arg that is a {key}).
const isSq = (c) => !!c && Number.isInteger(c.x) && Number.isInteger(c.y);

// an axis: its coordinate and its side for a step up / down
const AXES = [["y", "south", "north"], ["x", "east", "west"]];
const ONE = 1;   // "1 square" takes the singular key (mission.east1)

function legs(here, dest){
  const out = [];
  for (const [c, up, down] of AXES){
    const d = dest[c] - here[c];
    if (d === 0) continue;
    const n = Math.abs(d);
    out.push({ key: "mission." + (d > 0 ? up : down) + (n === ONE ? "1" : ""), args: { n } });
  }
  return out;
}

// the line by how many legs the way has
const WAY = [
  () => ({ key: "mission.wayHere" }),
  ([a]) => ({ key: "mission.way", args: { a } }),
  ([a, b]) => ({ key: "mission.way2", args: { a, b } }),
];

function wayTo(here, dest){
  if (!isSq(dest)) return null;
  if (!isSq(here)) return { key: "mission.wayAt", args: { x: dest.x, y: dest.y } };
  const ls = legs(here, dest);
  return WAY[ls.length](ls);
}

export { wayTo };
