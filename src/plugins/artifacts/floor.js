// floor.js — the floor piles (artifacts spec 2026-11-22 §6.7, §6.8, §6.12;
// plan Task 8). A pile is {key, type, count, left, hp} in the layer's
// floor list; the world sees the floor as the pickup set w.artFloor
// (layer.js floorSet: maps.json pickups/pickupSets "artifact"), so random
// pickups skip a pile cell and the spawn row cell.kind claims it.
//
// spawnArtifact(w): a type drawn by spawnChance (catalog.js pickType, one
//   w.rnd draw), then the spawn row world.artifact (spawn.js placePickup:
//   its draws, a valid random cell); the new pile is {key, type, count:
//   row.count ?? 1, ...fresh}. No type (every weight 0) or no cell: nothing.
// takeArtifact(w, h, key): the pile on `key` goes into h's pack (pack.js
//   addTo, the pile's own left/hp for a new slot); what does not fit (the
//   row's max) stays as the pile's count, else the pile is gone.
// scatterPack(w, h): a real death (hook onHeroDie, after hero.die; a
//   rescued hero never gets here). A breadth-first walk from the death cell
//   over hero-open cells (w.openFor.hero), neighbours in the core's DIRS
//   order, collects the first N free cells (N = the pack's length; FREE
//   below), shuffles them with w.rnd (Fisher-Yates, N - 1 draws when N
//   cells were found) and puts slot i as one pile on cell i, its count, left
//   and hp kept. Fewer free cells than slots: the slots past them are lost.
//   The pack is emptied, sel 0, a running dash ends (death ends what the
//   hero had in effect).
// clearFloor(w): no piles but the maze's bait (a failed attempt, the maze
//   owned: the bait stays, a new owner inherits it); packs stay.
// Pure and integer-only: no DOM, no Math.random, no time.
"use strict";

import { DIRS } from "../../core/units.js";
import { cellOf, keyOf } from "../../core/machine/util.js";
import { dropCell } from "../../core/machine/nest.js";
import { CATALOG, pickType } from "./catalog.js";
import { addTo, fresh } from "./pack.js";
import { artOf, packOf } from "./layer.js";

const FLOOR = "floor";
const inMap = (w, x, y) => x >= 0 && x < w.COLS && y >= 0 && y < w.ROWS;
const noPortal = () => false;
// what w.at(x, y) says about one layer of the cell (undefined: nothing)
const layerKind = (w, x, y, layer) => (w.at(x, y).find(([l]) => l === layer) ?? [])[1];

// a free cell for a scattered pile: every check holds (all of them, no
// order). Floor terrain (no wall, no portal terrain), no portal of the
// portals plugin, nothing in the item layer (no pile, no mission package,
// no energizer, no kind a plugin claims: a second claim would throw) and
// not a tower cell. Dots are allowed. The hero reaches it and it is not the
// ghost house (nest.js, owner 2026-12-09).
const FREE = Object.freeze([
  (w, x, y) => layerKind(w, x, y, "terrain") === FLOOR,
  (w, x, y) => dropCell(w, x, y),
  (w, x, y) => !(w.isPortal ?? noPortal)(x, y),
  (w, x, y) => layerKind(w, x, y, "item") === undefined,
  (w, x, y, k) => !w.towerCells.includes(k),
]);
const isFree = (w, x, y, k) => FREE.every(ok => ok(w, x, y, k));

// up to n free cells, breadth-first from (x, y) over hero-open cells
function freeNear(w, x, y, n){
  const seen = new Set([keyOf(x, y)]), q = [[x, y]], out = [];
  for (let i = 0; i < q.length && out.length < n; i++){
    const [cx, cy] = q[i], ck = keyOf(cx, cy);
    if (isFree(w, cx, cy, ck)) out.push(ck);
    for (const [dx, dy] of DIRS){
      const nx = cx + dx, ny = cy + dy, k = keyOf(nx, ny);
      if (!inMap(w, nx, ny) || seen.has(k) || !w.openFor.hero(nx, ny)) continue;
      seen.add(k);
      q.push([nx, ny]);
    }
  }
  return out;
}

// Fisher-Yates in place with w.rnd (from the end)
function shuffle(w, list){
  for (let i = list.length - 1; i > 0; i--){
    const j = (w.rnd() * (i + 1)) | 0;
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

const pileOf = (key, slot) => ({ key, type: slot.type, count: slot.count, left: slot.left, hp: slot.hp });

function scatterPack(w, h){
  const s = artOf(w);
  const slots = packOf(w, h);
  const c = cellOf(h);
  const cells = shuffle(w, freeNear(w, c.x, c.y, slots.length));
  cells.forEach((k, i) => s.floor.push(pileOf(k, slots[i])));
  s.pack[h.id] = [];
  s.sel[h.id] = 0;
  delete s.dash[h.id];
}

// by "the leftover is above 0": the pile keeps it, or is gone
const LEFT = {
  true:  (s, i, n) => { s.floor[i].count = n; },
  false: (s, i) => { s.floor.splice(i, 1); },
};
function takeArtifact(w, h, key){
  const s = artOf(w);
  const i = s.floor.findIndex(f => f.key === key);
  const f = s.floor[i];
  const left = addTo(packOf(w, h), CATALOG, f.type, f.count, f.left, f.hp);
  LEFT[left > 0](s, i, left);
}

// by "placePickup put a key on the floor": complete that pile
const PLACED = {
  true:  (s, at, type) => {
    const row = CATALOG.types[type];
    Object.assign(s.floor[at], { type, count: row.count ?? 1, ...fresh(CATALOG, type) });
  },
  false: () => undefined,
};
const PLACE = {
  true:  (w, type) => {
    const s = artOf(w), at = s.floor.length;
    w.machine.value("spawn", "world", "artifact", w, w);
    PLACED[s.floor.length > at](s, at, type);
  },
  false: () => undefined,
};
function spawnArtifact(w){
  const type = pickType(CATALOG, w.rnd);
  PLACE[type !== null](w, type);
}

function clearFloor(w){
  const s = artOf(w);
  if (s) s.floor = s.floor.filter((f) => f.bait === 1);   // the maze's bait stays
}

export { spawnArtifact, takeArtifact, scatterPack, clearFloor, isFree, inMap };
