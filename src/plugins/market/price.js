// price.js — Market T5: the swap price and kit math (pure, no I/O, ESM so
// the relay require()s it and the page imports it, as for catalog.js).
//
// unitPrice(type) -> price / count (count 1 by default); null without price.
// feePctOf(held, nums) -> int: the fee (on the taken item's price) falls per
//   maze held, to a floor.
// quote(kit, give, take, held, nums) -> {cost, gives, takes} | {refused: key}.
// swapKit(kit, give, take) -> a new kit: `gives` pieces out of the give slot
//   (the last first, as KitBook.takeOne), one `take` piece in through addTo.
// takeOne itself is a KitBook method over the store (CJS, not importable
// here); the slot arithmetic it does (count - 1, splice at 0) is repeated
// below on a copied pack.
import { CATALOG } from "../artifacts/catalog.js";
import { addTo, fresh } from "../artifacts/pack.js";

const own = Object.prototype.hasOwnProperty;
const rowOf = (type) => (typeof type === "string" && own.call(CATALOG.types, type) ? CATALOG.types[type] : null);
const countOf = (row) => (own.call(row, "count") ? row.count : 1);
const priced = (type) => { const r = rowOf(type); return r !== null && typeof r.price === "number"; };
const slotOf = (kit, type) => kit.pack.find((s) => s.type === type && s.count > 0);

export function unitPrice(type) {
  const row = rowOf(type);
  return row && typeof row.price === "number" ? row.price / countOf(row) : null;
}

// whole points for n pieces of a type, rounded up in the player's favour; null without price
export const worthOf = (type, n) => { const r = rowOf(type); return r && typeof r.price === "number" ? Math.ceil(n * r.price / countOf(r)) : null; };

export const feePctOf = (held, nums) =>
  Math.max(nums.MARKET_FEE_MIN_PCT, nums.MARKET_FEE_PCT - nums.MARKET_FEE_STEP_PCT * held);

const givesOf = (slot) => Math.min(countOf(CATALOG.types[slot.type]), slot.count);

const copyPack = (pack) => pack.map((s) => ({ ...s }));

// the pack after `gives` pieces of `give` left it
function without(pack, give, gives) {
  const out = copyPack(pack);
  const i = out.findIndex((s) => s.type === give && s.count > 0);
  out[i].count -= gives;
  if (out[i].count === 0) out.splice(i, 1);
  return out;
}

// [key, holds(ctx)]: checked in order, the first that does not hold refuses
const REFUSALS = [
  ["refused.marketItem", (c) => priced(c.give) && priced(c.take)],
  ["refused.marketSame", (c) => c.give !== c.take],
  ["refused.marketGive", (c) => slotOf(c.kit, c.give) !== undefined],
  ["refused.marketMax", (c) => {
    const slots = without(c.kit.pack, c.give, givesOf(slotOf(c.kit, c.give)));
    return addTo(slots, CATALOG, c.take, countOf(CATALOG.types[c.take])) === 0;
  }],
];

// wear of the current piece as [num, den] (1/1 when nothing wears)
const WEAR_FIELDS = ["left", "hp"];
function wearOf(slot) {
  const f = fresh(CATALOG, slot.type);
  return WEAR_FIELDS
    .filter((k) => f[k] !== null && slot[k] !== null && slot[k] !== undefined)
    .map((k) => [slot[k], f[k]])
    .reduce((m, w) => (w[0] * m[1] < m[0] * w[1] ? w : m), [1, 1]);
}

// floor(sum(price * share / count)): one division, at the end
function giveValue(slot, gives) {
  const row = CATALOG.types[slot.type];
  const whole = gives === slot.count;
  const [n, d] = whole ? wearOf(slot) : [1, 1];
  const fullPieces = whole ? gives - 1 : gives;
  return Math.floor((row.price * (fullPieces * d + (whole ? n : 0))) / (d * countOf(row)));
}

export function quote(kit, give, take, held, nums) {
  const ctx = { kit, give, take };
  const bad = REFUSALS.find(([, holds]) => !holds(ctx));
  if (bad) return { refused: bad[0] };
  const slot = slotOf(kit, give);
  const gives = givesOf(slot);
  const price = CATALOG.types[take].price;
  const pct = feePctOf(held, nums);
  const cost = Math.max(0, Math.ceil(price - giveValue(slot, gives))) + Math.ceil((price * pct) / 100);
  return { cost, gives, takes: countOf(CATALOG.types[take]) };
}

// runs only after quote() passed: no give slot throws; overflow is not checked here
export function swapKit(kit, give, take) {
  const gives = givesOf(slotOf(kit, give));
  const pack = without(kit.pack, give, gives);
  addTo(pack, CATALOG, take, countOf(CATALOG.types[take]));
  return { ...kit, pack };
}
