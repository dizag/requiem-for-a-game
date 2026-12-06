// tempo.js — maze tempo arithmetic (spec 2026-12-06), shared by the relay
// and the page. A maze's tempo is a speed percent for heroes and ghosts:
//   final = the map's base x every add x the owner's slider
// The base per map is a row of numbers-table.js whose path is
// "tempo.base.<map name>" (no second list of map names here); the adds
// (events, artifacts — later) are an empty list for now; the slider is the
// owner's, kept on the world square.
// Pure: no DOM, no Math.random, no time, no fs.
"use strict";

import { DEFAULTS } from "./numbers.js";
import { TABLE } from "./numbers-table.js";

// the neutral percent: a maze at 100 runs at the normal speed
export const TEMPO_PCT = 100;

const BASE_AT = "tempo.base.";
// {map name: the number's key}, from the table's own paths
const BASE_KEY = Object.freeze(Object.fromEntries(Object.entries(TABLE)
  .filter(([, e]) => e.at.startsWith(BASE_AT))
  .map(([k, e]) => [e.at.slice(BASE_AT.length), k])));
const own = Object.prototype.hasOwnProperty;

// The base percent of a map; TEMPO_PCT for a map with no row.
export function tempoBase(form, nums = DEFAULTS) {
  return own.call(BASE_KEY, form) ? nums[BASE_KEY[form]] : TEMPO_PCT;
}

// The final percent of a maze on map `form` whose owner's slider is
// `slider` (null / undefined = no slider = TEMPO_PCT), rounded.
export function tempoOf(form, slider, nums = DEFAULTS, adds = []) {
  const withAdds = adds.reduce((v, a) => v * a / TEMPO_PCT, tempoBase(form, nums));
  return Math.round(withAdds * (slider ?? TEMPO_PCT) / TEMPO_PCT);
}

// true when `v` is a value the owner's slider may take.
export function sliderFits(v, nums = DEFAULTS) {
  return Number.isInteger(v) && v >= nums.TEMPO_MIN && v <= nums.TEMPO_MAX
    && v % nums.TEMPO_STEP === 0;
}
