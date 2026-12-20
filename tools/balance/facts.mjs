// facts.mjs — the one part of the balance check that knows where the game
// keeps its numbers. It returns plain facts; the measures know no game file.
import { createRequire } from "node:module";
import { DEFAULTS } from "../../src/config/numbers.js";
import { bankedOf } from "../../src/config/wallet-rate.js";
import { parseLayout } from "../../src/core/index.js";
import { CATALOG } from "../../src/plugins/artifacts/catalog.js";
import { fresh } from "../../src/plugins/artifacts/pack.js";
import { quote, unitPrice } from "../../src/plugins/market/price.js";
import WORLD from "../../src/config/world.json" with { type: "json" };

const require = createRequire(import.meta.url);
const { loadMap } = require("../maps.cjs");
const { ITEMS, priceOf } = require("../../server/mission/shop-items.cjs");

const MANY_MAZES = 1000;          // enough held mazes for the lowest market fee
const START_HP = DEFAULTS.HERO_HP;

const mapsOf = (nums) => [...new Set(WORLD.forms.map((f) => f.map))]
  .map((name) => ({ name, dots: parseLayout(loadMap(name)).dots.length }))
  .map((m) => ({ ...m, income: bankedOf(m.dots * nums.SCORE_DOT, m.name, nums) }));

const waresOf = (nums) => Object.entries(ITEMS).map(([name, it]) => ({
  name, price: priceOf(it, nums), marketPrice: it.field === "pack" ? unitPrice(it.type) : null,
}));

// what one swap gives (worth) and takes (paid: the thing given + the points),
// at list prices, for every pair, for one piece and for a full trade lot
function swapsOf(nums) {
  const lots = (type) => [...new Set([1, CATALOG.types[type].count ?? 1])];
  return CATALOG.names.flatMap((give) => lots(give).flatMap((count) => CATALOG.names.map((take) => {
    const kit = { pack: [{ type: give, count, ...wearOf(give) }], hp: START_HP, rescue: 0 };
    const q = quote(kit, give, take, MANY_MAZES, nums);
    return q.refused ? null : { worth: q.takes * unitPrice(take), paid: q.gives * unitPrice(give) + q.cost };
  }))).filter(Boolean);
}
const wearOf = (type) => { const f = fresh(CATALOG, type); return { left: f.left, hp: f.hp }; };

const pace = (n, who) => ({ base: n[who + "_PACE"], every: n[who + "_EVERY"], by: n[who + "_BY"], min: n[who + "_MIN"] });

export function readFacts(nums = DEFAULTS) {
  return {
    maps: mapsOf(nums),
    wares: waresOf(nums),
    fee: { base: nums.TRANSIT_FEE, max: nums.TRANSIT_FEE_MAX },
    mission: { perSquare: nums.MISSION_PER_SQUARE, distMin: nums.MISSION_DIST_MIN, distMax: nums.MISSION_DIST_MAX },
    swaps: swapsOf(nums),
    hero: pace(nums, "HERO"),
    ghost: pace(nums, "GHOST"),
  };
}
