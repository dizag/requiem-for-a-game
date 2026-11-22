// pack-check.cjs — checkPack: a pack and a hero's hp from outside the
// relay's book (an agreed {k:"pack"} report, a stored kit) made fit for it
// (artifacts plan Task 10, spec §6.9 "Проверка на сървъра"). It is the
// world's own rule (src/plugins/artifacts/catalog.js cleanPack, which the
// page runs on a kit): unknown types and bad counts dropped, counts capped
// at the row's max, left / hp clamped to the full piece, hp clamped to
// 1..HERO_HP_MAX (not an integer: HERO_HP). The numbers are the relay's
// (shop-nums.cjs: numbers.js DEFAULTS), so the book and a page on the
// default rules clamp alike. A fresh copy; the input is not changed.
"use strict";

const { cleanPack } = require("../../src/plugins/artifacts/catalog.js");
const { SHOP_NUMS } = require("./shop-nums.cjs");

const heroOf = (nums) => ({ hp: nums.HERO_HP, hpMax: nums.HERO_HP_MAX });

// (cat, pack, hp, nums?) -> {pack, hp}
const checkPack = (cat, pack, hp, nums = SHOP_NUMS) => cleanPack(cat, pack, hp, heroOf(nums));

module.exports = { checkPack };
