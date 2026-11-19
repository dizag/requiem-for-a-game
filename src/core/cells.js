// cells.js — cells are data (src/config/cells.json): what each map kind puts
// in each layer. compileCells turns the JSON into the table the map parse
// (sim.js parseLayout) reads: per kind its terrain name, the terrain code in
// the maze bytes, and the lists of the parse that take the cell.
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

// cells (cells.json) + pickupSets (maps.json) -> { kinds, terrainName, wallCode };
// a bad name throws "cells: ..." naming the bad kind or list
export function compileCells(cells, pickupSets){
  for (const [list, shape] of entries(cells.lists))
    if (!own.call(ITEM_SHAPE, shape))
      fail("list " + list + ": item shape " + JSON.stringify(shape) + " is neither key nor pair");
  const terrainName = [];
  for (const [name, code] of entries(cells.terrain)) terrainName[code] = name;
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
                         wallCode: cells.terrain.wall });
}

export const CELL_KINDS = compileCells(CELLS, MAPS.pickupSets);

// what list `list` holds for the cell at (x, y): a cell key, or the pair [x, y]
export const listItem = (list, x, y) => ITEM_SHAPE[CELLS.lists[list]](x, y);
