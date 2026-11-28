// cells.js — the portals plugin's pure cell helpers (split out of index.js
// at the 300-line limit, one ENTER Task 1, owner 2026-11-28): which cell is
// a portal, its side, its one floor neighbour, the cell a parked seat comes
// back to (backCell) or wraps to (wrapCell), and the placing of a hero there.
// Pure: no DOM, no time, no w.rnd().
import { rotateCamTo } from "../../core/machine/lifecycle.js";
import { DIRS } from "../../core/units.js";
import WORLD from "../../config/world.json" with { type: "json" };

const SIDES = Object.freeze(Object.keys(WORLD.sides));
const PORTAL = "portal", FLOOR = "floor", TERRAIN = "terrain";

// the cell (x, y) has terrain `kind` (w.at: off the map is a wall)
const terrainIs = (w, x, y, kind) => w.at(x, y).some(([layer, k]) => layer === TERRAIN && k === kind);
const onBoard = (w, x, y) => x >= 0 && x < w.COLS && y >= 0 && y < w.ROWS;
// the side of the border a cell lies on: its step leads off the board
const sideOf = (w, x, y) => SIDES.find(s => !onBoard(w, x + WORLD.sides[s][0], y + WORLD.sides[s][1]));
// the portal cell on `side`'s border, null if none (row by row)
function portalOn(w, side){
  for (let y = 0; y < w.ROWS; y++)
    for (let x = 0; x < w.COLS; x++)
      if (terrainIs(w, x, y, PORTAL) && sideOf(w, x, y) === side) return { x, y };
  return null;
}
// a portal's one floor neighbour {x, y, h} (h: the heading from the portal
// to it, DIRS order), null when there is not exactly one
const ONE = { 1: (cells) => cells[0] };
function insideOf(w, p){
  const cells = DIRS.map(([dx, dy], h) => ({ x: p.x + dx, y: p.y + dy, h }))
    .filter(c => terrainIs(w, c.x, c.y, FLOOR));
  return (ONE[cells.length] ?? (() => null))(cells);
}
// the cell a parked seat comes back to (its side's portal's inside), or null
const NO_PORTAL = { true: () => null, false: (w, p) => insideOf(w, p) };
const backCell = (w, side) => { const p = portalOn(w, side); return NO_PORTAL[p === null](w, p); };

// the hero on cell c, heading away from the portal (want too), standing
function placeInside(h, c, scale){
  h.x = c.x * scale; h.y = c.y * scale;
  rotateCamTo(h, c.h);
  h.want = c.h; h.moving = false;
}

// the cell portalWrap brings a seat parked at `side` to (owner 2026-11-28,
// the classic tunnel): the inside of the opposite portal; with no such
// portal (null), the inside of its own side's portal, as portalBack
const NO_OPPOSITE = { true: (w, side) => backCell(w, side), false: (w, side, c) => c };
const wrapCell = (w, side) => {
  const c = backCell(w, WORLD.opposite[side]);
  return NO_OPPOSITE[c === null](w, side, c);
};

export { SIDES, PORTAL, terrainIs, sideOf, portalOn, insideOf, backCell, wrapCell, placeInside };
