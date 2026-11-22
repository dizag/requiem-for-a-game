// src/plugins/siege/siege-layer.js — the siege layer: its numbers (defaults
// from src/config/numbers.js), its state (fresh, copy, check) and st(w).
import { sumOf } from "../../core/hash.js";
import { DEFAULTS } from "../../config/numbers.js";
import { PERCENT } from "../../core/units.js";

// NEED_PCT, DOT_BACK, TOWER_BACK (ticks), ATTACK_COOL (ms), SHIELD_TICKS and
// AWAY_TICKS (deadMs: relay.resume 15000 ms / 50 ms per tick) are balance numbers:
// the plugin reads them from the world (w.numbers, src/config/numbers.js).
// The exports below are the defaults, for importers (relay, tests).
const { NEED_PCT, DOT_BACK, TOWER_BACK, ATTACK_COOL, SHIELD_TICKS, AWAY_TICKS } = DEFAULTS;
const SIEGE_SEATS = 8;       // structural: shapes the layer, not balance
// the tower count is the map's (maps are data: its T cells, w.towerCells,
// the towers plugin's list in the same order; review I2): flags and
// towerBack have one entry per tower, any count
const towersOf = w => w.towerCells.length;

const isInt = Number.isInteger;
const st = w => (w.layerState && w.layerState.siege) || null;

function fresh(w){
  const owner = isInt(w.ownerSeat) ? w.ownerSeat : -1;
  const n = w.cq && w.cq.start ? w.cq.start.dots.length : 0;
  return {
    flags: new Array(towersOf(w)).fill(owner),
    towerBack: new Array(towersOf(w)).fill(-1),
    dotBack: [],
    eaten: new Array(SIEGE_SEATS).fill(0),
    need: Math.ceil(w.numbers.NEED_PCT * n / PERCENT),
    shield: new Array(SIEGE_SEATS).fill(0),
    away: new Array(SIEGE_SEATS).fill(-1),
    reenter: new Array(SIEGE_SEATS).fill(0),
    on: 0,
  };
}

function copy(s){
  return {
    flags: s.flags.slice(), towerBack: s.towerBack.slice(),
    dotBack: s.dotBack.map(e => [e[0], e[1]]),
    eaten: s.eaten.slice(), need: s.need, shield: s.shield.slice(),
    away: s.away.slice(), reenter: s.reenter.slice(), on: s.on,
  };
}

const intArr = (a, n, ok) => Array.isArray(a) && a.length === n && a.every(v => isInt(v) && ok(v));

const siegeLayer = {
  id: "siege", kind: "EVENT", deps: ["ownership"], modes: ["owned"],
  init(w){ w.layerState.siege = fresh(w); },
  serialize(w){ return copy(st(w)); },
  check(w, d){
    if (!d || typeof d !== "object" ||
        !intArr(d.flags, towersOf(w), v => v >= -1 && v < SIEGE_SEATS) ||
        !intArr(d.towerBack, towersOf(w), v => v >= -1) ||
        !Array.isArray(d.dotBack) ||
        !d.dotBack.every(e => Array.isArray(e) && e.length === 2 && isInt(e[0]) && isInt(e[1])) ||
        !intArr(d.eaten, SIEGE_SEATS, v => v >= 0) ||
        !isInt(d.need) || d.need < 0 ||
        !intArr(d.shield, SIEGE_SEATS, v => v >= 0) ||
        !intArr(d.away, SIEGE_SEATS, v => v >= -1) ||
        !intArr(d.reenter, SIEGE_SEATS, v => v === 0 || v === 1) ||
        (d.on !== 0 && d.on !== 1))
      throw new Error("restore: invalid layer siege");
  },
  restore(w, d){ w.layerState.siege = copy(d); },
  checksum(w){ return sumOf(siegeLayer.serialize(w)); },
};

export { NEED_PCT, DOT_BACK, TOWER_BACK, ATTACK_COOL, SHIELD_TICKS, SIEGE_SEATS, AWAY_TICKS,
         st, fresh, siegeLayer };
