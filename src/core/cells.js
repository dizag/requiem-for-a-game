// cells.js — cells are data (src/config/cells.json): what each map kind puts
// in each layer. compileCells turns the JSON into the table the map parse
// (sim.js parseLayout) reads: per kind its terrain name, the terrain code in
// the maze bytes, and the lists of the parse that take the cell; the parse
// makes one list per cells.json lists key. passageGrid (Task 2) builds, once
// per world, which cells each actor may enter: the passage layer
// (src/config/layers/passage.json) answers per (actor, terrain kind).
"use strict";

import CELLS_JSON from "../config/cells.json" with { type: "json" };
import MAPS from "../config/maps.json" with { type: "json" };
import { own, keyOf } from "./machine/util.js";

export const CELLS = CELLS_JSON;

// a list's item for the cell at (x, y), by the list's shape in cells.json lists
const ITEM_SHAPE = Object.freeze({ key: keyOf, pair: (x, y) => [x, y] });

// a "//" key is a note, not data
const entries = (table) => Object.entries(table).filter(([name]) => !name.startsWith("//"));
const fail = (why) => { throw new Error("cells: " + why); };

// the fields of a kind that name a list, in the order its lists are taken:
// [field, the field's value -> its list name, or undefined if unknown]
const KIND_LISTS = (cells, pickupSets) => [
  ["pickup", (v) => (own.call(pickupSets, v) ? pickupSets[v] : undefined)],
  ["start",  (v) => (own.call(cells.starts, v) ? cells.starts[v] : undefined)],
  ["mark",   (v) => (own.call(cells.marks, v) ? cells.marks[v] : undefined)],
];

// a terrain code is a maze byte: an integer 0..255
const BYTE_MAX = 255;
const isByte = (code) => Number.isInteger(code) && code >= 0 && code <= BYTE_MAX;

// the parse's own fields (sim.js parseLayout): a list of that name would
// overwrite them
const PARSE_FIELDS = Object.freeze(["COLS", "ROWS", "maze"]);
// the lists the sim reads (sim.js createWorld): each must be in cells.json
const SIM_LISTS = Object.freeze(["dots", "energ", "towers", "pawns", "gsawns"]);

// cells (cells.json) + pickupSets (maps.json) -> { kinds, terrainName, wallCode,
// lists, itemOf }; lists: the parse's list names, in cells.json order; itemOf:
// list -> (x, y) -> its item (by the list's shape). A bad name
// throws "cells: ..." naming the bad kind or list (a list named like a parse
// field, or a list the sim reads missing); a terrain code that is not
// a byte or is given to two terrain kinds throws naming the kind.
export function compileCells(cells, pickupSets){
  for (const [list, shape] of entries(cells.lists)){
    if (PARSE_FIELDS.includes(list))
      fail("list " + list + ": the name is the map parse's own field (" + PARSE_FIELDS.join(", ") + ")");
    if (!own.call(ITEM_SHAPE, shape))
      fail("list " + list + ": item shape " + JSON.stringify(shape) + " is neither key nor pair");
  }
  for (const list of SIM_LISTS)
    if (!own.call(cells.lists, list)) fail("no list " + list + " (the sim reads it)");
  const terrainName = [];
  for (const [name, code] of entries(cells.terrain)){
    if (!isByte(code))
      fail("terrain " + name + ": code " + JSON.stringify(code) + " is not an integer 0.." + BYTE_MAX);
    if (terrainName[code] !== undefined)
      fail("terrain " + name + ": code " + code + " is " + terrainName[code] + "'s too");
    terrainName[code] = name;
  }
  const fields = KIND_LISTS(cells, pickupSets);
  const kinds = {};
  for (const [name, row] of entries(cells.kinds)){
    if (!own.call(cells.terrain, row.terrain))
      fail("kind " + name + ": unknown terrain " + JSON.stringify(row.terrain));
    const lists = [];
    for (const [field, listOf] of fields){
      if (!own.call(row, field)) continue;
      const list = listOf(row[field]);
      if (list === undefined || !own.call(cells.lists, list))
        fail("kind " + name + ": unknown " + field + " " + JSON.stringify(row[field]));
      lists.push(list);
    }
    kinds[name] = Object.freeze({ terrain: row.terrain, code: cells.terrain[row.terrain],
                                  lists: Object.freeze(lists) });
  }
  if (!own.call(cells.terrain, "wall")) fail("no terrain wall (a short row is filled with it)");
  return Object.freeze({ kinds: Object.freeze(kinds), terrainName: Object.freeze(terrainName),
                         wallCode: cells.terrain.wall,
                         lists: Object.freeze(entries(cells.lists).map(([list]) => list)),
                         itemOf: Object.freeze(Object.fromEntries(entries(cells.lists)
                           .map(([list, shape]) => [list, ITEM_SHAPE[shape]]))) });
}

export const CELL_KINDS = compileCells(CELLS, MAPS.pickupSets);

// The actors the passage layer has a row for (its objects).
export const ACTORS = Object.freeze(["hero", "ghost"]);

// the grid's byte for an answer of the passage layer; no row (undefined) or
// anything but true/false is an error
const OPEN_BIT = Object.freeze({ true: 1, false: 0 });
const ANSWER_WHY = Object.freeze({ undefined: "no row for" });
function bitOf(actor, kind, answer){
  if (typeof answer === "boolean") return OPEN_BIT[answer];
  throw new Error("passage: " + (ANSWER_WHY[answer] ?? "neither open nor shut for") + " " + actor + " " + kind);
}

// maze (terrain codes, row by row) -> { open: {hero, ghost, every} }, each
// (x, y) -> boolean: false off the map, else the grid's byte. ask(actor,
// terrainKind) -> boolean | undefined is asked once per (actor, terrain kind
// present in the maze), codes in ascending order; every = open for all
// actors. The terrain kind of a code is CELL_KINDS.terrainName's.
export function passageGrid(maze, COLS, ROWS, ask){
  const terrainName = CELL_KINDS.terrainName;
  const codes = [...new Set(maze)].sort((a, b) => a - b);
  const kindOf = (code) => {
    if (terrainName[code] === undefined) throw new Error("passage: maze code " + code + " has no terrain kind");
    return terrainName[code];
  };
  const gridOf = (actor) => {
    const bit = [];
    for (const code of codes){ const kind = kindOf(code); bit[code] = bitOf(actor, kind, ask(actor, kind)); }
    return Uint8Array.from(maze, (code) => bit[code]);
  };
  const grids = Object.fromEntries(ACTORS.map((a) => [a, gridOf(a)]));
  grids.every = Uint8Array.from(maze, (code, i) => (ACTORS.every((a) => grids[a][i] === 1) ? 1 : 0));
  const reader = (g) => (x, y) => x >= 0 && x < COLS && y >= 0 && y < ROWS && g[y * COLS + x] === 1;
  return Object.freeze({ open: Object.freeze(Object.fromEntries(
    Object.entries(grids).map(([who, g]) => [who, reader(g)]))) });
}
