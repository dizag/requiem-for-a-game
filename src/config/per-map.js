// per-map.js — a number that differs per map. Its rows in numbers-table.js
// have the path "<prefix><map name>" (no second list of map names).
// perMap(prefix, other) -> (map, nums) -> the map's number, `other` for a
// map with no row. Pure: no DOM, no fs.
"use strict";

import { DEFAULTS } from "./numbers.js";
import { TABLE } from "./numbers-table.js";

export function perMap(prefix, other) {
  const keyOf = new Map(Object.entries(TABLE)
    .filter(([, e]) => e.at.startsWith(prefix))
    .map(([k, e]) => [e.at.slice(prefix.length), k]));
  return (map, nums = DEFAULTS) => (keyOf.has(map) ? nums[keyOf.get(map)] : other);
}
