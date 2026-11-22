// shop-nums.cjs — the shop's numbers (artifacts T1): numbers.js DEFAULTS
// plus the bomb's price and cap, which moved from config.json
// (shop.bombPrice, bombs.max) to the artifacts catalog
// (src/config/artifacts.json types.bombs price / max). Shop, KitBook's
// callers and PlayerMove read SHOP_BOMB_PRICE / BOMB_MAX from here, so the
// relay and the page cap a kit with one number. Task 10 rewrites the shop.
"use strict";

const { DEFAULTS } = require("../../src/config/numbers.js");
const { CATALOG } = require("../../src/plugins/artifacts/catalog.js");

const SHOP_NUMS = Object.freeze({ ...DEFAULTS,
  SHOP_BOMB_PRICE: CATALOG.types.bombs.price, BOMB_MAX: CATALOG.types.bombs.max });

module.exports = { SHOP_NUMS };
