// jump.js — the jump (artifacts spec 2026-11-22 §6.6, plan Task 6).
//
// jumpTarget(w, h) -> {x, y} | null: the cell the hero jumps to, or null
// when the jump does not happen. The hero's cell is the one it is on, or,
// between two cells, the one it moves to (its heading); A is that cell plus
// the heading, B is A plus the heading. The jump needs:
//   A a wall (!w.cell) or holding a ghost or another alive hero;
//   B on the map, open to the hero (w.openFor.hero), no portal (the portals
//   plugin's w.isPortal; no plugin, no portals), no tower (w.towerCells),
//   not the ghost house (a nest cell, w.gsawns), and free of ghosts and
//   alive heroes.
// The jump itself is effects.js's (spend, then w.placeHero on B).
// Pure, read only: no rnd, no DOM, no time.
"use strict";

import { DIRS, SCALE, CELL_KEY } from "../../core/units.js";
import { cellOf } from "../../core/machine/util.js";

// the hero's cell: on one axis the cell it is on or, moving by d, the next one
const AXIS = { [-1]: Math.floor, 0: Math.round, 1: Math.ceil };
const heroCell = (h, [dx, dy]) => ({ x: AXIS[dx](h.x / SCALE), y: AXIS[dy](h.y / SCALE) });

const at = (c, x, y) => c.x === x && c.y === y;
// a ghost or an alive hero other than `self` stands on (x, y)
const bodyOn = (w, self, x, y) =>
  w.ghosts.some(g => at(cellOf(g), x, y))
  || w.heroes.some(o => o !== self && o.alive && at(cellOf(o), x, y));

const noPortal = () => false;
const onMap = (w, x, y) => x >= 0 && x < w.COLS && y >= 0 && y < w.ROWS;

// B's rules, all must hold (in order: the later ones read the map)
const LANDS = Object.freeze([
  (w, h, x, y) => onMap(w, x, y),
  (w, h, x, y) => w.openFor.hero(x, y),
  (w, h, x, y) => !(w.isPortal ?? noPortal)(x, y),
  (w, h, x, y) => !w.towerCells.includes(x * CELL_KEY + y),
  (w, h, x, y) => !w.gsawns.some(([gx, gy]) => gx === x && gy === y),
  (w, h, x, y) => !bodyOn(w, h, x, y),
]);
// A: something to jump over
const over = (w, h, x, y) => !w.cell(x, y) || bodyOn(w, h, x, y);

export function jumpTarget(w, h){
  const d = DIRS[h.h];
  const c = heroCell(h, d);
  const a = { x: c.x + d[0], y: c.y + d[1] };
  const b = { x: a.x + d[0], y: a.y + d[1] };
  if (!LANDS.every(ok => ok(w, h, b.x, b.y))) return null;
  return over(w, h, a.x, a.y) ? b : null;
}

