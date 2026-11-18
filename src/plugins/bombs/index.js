// bombs — bombs spec 2026-11-18, Task 2: the layer, the random bomb box and
// its pickup. Bombs run in every mode (Ruling 1: the layer has no `modes`).
//   The box: a pickup kind of src/config/maps.json (pickups.bomb, held in
//   this layer's set w.bombBox, Ruling 3). The timers row world.schedule
//   (state bombsOn) runs spawnBombBox every bombs.recharge of attempt time,
//   after the energizer's draw (Ruling 5); it asks the spawn layer's
//   world.bombBox row, which holds only while there is room (state boxRoom:
//   fewer than bombs.onMap boxes) and places one with placePickup (w.rnd).
//   A box cell is claimed through the spawn row cell.kind (state boxCell,
//   kind "bomb", as the towers do, Ruling 4): heroAtCenter fires
//   `enterCell hero bomb`, whose interaction row calls takeBombs: the box is
//   gone and the stock is min(stock + give, max) (a full hero still empties
//   it). Random energizers never land on a box (kindAt).
//   Stock is per hero id, a missing entry = 0 (Ruling 6). Conquest onReset
//   (a failed attempt) and onOwned clear stock, bombs, flames and boxes.
// The layer `bombs` {stock: {[heroId]: n}, bombs: [{key, fuse, by}],
// flames: [{key, left, by}], bombBox: Set (w.bombBox; `box` in the snapshot)} is serialized and in wireHash
// (checksum); flames are filled by a later task (blast).
//   Task 3, intent drop (units.js INTENT code 4, Ruling 7): two exclusive
// states on the hero, no order between them. dropOk (armed, no bomb on its
// cell) runs dropBomb: a bomb {key: the hero's cell, fuse: bombs.fuse, by:
// hero id}, stock - 1. dropBack (not armed, a missing entry included) runs
// the base turnBack (180°). Armed on a bombed cell: no row, nothing. Heroes
// read their intent in index order, so of two on one cell the lower index
// drops and the other finds the cell bombed.
// Pure: no DOM, no Math.random, no time. `view` names the adapter-side module.
import { sumOf } from "../../core/hash.js";
import { cellKey } from "../../core/machine/util.js";
// the states bombsOn / boxRoom / boxCell / dropOk / dropBack, the spawn rows
// world.bombBox and cell.kind, the timers row world.schedule, the intent
// rows hero.drop and the interaction row enterCell hero bomb
import tables from "./tables.json" with { type: "json" };

const st = w => (w.layerState && w.layerState.bombs) || null;

// an empty layer state; the boxes are stored as bombBox, the layer's field
// (w.bombBox), and travel as `box` (sorted keys)
const empty = () => ({ stock: {}, bombs: [], flames: [], bombBox: new Set() });

// the snapshot's shape: every check must hold (all of them, no order)
const isInt = Number.isInteger;
const isCount = v => isInt(v) && v >= 0;
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const listOf = (v, ok) => Array.isArray(v) && v.every(e => isObj(e) && ok(e));
const VALID = Object.freeze([
  d => isObj(d),
  d => isObj(d.stock) && Object.entries(d.stock).every(([id, n]) => isCount(Number(id)) && isCount(n)),
  d => listOf(d.bombs, b => isInt(b.key) && isCount(b.fuse) && isInt(b.by)),
  d => listOf(d.flames, f => isInt(f.key) && isCount(f.left) && isInt(f.by)),
  d => Array.isArray(d.box) && d.box.every(isInt),
]);
// by "the snapshot is valid"
const CHECKED = {
  true:  () => undefined,
  false: () => { throw new Error("restore: невалиден пласт bombs"); },
};

const bombsLayer = {
  id: "bombs", kind: "LIVE", deps: ["terrain"],
  fields: ["bombBox"],
  init(w){ w.layerState.bombs = empty(); },
  serialize(w){
    const s = st(w);
    return { stock: { ...s.stock },
             bombs: s.bombs.map(b => ({ key: b.key, fuse: b.fuse, by: b.by })),
             flames: s.flames.map(f => ({ key: f.key, left: f.left, by: f.by })),
             box: [...s.bombBox].sort((a, b) => a - b) };
  },
  check(w, d){ CHECKED[VALID.every(ok => ok(d ?? null))](); },
  restore(w, d){
    const s = st(w);
    s.stock = { ...d.stock };
    s.bombs = d.bombs.map(b => ({ key: b.key, fuse: b.fuse, by: b.by }));
    s.flames = d.flames.map(f => ({ key: f.key, left: f.left, by: f.by }));
    s.bombBox = new Set(d.box);
  },
  checksum(w){ return sumOf(bombsLayer.serialize(w)); },
};

// the layer state, null without the layer (a world built without the plugin)
const bombsOf = w => st(w);
// the hero's bombs; no layer or no entry (a new seat) = 0
const NO_STOCK = 0;
const stockOf = (w, h) => (st(w) ? st(w).stock[h.id] : undefined) ?? NO_STOCK;
// one drop spends one bomb
const PER_DROP = 1;

// stock, bombs, flames and boxes gone (a failed attempt, the maze owned)
function clear(w){
  if (st(w)) w.layerState.bombs = empty();
}
const hooks = {
  onReset: clear,
  onOwned: clear,
};

// the checks the states name (pure fn(w, o)):
//   hasBombs   the world runs the bombs layer (the state bombsOn; a check
//              cannot share the state's name, loader.js NAME_WHY);
//   boxCapped  the boxes on the map reach bombs.onMap;
//   isBombBox  the cell {key} holds a box;
//   heroArmed  the hero has a bomb in stock (no layer or no entry: not);
//   cellBombed a bomb lies on the hero's cell.
const checks = {
  hasBombs:   (w) => st(w) !== null,
  boxCapped:  (w) => w.bombBox.size >= w.numbers.BOMB_ON_MAP,
  isBombBox:  (w, o) => st(w) !== null && w.bombBox.has(o.key),
  heroArmed:  (w, h) => stockOf(w, h) > NO_STOCK,
  cellBombed: (w, h) => st(w) !== null && st(w).bombs.some(b => b.key === cellKey(h)),
};

// the machine's methods (contract fn(acc, env, ...args) -> acc, see
// core/machine/methods.js)
const methods = {
  // timers world.schedule (every bombs.recharge): one random box, if the
  // spawn layer's world.bombBox row holds (room on the map)
  spawnBombBox(acc, { world }){
    world.machine.value("spawn", "world", "bombBox", world, world);
    return acc;
  },
  // spawn cell.kind: the cell's kind (the state boxCell picked it)
  bombKind: () => "bomb",
  // interaction enterCell hero bomb: the box is taken, the stock filled up
  // to `max` (give and max come from the row: bombs.give, bombs.max)
  takeBombs(acc, { world: w, ctx }, give, max){
    const h = ctx.subj.a;
    w.bombBox.delete(ctx.key);
    st(w).stock[h.id] = Math.min(stockOf(w, h) + give, max);
    return acc;
  },
  // intent dropOk hero drop: a bomb on the hero's cell, burning bombs.fuse
  // ticks, one bomb less in stock
  dropBomb(acc, { world: w, subject: h }){
    st(w).bombs.push({ key: cellKey(h), fuse: w.numbers.BOMB_FUSE, by: h.id });
    st(w).stock[h.id] = stockOf(w, h) - PER_DROP;
    return acc;
  },
};

// the plugin's entry in the View: nothing to draw yet (Task 7 fills it)
function viewData(){ return null; }

export default {
  id: "bombs", version: 1,
  layers: [bombsLayer],
  kinds: ["bomb"],
  tables,
  methods,
  checks,
  templates: [],
  hooks,
  // adapter side only: `await import(plugin.view)`; the core never loads it
  view: new URL("./view.js", import.meta.url).href,
  viewData,
};

export { bombsOf, stockOf };
