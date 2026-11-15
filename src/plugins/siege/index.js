// siege — the owned maze under attack (siege spec §7.1, plan Task 12).
// This task lays the ground only: the numbers, the `siege` layer and
// siegeOn(w); the rules that use them come in the later tasks.
//   flags[i]     seat holding tower i's flag (-1 = none); owner at start
//   towerBack[i] tick tower i comes back (-1 = not coming back)
//   dotBack      [[key, tick], ...]: eaten dots and the tick each returns
//   eaten[seat]  dots each seat has eaten in this siege
//   need         dots an attacker must eat: ceil(NEED_PCT% of start dots)
//   shield[seat] shield ticks left per seat
// The layer is built in the conquest/owned family (modes ["owned"]: a
// conquest world becomes owned at runtime through `own`, so it carries the
// layer from creation) and is reset by onEnterOwned, the one point both
// `own` and owned:true pass through.
// Pure: no DOM, no Math.random, no time.
import { sumOf } from "../../core/hash.js";

const NEED_PCT = 75;
const DOT_BACK = 400;        // ticks
const TOWER_BACK = 600;      // ticks
const ATTACK_COOL = 30000;   // ms
const SHIELD_TICKS = 60;
const SIEGE_SEATS = 8;
const TOWERS = 4;

const isInt = Number.isInteger;
const st = w => (w.layerState && w.layerState.siege) || null;

function fresh(w){
  const owner = isInt(w.ownerSeat) ? w.ownerSeat : -1;
  const n = w.cq && w.cq.start ? w.cq.start.dots.length : 0;
  return {
    flags: new Array(TOWERS).fill(owner),
    towerBack: new Array(TOWERS).fill(-1),
    dotBack: [],
    eaten: new Array(SIEGE_SEATS).fill(0),
    need: Math.ceil(NEED_PCT * n / 100),
    shield: new Array(SIEGE_SEATS).fill(0),
  };
}

function copy(s){
  return {
    flags: s.flags.slice(), towerBack: s.towerBack.slice(),
    dotBack: s.dotBack.map(e => [e[0], e[1]]),
    eaten: s.eaten.slice(), need: s.need, shield: s.shield.slice(),
  };
}

const intArr = (a, n, ok) => Array.isArray(a) && a.length === n && a.every(v => isInt(v) && ok(v));

const siegeLayer = {
  id: "siege", kind: "EVENT", deps: ["ownership"], modes: ["owned"],
  init(w){ w.layerState.siege = fresh(w); },
  serialize(w){ return copy(st(w)); },
  check(w, d){
    if (!d || typeof d !== "object" ||
        !intArr(d.flags, TOWERS, v => v >= -1 && v < SIEGE_SEATS) ||
        !intArr(d.towerBack, TOWERS, v => v >= -1) ||
        !Array.isArray(d.dotBack) ||
        !d.dotBack.every(e => Array.isArray(e) && e.length === 2 && isInt(e[0]) && isInt(e[1])) ||
        !intArr(d.eaten, SIEGE_SEATS, v => v >= 0) ||
        !isInt(d.need) || d.need < 0 ||
        !intArr(d.shield, SIEGE_SEATS, v => v >= 0))
      throw new Error("restore: invalid layer siege");
  },
  restore(w, d){ w.layerState.siege = copy(d); },
  checksum(w){ return sumOf(siegeLayer.serialize(w)); },
};

// true when someone other than the owner is in the owned maze
function siegeOn(w){
  return w.mode === "owned" && w.heroes.some(h => h.alive && h.id !== w.ownerSeat);
}

const hooks = {
  // own and owned:true both end here: the siege starts from nothing
  onEnterOwned(w){ if (st(w)) w.layerState.siege = fresh(w); },
};

export default {
  id: "siege", version: 1,
  dims: [],
  layers: [siegeLayer],
  kinds: [],
  rules: [],
  actions: {},
  templates: [],
  hooks,
};

export { NEED_PCT, DOT_BACK, TOWER_BACK, ATTACK_COOL, SHIELD_TICKS, SIEGE_SEATS, siegeOn };
