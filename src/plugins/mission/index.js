// mission — economy plan 2026-11-21, Task 2: the package pickup, the hero's
// "carries" flag, the drop on death and the relay's package commands. The
// relay keeps the missions (who, where to, reward); the maze game only
// knows "a package lies here" and "this hero carries one" (spec, core
// changes). Missions run in every mode (the layer has no `modes`).
//   The package: a pickup kind of src/config/maps.json (pickupSets.package,
// held in this layer's set w.parcels). It is in pickupSets only, never in
// pickups: it never spawns at random; only the relay places it (pkgPlace).
// A package cell is claimed through the spawn row cell.kind (state
// parcelCell, kind "package", as the bombs' box, pre-flight F9), so random
// pickups never land on one (spawn.js kindAt / PICKUP_SETS) and
// heroAtCenter fires `enterCell hero package`: takeFreeHanded. A hero that
// already carries walks over it and nothing happens (owner 2026-12-06: the
// old swap ended the first mission with "the package is gone"); the package
// stays on its cell, no report.
//   A carrier's death (hook onHeroDie, after the lifecycle's hero.die):
// the package lies on the nearest free cell from the death cell, the flag
// clears.
// The layer `mission` {carry: {[heroId]: 1} (0 = no entry), rescue:
// {[heroId]: n} and safe: {[heroId]: tickEnd} (Task 4: rescue.js), parcels:
// Set (w.parcels; sorted keys in the snapshot)} is serialized and in
// wireHash (checksum).
// Reports (Task 5 adds w.reports; until then a world without it drops them):
//   {k:"pkgTaken", seat, x, y, drop:null}          a free-handed hero took a
//                                                   package (drop: the old
//                                                   swap's cell, null now);
//   {k:"pkgDropped", seat, x, y}                    a carrier's package fell
//                                                   (death, pkgDrop);
//   {k:"pkgPlaced", ref:"x,y", x, y}               pkgPlace landed (x = y =
//                                                   -1: no free cell);
//   {k:"carried", seat, alive}                      carry set to 1;
//   {k:"atGoal", seat}                              the carrier reached the
//                                                   goal cell (goal.js).
// Relay-only commands (net §6.2 cmds {k: {check, apply}}; the relay stamps
// them, RELAY_ONLY is Task 5's): pkgPlace{x,y}, pkgDrop{seat}, pkgClear{x,y},
// carry{seat,on,gx?,gy?} (gx, gy: the delivery's goal cell, goal.js). Every check refuses a seat out of range, a non-integer
// cell or a cell off the maze. pkgDrop drops at that hero's cell, alive or
// not, whatever its flag (pre-flight F6: the relay knows it carries); carry
// sets the flag absolutely (F7: stamped on every join).
//   Task 3, the shop's kit: kit{seat, rescue} sets the hero's rescues
// absolutely (stamped on every join, it overwrites a stale snapshot) and
// ends the rescue's safe window (rescue.js clearSafe: a rebased clock must
// not inherit an old end tick); give{seat, rescue} adds to them, capped at
// shop.rescueMax; the cut reports {k:"capped", seat, item:"rescue",
// ref:"rescue", n:cut}, not refunded here (pre-flight F19: it stays in the
// relay's kit). Both refuse a negative or non-integer count (give: a
// missing rescue is none). Artifacts Task 9: the same commands carry the
// pack and hp, which the artifacts plugin reads (relay-cmds.js); both
// entries are `shared` (plugins.js merges them: every check must allow
// it, artifacts applies first). The rescue count is this layer's `rescue`,
// keyed as `carry` (rescue.js).
//   Task 4, the rescue: the state rescued (rescue > 0) spares a death in the
// lifecycle's hero.spare (useRescue, rescue.js); its collide rows make a
// hero in its safe window (the shield, any mode) pass a normal ghost and
// another hero, while a powered one still eats a frightened ghost.
// Pure: no DOM, no Math.random, no time.
import { sumOf } from "../../core/hash.js";
import { cellOf, keyXY } from "../../core/machine/util.js";
import { placeAt, takeAt, inMap } from "./parcels.js";
import { rescueOf, setRescue, addRescue, clearSafe, rescueChecks, rescueMethods } from "./rescue.js";
import { goalArgsOk, setGoal, clearGoal, goalCheck, goalChecks, goalsView, goalSnap } from "./goal.js";
// the states parcelCell / rescued, the spawn row cell.kind, the lifecycle
// row hero.spare and the interaction rows enterCell hero package and the
// shield's collide hero ghost / hero hero
import tables from "./tables.json" with { type: "json" };

const st = w => (w.layerState && w.layerState.mission) || null;

// an empty layer state; the packages are stored as parcels, the layer's
// field (w.parcels)
const empty = () => ({ carry: {}, rescue: {}, safe: {}, goal: {}, parcels: new Set() });

// the snapshot's shape: every check must hold (all of them, no order)
const isInt = Number.isInteger;
const isCount = v => isInt(v) && v >= 0;
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const byHero = (o, ok) => isObj(o) && Object.entries(o).every(([id, v]) => isCount(Number(id)) && ok(v));
const CARRIES = 1;
const VALID = Object.freeze([
  d => isObj(d),
  d => byHero(d.carry, v => v === CARRIES),
  d => byHero(d.rescue, isCount),
  d => byHero(d.safe, isInt),
  d => Array.isArray(d.parcels) && d.parcels.every(isInt),
  d => d.goal === undefined || byHero(d.goal, isInt),
]);
// by "the snapshot is valid"
const CHECKED = {
  true:  () => undefined,
  false: () => { throw new Error("restore: невалиден пласт mission"); },
};

const missionLayer = {
  id: "mission", kind: "LIVE", deps: ["terrain"],
  fields: ["parcels"],
  init(w){ w.layerState.mission = empty(); },
  serialize(w){
    const s = st(w);
    return { carry: { ...s.carry }, rescue: { ...s.rescue }, safe: { ...s.safe },
             parcels: [...s.parcels].sort((a, b) => a - b), ...goalSnap(s) };
  },
  check(w, d){ CHECKED[VALID.every(ok => ok(d ?? null))](); },
  restore(w, d){
    const s = st(w);
    s.carry = { ...d.carry };
    s.rescue = { ...d.rescue };
    s.safe = { ...d.safe };
    s.parcels = new Set(d.parcels);
    s.goal = { ...(d.goal ?? {}) };
  },
  checksum(w){ return sumOf(missionLayer.serialize(w)); },
};

// the hero's flag: 1 carries, 0 not (no layer or no entry = 0)
const NO_CARRY = 0;
const carryOf = (w, h) => (st(w) ? st(w).carry[h.id] : undefined) ?? NO_CARRY;
// by the new value: 1 is stored, 0 is no entry (one shape for "not")
const SET_CARRY = {
  [CARRIES]:  (s, id) => { s.carry[id] = CARRIES; },
  [NO_CARRY]: (s, id) => { delete s.carry[id]; },
};
const setCarry = (w, h, v) => SET_CARRY[v](st(w), h.id);

// a report for the relay (Task 5's w.reports; none yet: dropped)
const report = (w, r) => { (w.reports ?? []).push(r); };
// a cell found or not, as the reports write it
const NO_CELL = -1;
const xyOr = c => (c ? { x: c.x, y: c.y } : { x: NO_CELL, y: NO_CELL });

// the hero's package falls on the nearest free cell from its own: the flag
// clears and the relay hears pkgDropped (death, pkgDrop)
function dropAt(w, h){
  const { x, y } = cellOf(h);
  const c = placeAt(w, x, y);
  setCarry(w, h, NO_CARRY);
  clearGoal(w, h);
  report(w, { k: "pkgDropped", seat: h.id, ...xyOr(c) });
}
// by "the hero carries": a carrier's death drops its package
const ON_DEATH = {
  [CARRIES]:  dropAt,
  [NO_CARRY]: () => undefined,
};
// by "the hero carries": only a free-handed hero takes the package on its
// cell (the report keeps `drop` for the relay: always null, nothing fell)
const TAKE = {
  [CARRIES]:  () => undefined,
  [NO_CARRY]: (w, h, x, y) => {
    takeAt(w, x, y);
    setCarry(w, h, CARRIES);
    report(w, { k: "pkgTaken", seat: h.id, x, y, drop: null });
  },
};

const hooks = {
  onHeroDie: (w, h) => ON_DEATH[carryOf(w, h)](w, h),
};

// the checks the states name: isParcel the cell {key} holds a package
// (hasRescue: rescue.js)
const checks = {
  isParcel: (w, o) => st(w) !== null && w.parcels.has(o.key),
  ...rescueChecks,
  ...goalChecks,
};

// the machine's methods (contract fn(acc, env, ...args) -> acc, see
// core/machine/methods.js; useRescue: rescue.js)
const methods = {
  ...rescueMethods,
  goalCheck,
  // spawn cell.kind: the cell's kind (the state parcelCell picked it)
  parcelKind: () => "package",
  // interaction enterCell hero package: a free-handed hero takes it and
  // carries; a carrier passes over it (one package at a time)
  takeFreeHanded(acc, { world: w, ctx }){
    const h = ctx.subj.a, [x, y] = keyXY(ctx.key);
    TAKE[carryOf(w, h)](w, h, x, y);
    return acc;
  },
};

// the commands' arguments: a seat of this world, a cell of its maze
const isSeat = (w, s) => isInt(s) && s >= 0 && s < w.heroes.length;
const isCell = (w, c) => !!c && isInt(c.x) && isInt(c.y) && inMap(w, c.x, c.y);
const FLAGS = Object.freeze([NO_CARRY, CARRIES]);
// kit / give: a seat and a rescue count (an integer >= 0; give: or none)
const isKit = (w, seat, c) => isSeat(w, seat) && !!c && isSeat(w, c.seat) && isCount(c.rescue);
const isGive = (w, seat, c) => isSeat(w, seat) && !!c && isSeat(w, c.seat)
  && (c.rescue === undefined || isCount(c.rescue));
// by "give cut some of this item": a cut reports capped
const NOTHING_CUT = 0;
const NO_RESCUE = 0;
const CAPPED = {
  true:  (w, seat, item, n) => report(w, { k: "capped", seat, item, ref: item, n }),
  false: () => undefined,
};
const capped = (w, seat, item, n) => CAPPED[n > NOTHING_CUT](w, seat, item, n);

const cmds = {
  pkgPlace: {
    check: (w, seat, c) => isSeat(w, seat) && isCell(w, c),
    apply(w, seat, c){
      const at = placeAt(w, c.x, c.y);
      report(w, { k: "pkgPlaced", ref: c.x + "," + c.y, ...xyOr(at) });
    },
  },
  pkgDrop: {
    check: (w, seat, c) => isSeat(w, seat) && !!c && isSeat(w, c.seat),
    apply: (w, seat, c) => dropAt(w, w.heroes[c.seat]),
  },
  pkgClear: {
    check: (w, seat, c) => isSeat(w, seat) && isCell(w, c),
    apply(w, seat, c){ takeAt(w, c.x, c.y); },
  },
  carry: {
    check: (w, seat, c) => isSeat(w, seat) && !!c && isSeat(w, c.seat) && FLAGS.includes(c.on) && goalArgsOk(w, c),
    apply(w, seat, c){
      const h = w.heroes[c.seat];
      setCarry(w, h, c.on);
      setGoal(w, h, c);
      CARRIED[c.on](w, h);
    },
  },
  kit: {
    shared: true,
    check: isKit,
    apply(w, seat, c){
      const h = w.heroes[c.seat];
      setRescue(w, h, c.rescue);
      clearSafe(w, h);
    },
  },
  give: {
    shared: true,
    check: isGive,
    apply(w, seat, c){
      const h = w.heroes[c.seat];
      capped(w, h.id, "rescue", addRescue(w, h, c.rescue ?? NO_RESCUE));
    },
  },
};
// by the new flag: carry on reports carried (with the hero's alive)
const CARRIED = {
  [CARRIES]:  (w, h) => report(w, { k: "carried", seat: h.id, alive: h.alive }),
  [NO_CARRY]: () => undefined,
};

// Task 15: the plugin's entry in the View, plain data for mission/view.js
// draw2d: parcels {x, y} in cells (in key order), carried {id, x, y} = a
// carrying hero's position (cells, as the View's heroes) for its mark,
// goals {id, x, y} = a carrier's goal cell (the page's guide lights its own). It
// only reads the world. null when the layer is absent or nothing is to be
// drawn (no package, no carrier: no entry).
const xy = k => { const [x, y] = keyXY(k); return { x, y }; };
// by "something to draw": the entry or none
const ENTRY = {
  true:  d => d,
  false: () => null,
};
function viewData(w){
  const s = st(w);
  if (!s) return null;
  const parcels = [...w.parcels].sort((a, b) => a - b).map(xy);
  const carried = (w.heroes || []).filter(h => carryOf(w, h) === CARRIES)
    .map(h => ({ id: h.id, x: h.x / w.SCALE, y: h.y / w.SCALE }));
  const goals = goalsView(w);
  return ENTRY[parcels.length + carried.length + goals.length > 0]({ parcels, carried, goals });
}

export default {
  id: "mission", version: 1,
  layers: [missionLayer],
  kinds: ["package"],
  tables,
  methods,
  checks,
  templates: [],
  hooks,
  cmds,
  // adapter side only: `await import(plugin.view)`; the core never loads it
  view: new URL("./view.js", import.meta.url).href,
  viewData,
};

export { carryOf, setCarry, rescueOf };
