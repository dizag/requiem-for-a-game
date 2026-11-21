// base-holds.cjs — what a hero holds in a round's base snapshot, as the
// relay reads it for SeatMarks (economy T16): kitClearIn (no paid bombs, no
// rescue, no safe window: a zero kit would change nothing) and
// carryClearIn (no package: a carry 0 would change nothing). The hero of a
// seat is the hero with that id (w.heroes[seat], the kit / carry cmds).
// A base that is not a snapshot with these layers is not readable: false.
"use strict";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const layersOf = (base) => (isObj(base) && isObj(base.layers) ? base.layers : null);
// the hero's entry in a by-hero map of a layer: absent and 0 are none
const holds = (map, seat) => Object.hasOwn(map, String(seat)) && map[seat] !== 0;

function kitClearIn(base, seat) {
  const L = layersOf(base);
  if (!L || !isObj(L.bombs) || !isObj(L.mission)) return false;
  const { paid } = L.bombs, { rescue, safe } = L.mission;
  if (![paid, rescue, safe].every(isObj)) return false;
  return !holds(paid, seat) && !holds(rescue, seat) && !Object.hasOwn(safe, String(seat));
}

function carryClearIn(base, seat) {
  const L = layersOf(base);
  if (!L || !isObj(L.mission) || !isObj(L.mission.carry)) return false;
  return !holds(L.mission.carry, seat);
}

module.exports = { kitClearIn, carryClearIn };
