// shop-items.cjs — the shop's wares (economy plan Task 9; artifacts plan
// Task 10, spec §6.9): every artifacts catalog type with `shop: true` (Market T1: a price alone
// no longer makes a ware) is a
// ware {field:"pack", type, price}, price = the row's shopPrice for ONE piece, named by its type, that goes into the
// backpack (capped at the row's max; no max: no cap); `rescue` stays its
// own kit field, priced and capped by numbers.js (SHOP_RESCUE_PRICE,
// SHOP_RESCUE_MAX). KitBook and Shop read the same table, so a new ware is
// `shop: true` on a priced type in src/config/artifacts.json (Market final
// fix M2: every type has a price now; the market trades them all).
// A kit is {pack, hp, rescue}: the backpack (pack.js slots), the hero's
// life points and the paid rescues; ZERO_KIT is the kit of nobody.
"use strict";

const { CATALOG } = require("../../src/plugins/artifacts/catalog.js");
const { addTo } = require("../../src/plugins/artifacts/pack.js");
const { DEFAULTS } = require("../../src/config/numbers.js");

const own = Object.prototype.hasOwnProperty;
const NONE = 0;

const typeItem = (type) => Object.freeze({ field: "pack", type, price: CATALOG.types[type].shopPrice });
const ITEMS = Object.freeze({
  ...Object.fromEntries(CATALOG.names.filter((n) => CATALOG.types[n].shop === true)
    .map((n) => [n, typeItem(n)])),
  rescue: Object.freeze({ field: "rescue", price: "SHOP_RESCUE_PRICE", max: "SHOP_RESCUE_MAX" }),
});

// old names a page may still send -> the ware's name (follow-up 2026-11-22:
// a page from before artifacts T10 asks for "bomb")
const ALIASES = Object.freeze({ bomb: "bombs" });
const nameOf = (item) => (Object.hasOwn(ALIASES, item) ? ALIASES[item] : item);
// the row of `item` (or of the ware it is an alias of), or null (an unknown
// name, "__proto__" and the like)
const itemOf = (item) => (typeof item === "string" && Object.hasOwn(ITEMS, nameOf(item)) ? ITEMS[nameOf(item)] : null);

// a kit with nothing in it
const ZERO_KIT = Object.freeze({ pack: Object.freeze([]), hp: DEFAULTS.HERO_HP, rescue: 0 });
// what an account without a kit adds to a merge: nothing (hp 0, so the
// guest's kit moves as it is; ZERO_KIT's start hp would be added on top)
const NO_KIT = Object.freeze({ pack: Object.freeze([]), hp: 0, rescue: 0 });

const slotOf = (kit, type) => kit.pack.find((s) => s.type === type) || null;
const capOf = (type) => (own.call(CATALOG.types[type], "max") ? CATALOG.types[type].max : Number.MAX_SAFE_INTEGER);

// field -> how a ware of that field is priced, capped, held and given
const FIELDS = Object.freeze({
  pack: Object.freeze({
    price: (it) => it.price,
    max: (it) => capOf(it.type),
    held: (kit, it) => (slotOf(kit, it.type) || { count: NONE }).count,
    give: (it, n) => ({ type: it.type, count: n }),
  }),
  rescue: Object.freeze({
    price: (it, nums) => nums[it.price],
    max: (it, nums) => nums[it.max],
    held: (kit) => kit.rescue,
    give: (it, n) => ({ rescue: n }),
  }),
});

const priceOf = (it, nums) => FIELDS[it.field].price(it, nums);
const maxOf = (it, nums) => FIELDS[it.field].max(it, nums);
const heldIn = (kit, it) => FIELDS[it.field].held(kit, it);
// a give of n of one ware: {type, count} or {rescue} (the give command's fields)
const giveOf = (it, n) => FIELDS[it.field].give(it, n);

// a deep copy of a kit; its slots are {type, count, left, hp} (a page's
// `on`, pack.js, never goes into a kit: a kit's slots start off)
const copyKit = (kit) => ({ pack: kit.pack.map((s) => ({ type: s.type, count: s.count, left: s.left, hp: s.hp })),
                            hp: kit.hp, rescue: kit.rescue });

// by "the give names a type": into the pack (addTo: stacked, capped)
const ADD_TYPE = {
  true:  (kit, give) => { addTo(kit.pack, CATALOG, give.type, give.count); },
  false: () => undefined,
};
const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
const isTypeGive = (g) => typeof g.type === "string" && own.call(CATALOG.types, g.type) && isCount(g.count);
// a kit plus a give {type?, count?, rescue?} -> a new kit
function addGive(kit, give) {
  const out = copyKit(kit);
  ADD_TYPE[isTypeGive(give)](out, give);
  out.rescue += isCount(give.rescue) ? give.rescue : NONE;
  return copyKit(out);
}

// two kits as one (PlayerMove: a guest's kit joins the account's): a's
// slots stacked onto b's (addTo: capped at each row's max, a new slot
// keeps a's left / hp), the two hp summed and capped at nums' HERO_HP_MAX,
// the rescues summed and capped at nums' SHOP_RESCUE_MAX -> a new kit
function mergeKits(a, b, nums) {
  const out = copyKit(b);
  for (const s of a.pack) addTo(out.pack, CATALOG, s.type, s.count, s.left, s.hp);
  out.hp = Math.min(a.hp + b.hp, nums.HERO_HP_MAX);
  out.rescue = Math.min(a.rescue + b.rescue, nums.SHOP_RESCUE_MAX);
  return copyKit(out);
}

module.exports = { ITEMS, ALIASES, itemOf, ZERO_KIT, NO_KIT, priceOf, maxOf, heldIn, giveOf, copyKit, addGive, mergeKits };
