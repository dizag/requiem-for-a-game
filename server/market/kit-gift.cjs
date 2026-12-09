// kit-gift.cjs — whole pieces in and out of a player's pack (Market part 2,
// T3: a courier mission's cargo). Only FULL pieces travel: the slot's current
// piece is the one that may be worn (left / hp not those of fresh()), and it
// stays with its owner.
//   sendable(kit, type)        -> how many full pieces the kit may send
//   takeFull(kits, pid, type, n) -> true when n full pieces left the pack
//     (count - n; the current piece's wear stays; an emptied slot goes); false,
//     nothing changed, when n is not a count of 1..sendable
//   giftTo(kits, pid, type, n) -> how many were given: up to the row's max;
//     through kits.add, and stamped on a live seat (as the Shop's give)
"use strict";

const { CATALOG } = require("../../src/plugins/artifacts/catalog.js");
const { fresh } = require("../../src/plugins/artifacts/pack.js");

const slotOf = (kit, type) => (kit && kit.pack.find((s) => s.type === type && s.count > 0)) || null;
const isWorn = (s) => {
  const f = fresh(CATALOG, s.type);
  return s.left !== f.left || s.hp !== f.hp;
};
const WORN = { true: 1, false: 0 };
const capOf = (type) => (Object.hasOwn(CATALOG.types[type], "max") ? CATALOG.types[type].max : Number.MAX_SAFE_INTEGER);

function sendable(kit, type) {
  const s = slotOf(kit, type);
  return s ? s.count - WORN[isWorn(s)] : 0;
}

function takeFull(kits, pid, type, n) {
  const kit = kits.kitOf(pid);
  if (!Number.isSafeInteger(n) || n < 1 || n > sendable(kit, type)) return false;
  const s = slotOf(kit, type);
  s.count -= n;
  if (s.count === 0) kit.pack.splice(kit.pack.indexOf(s), 1);
  kits.save(pid, kit);
  return true;
}

function giftTo(kits, pid, type, n) {
  const held = (slotOf(kits.kitOf(pid), type) || { count: 0 }).count;
  const given = Math.max(0, Math.min(n, capOf(type) - held));
  if (given === 0) return 0;
  kits.add(pid, { type, count: given });
  const at = kits.seatOf(pid);
  if (at) kits.giveAt(at.r, at.seat, { type, count: given });
  return given;
}

module.exports = { sendable, takeFull, giftTo };
