// src/app/mission/way.js — where the delivery goes, said from where the
// player is now. Owner 2026-12-06: the maze turns with the player, so
// "2 mazes north" did not tell a child which door; the page now lights the
// door to take (render-canvas2d/guide.js) and the window says to follow it.
// Pure: no DOM, no time.
//   goalSide(here, dest, map?) -> "N"|"S"|"E"|"W"|null: the side of this
//     square to leave by; null when either is not a square or here = dest
//     (the delivery happens on entry). With the player's map ({t:"map"}:
//     squares + fog) the side is the first step of a way over squares that
//     exist (route.js: the world is a spiral, a door may lead nowhere);
//     without one: north/south first, then east/west (y grows to the
//     south, as in world.json's sides).
//   mazesLeft(here, dest) -> how many squares are left (|dx| + |dy|).
//   wayTo(here, dest) -> {key, args} for the window's way line, or null:
//     dest not a square -> null; here unknown -> mission.wayAt {x, y};
//     here = dest -> mission.wayHere; 1 left -> mission.follow1;
//     else mission.follow {n}.
import { routeSide } from "./route.js";

const isSq = (c) => !!c && Number.isInteger(c.x) && Number.isInteger(c.y);

// a step's sign on an axis -> the side, by axis: y first, then x
const AXES = [["y", { "-1": "N", "1": "S" }], ["x", { "-1": "W", "1": "E" }]];

function straight(here, dest){
  const hit = AXES.find(([c]) => dest[c] !== here[c]);
  return hit ? hit[1][Math.sign(dest[hit[0]] - here[hit[0]])] : null;
}
// by "the player's map is known" (it names its squares)
const SIDE = {
  true:  (here, dest, map) => routeSide(here, dest, map),
  false: (here, dest) => straight(here, dest),
};
function goalSide(here, dest, map = null){
  if (!isSq(here) || !isSq(dest)) return null;
  return SIDE[!!map && Array.isArray(map.squares)](here, dest, map);
}

const mazesLeft = (here, dest) => Math.abs(dest.x - here.x) + Math.abs(dest.y - here.y);

// the line by how many mazes are left (0: here; 1: the next one; more: n)
const LINE = [
  () => ({ key: "mission.wayHere" }),
  () => ({ key: "mission.follow1" }),
];
const lineFor = (n) => (LINE[n] ? LINE[n]() : { key: "mission.follow", args: { n } });

function wayTo(here, dest){
  if (!isSq(dest)) return null;
  if (!isSq(here)) return { key: "mission.wayAt", args: { x: dest.x, y: dest.y } };
  return lineFor(mazesLeft(here, dest));
}

export { wayTo, goalSide, mazesLeft };
