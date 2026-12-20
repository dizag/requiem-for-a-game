// wallet-rate.js — owner 2026-12-20: what a maze's score is worth in the
// wallet, so a big maze pays about as much as a small one. The percent per
// map is "wallet.rate.<map name>" in config.json. Shared by the relay (it
// adds the points) and the page (the points line): both show one number.
// The score itself (SCORE, the core) does not change.
"use strict";

import { DEFAULTS } from "./numbers.js";
import { perMap } from "./per-map.js";

const WHOLE_PCT = 100;   // a map with no row: the score as it is
const rateOf = perMap("wallet.rate.", WHOLE_PCT);

// the wallet points of `score` made on `map`, rounded
export const bankedOf = (score, map, nums = DEFAULTS) =>
  Math.round(score * rateOf(map, nums) / WHOLE_PCT);
