// base-holds.cjs — what a hero holds in a round's base snapshot, as the
// relay reads it for SeatMarks (economy T16): kitClearIn (an empty pack,
// no rescue, no safe window: a zero kit would change nothing) and
// carryClearIn (no package: a carry 0 would change nothing). The hero of a
// seat is the hero with that id (w.heroes[seat], the kit / carry cmds).
// A base that is not a snapshot with these layers is not readable: false.
// Artifacts T10: a zero kit also sets hp HERO_HP and sel 0, so the seat is
// clear only when its hero's hp is HERO_HP and its sel is 0 (none: 0).
"use strict";

const { DEFAULTS } = require("../../src/config/numbers.js");

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const layersOf = (base) => (isObj(base) && isObj(base.layers) ? base.layers : null);
// the hero's entry in a by-hero map of a layer: absent and 0 are none
const holds = (map, seat) => Object.hasOwn(map, String(seat)) && map[seat] !== 0;

// artifacts T9: the kit is the hero's backpack (the artifacts layer's
// pack; never the floor piles): any slot in the seat's pack is held
const packHolds = (pack, seat) => Array.isArray(pack[seat]) && pack[seat].length > 0;

// the seat's hero (the actors layer's hero with id seat), or null
const heroIn = (L, seat) => (isObj(L.actors) && Array.isArray(L.actors.he)
  ? L.actors.he.find((h) => isObj(h) && h.id === seat) || null : null);
const fullHp = (L, seat) => { const h = heroIn(L, seat); return h !== null && h.hp === DEFAULTS.HERO_HP; };
const selZero = (sel, seat) => !Object.hasOwn(sel, String(seat)) || sel[seat] === 0;

function kitClearIn(base, seat) {
  const L = layersOf(base);
  if (!L || !isObj(L.artifacts) || !isObj(L.mission)) return false;
  const { pack, sel } = L.artifacts, { rescue, safe } = L.mission;
  if (![pack, sel, rescue, safe].every(isObj)) return false;
  return !packHolds(pack, seat) && selZero(sel, seat) && fullHp(L, seat) &&
         !holds(rescue, seat) && !Object.hasOwn(safe, String(seat));
}

function carryClearIn(base, seat) {
  const L = layersOf(base);
  if (!L || !isObj(L.mission) || !isObj(L.mission.carry)) return false;
  return !holds(L.mission.carry, seat);
}

module.exports = { kitClearIn, carryClearIn };
