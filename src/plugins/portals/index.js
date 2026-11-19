// portals — world map spec 2026-11-19, Task 2 (plan Rulings R2, R3, R5):
// nobody stands on a portal. The portal is data (Task 1: legend "@", terrain
// portal, open to the hero only); this plugin gives it its rules.
//   Park (R2): the interaction row `enterCell hero portal` (./tables.json)
//   calls portalPark on the tick the hero reaches the portal cell's centre:
//   the hero goes off the board (alive false, moving false: what the seats
//   `away` leaf does) but no seat event fires, so the siege rows do not read
//   it as a leave, and resolveEnd is never asked, so it is no death. The
//   seat is parked with the portal's side.
//   The side of a portal cell is the side (src/config/world.json sides)
//   whose step leads off the board; the portal of a side is the portal cell
//   on that border. Its floor neighbour is the one cell next to it with
//   terrain floor; "heading away" is the heading from the portal to it.
//   Commands (net protocol §6.2, w.applyCmd):
//     portalBack {}         a parked seat cancels: the hero is back on the
//                           floor neighbour of its side's portal, heading
//                           away (want too, so it does not turn back into
//                           the portal), standing; the seat is unparked.
//     portalIn {x, y, how}  (R3) right after the seat's "in", on the same
//                           tick: an alive hero is placed on the floor
//                           neighbour of portal (x, y), heading away,
//                           standing; how is own / enter / transit / attack;
//                           the seat is in `transit` exactly when how is
//                           transit (the truce itself is Task 3).
//     portalOut {}          a parked seat leaves: the seat event "out"
//                           (w.applySys, as core-cmds' exit); unparked and
//                           out of transit.
//   The seat events: the seats layer runs exactly one leaf per event (the
//   siege's or the core's seatFree), so a portals seat row would replace
//   theirs; no plugin hook sees a seat event. So: portalBack, portalOut and
//   portalIn unpark; a parked seat whose hero is alive again (its seat came
//   in or back, by any leaf) is unparked on the next tick (the timers row
//   portalsTidy under the state portalsClock: some seat parked); the
//   siege's own out leaf unparks through w.portalsUnpark (fix round 1). A
//   core out / away for a parked seat outside the siege stays parked until
//   that seat's next in / back / portalOut.
//   The siege (fix round 1, R2): a parked seat counts as present for the
//   siege's end (siegeOn reads w.parked), so park + portalBack leaves the
//   siege on; portalOut ends it the normal leave way.
//   Finisher (R5): in conquest the dot and tower rows are this plugin's
//   (mode conquest, more specific than the base/towers "*"): the same calls
//   as today, then portalsMark notes the hero's seat as `finisher`. The
//   goals' world.dots runs right after at the same centre, so when the
//   standard win fires, finisher is the seat whose move fulfilled it.
//   w.transit(seat) (set onCreate, the powHeld pattern): the seat came in
//   by transit (Ruling R1 reads it in the siege plugin, Task 3);
//   w.parked(seat): the seat is parked; w.portalsUnpark(seat): unpark it.
// The layer `portals` {parked: {seat: side}, finisher: seat | -1, transit:
// sorted seats} is serialized and in wireHash (checksum).
// Pure: no DOM, no time, no w.rnd().
import { sumOf } from "../../core/hash.js";
import { keyXY } from "../../core/machine/util.js";
import { rotateCamTo } from "../../core/machine/lifecycle.js";
import { DIRS } from "../../core/units.js";
import WORLD from "../../config/world.json" with { type: "json" };
// the interaction rows enterCell hero portal -> portalPark, the conquest
// dot / tower rows with portalsMark, the timers row portalsTidy
import tables from "./tables.json" with { type: "json" };

const SIDES = Object.freeze(Object.keys(WORLD.sides));
const HOWS = Object.freeze(["own", "enter", "transit", "attack"]);
const TRANSIT = "transit";
const NOBODY = -1;
const PORTAL = "portal", FLOOR = "floor", TERRAIN = "terrain";

const st = w => w.layerState.portals;
const empty = () => ({ parked: {}, finisher: NOBODY, transit: [] });
const copy = s => ({ parked: { ...s.parked }, finisher: s.finisher, transit: s.transit.slice() });

// the snapshot's shape: every check must hold (all of them, no order)
const isInt = Number.isInteger;
const isSeat = v => isInt(v) && v >= 0;
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const ascending = a => a.every((v, i) => i === 0 || a[i - 1] < v);
const VALID = Object.freeze([
  d => isObj(d),
  d => isObj(d.parked) && Object.entries(d.parked).every(([seat, side]) =>
    String(Number(seat)) === seat && isSeat(Number(seat)) && SIDES.includes(side)),
  d => isInt(d.finisher) && d.finisher >= NOBODY,
  d => Array.isArray(d.transit) && d.transit.every(isSeat) && ascending(d.transit),
]);
// by "the snapshot is valid"
const CHECKED = {
  true:  () => undefined,
  false: () => { throw new Error("restore: invalid layer portals"); },
};

const portalsLayer = {
  id: "portals", kind: "EVENT", deps: ["terrain"],
  init(w){ w.layerState.portals = empty(); },
  serialize(w){ return copy(st(w)); },
  check(w, d){ CHECKED[VALID.every(ok => ok(d ?? null))](); },
  restore(w, d){ w.layerState.portals = copy(d); },
  checksum(w){ return sumOf(portalsLayer.serialize(w)); },
};

// the cell (x, y) has terrain `kind` (w.at: off the map is a wall)
const terrainIs = (w, x, y, kind) => w.at(x, y).some(([layer, k]) => layer === TERRAIN && k === kind);
const onBoard = (w, x, y) => x >= 0 && x < w.COLS && y >= 0 && y < w.ROWS;
// the side of the border a cell lies on: its step leads off the board
const sideOf = (w, x, y) => SIDES.find(s => !onBoard(w, x + WORLD.sides[s][0], y + WORLD.sides[s][1]));
// the portal cell on `side`'s border, null if none (row by row)
function portalOn(w, side){
  for (let y = 0; y < w.ROWS; y++)
    for (let x = 0; x < w.COLS; x++)
      if (terrainIs(w, x, y, PORTAL) && sideOf(w, x, y) === side) return { x, y };
  return null;
}
// a portal's one floor neighbour {x, y, h} (h: the heading from the portal
// to it, DIRS order), null when there is not exactly one
const ONE = { 1: (cells) => cells[0] };
function insideOf(w, p){
  const cells = DIRS.map(([dx, dy], h) => ({ x: p.x + dx, y: p.y + dy, h }))
    .filter(c => terrainIs(w, c.x, c.y, FLOOR));
  return (ONE[cells.length] ?? (() => null))(cells);
}
// the cell a parked seat comes back to (its side's portal's inside), or null
const NO_PORTAL = { true: () => null, false: (w, p) => insideOf(w, p) };
const backCell = (w, side) => { const p = portalOn(w, side); return NO_PORTAL[p === null](w, p); };

// the hero on cell c, heading away from the portal (want too), standing
function placeInside(h, c, scale){
  h.x = c.x * scale; h.y = c.y * scale;
  rotateCamTo(h, c.h);
  h.want = c.h; h.moving = false;
}

const isParked = (w, seat) => Object.hasOwn(st(w).parked, seat);
const unpark = (w, seat) => { delete st(w).parked[seat]; };
const inTransit = (w, seat) => st(w).transit.includes(seat);
// the seat in or out of the transit list (kept sorted, once)
const TRANSIT_SET = {
  true:  (w, seat) => { st(w).transit = [...new Set([...st(w).transit, seat])].sort((a, b) => a - b); },
  false: (w, seat) => { st(w).transit = st(w).transit.filter(s => s !== seat); },
};
const alive = (w, seat) => !!w.heroes[seat] && w.heroes[seat].alive === true;
const isCell = c => !!c && isInt(c.x) && isInt(c.y);

const cmds = {
  portalBack: {
    check(w, seat){ return isParked(w, seat) && !!w.heroes[seat] && backCell(w, st(w).parked[seat]) !== null; },
    apply(w, seat){
      const h = w.heroes[seat];
      placeInside(h, backCell(w, st(w).parked[seat]), w.SCALE);
      h.alive = true;
      unpark(w, seat);
    },
  },
  portalIn: {
    check(w, seat, c){
      return alive(w, seat) && isCell(c) && HOWS.includes(c.how) &&
        terrainIs(w, c.x, c.y, PORTAL) && insideOf(w, c) !== null;
    },
    apply(w, seat, c){
      placeInside(w.heroes[seat], insideOf(w, c), w.SCALE);
      unpark(w, seat);
      TRANSIT_SET[c.how === TRANSIT](w, seat);
    },
  },
  portalOut: {
    check(w, seat){ return isParked(w, seat); },
    apply(w, seat){
      w.applySys(seat, { k: "out" });
      unpark(w, seat);
      TRANSIT_SET.false(w, seat);
    },
  },
};

// the machine's methods (contract fn(acc, env, ...args) -> acc, see
// core/machine/methods.js)
const methods = {
  // interaction enterCell hero portal: off the board, the seat parked with
  // the portal's side (no seat event, no death)
  portalPark(acc, { world: w, ctx }){
    const h = ctx.subj.a, [x, y] = keyXY(ctx.key);
    h.alive = false; h.moving = false;
    st(w).parked[h.id] = sideOf(w, x, y);
    return acc;
  },
  // the conquest dot / tower rows, after today's calls: the seat that took it
  portalsMark(acc, { world: w, ctx }){
    st(w).finisher = ctx.subj.a.id;
    return acc;
  },
  // timers world.tick (state portalsClock): a parked seat whose hero is
  // alive again came in or back by a seat event: no longer parked
  portalsTidy(acc, { world: w }){
    for (const seat of Object.keys(st(w).parked).map(Number))
      if (alive(w, seat)) unpark(w, seat);
    return acc;
  },
};

// the check the state portalsClock names: some seat is parked
const checks = {
  portalsAnyParked: w => !!st(w) && Object.keys(st(w).parked).length > 0,
};

const hooks = {
  onCreate(w){
    w.transit = (seat) => inTransit(w, seat);
    w.parked = (seat) => isParked(w, seat);
    w.portalsUnpark = (seat) => unpark(w, seat);
  },
};

export default {
  id: "portals", version: 1,
  layers: [portalsLayer],
  kinds: [],
  tables,
  methods,
  checks,
  templates: [],
  hooks,
  cmds,
};
