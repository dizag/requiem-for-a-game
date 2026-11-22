// shop-items.cjs — the shop's two wares (economy plan, Task 9): each item's
// field in a kit and the numbers (shop-nums.cjs: src/config/numbers.js and,
// for the bomb, the artifacts catalog) that price and cap it. KitBook and
// Shop read the same table, so a new ware is one row here.
"use strict";

const ITEMS = Object.freeze({
  bomb:   Object.freeze({ field: "bombs",  price: "SHOP_BOMB_PRICE",   max: "BOMB_MAX" }),
  rescue: Object.freeze({ field: "rescue", price: "SHOP_RESCUE_PRICE", max: "SHOP_RESCUE_MAX" }),
});

// the row of `item`, or null (an unknown name, "__proto__" and the like)
const itemOf = (item) => (typeof item === "string" && Object.hasOwn(ITEMS, item) ? ITEMS[item] : null);

// a kit with nothing in it
const ZERO_KIT = Object.freeze({ bombs: 0, rescue: 0 });

module.exports = { ITEMS, itemOf, ZERO_KIT };
