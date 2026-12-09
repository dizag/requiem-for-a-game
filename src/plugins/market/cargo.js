// cargo.js — Market part 2, T6: what a courier may carry (pure, no I/O, ESM
// so the relay require()s it and the page imports it, as for price.js).
// Only FULL pieces travel: a slot's current piece is the one that may be
// worn (left / hp not those of fresh()), and it stays with its owner.
//   sendable(kit, type, cat = CATALOG) -> how many full pieces the kit may
//     send: count - 1 with a worn current piece, else count; 0 without the
//     slot or for a type the catalog does not know.
import { CATALOG } from "../artifacts/catalog.js";
import { fresh } from "../artifacts/pack.js";

const slotOf = (kit, type) =>
  (kit && Array.isArray(kit.pack) ? kit.pack.find((s) => s && s.type === type && s.count > 0) : null) || null;
const isWorn = (cat, s) => {
  const f = fresh(cat, s.type);
  return s.left !== f.left || s.hp !== f.hp;
};
const WORN = { true: 1, false: 0 };

export function sendable(kit, type, cat = CATALOG) {
  const s = slotOf(kit, type);
  return s && Object.hasOwn(cat.types, type) ? s.count - WORN[isWorn(cat, s)] : 0;
}
