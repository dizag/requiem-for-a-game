// shop-nums.cjs — the relay's shop and kit numbers: numbers.js DEFAULTS
// (SHOP_RESCUE_PRICE / SHOP_RESCUE_MAX, HERO_HP / HERO_HP_MAX). A ware's
// price and cap in the backpack are the artifacts catalog's own (its type
// row's price / max, shop-items.cjs; artifacts T10), never a number here.
"use strict";

const { DEFAULTS } = require("../../src/config/numbers.js");

const SHOP_NUMS = Object.freeze({ ...DEFAULTS });

module.exports = { SHOP_NUMS };
