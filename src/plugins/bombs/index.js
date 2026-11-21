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
// flames: [{key, left, by}], bombBox: Set (w.bombBox; `box` in the
// snapshot)} is serialized and in wireHash (checksum); detonate (Task 4)
// fills the flames.
//   Task 3, intent drop (units.js INTENT code 4, Ruling 7): two exclusive
// states on the hero, no order between them. dropOk (armed, no bomb on its
// cell) runs dropBomb: a bomb {key: the hero's cell, fuse: bombs.fuse, by:
// hero id}, stock - 1. dropBack (not armed, a missing entry included) runs
// the base turnBack (180°). Armed on a bombed cell: no row, nothing. Heroes
// read their intent in index order, so of two on one cell the lower index
// drops and the other finds the cell bombed.
//   Task 4, the fuse and the blast (Rulings 8-11): the timers row world.tick
// (state bombsOn, play ticks only) runs burnDown, fuseDown, detonate in that
// sequence (Task 5 appends flameHits). A due bomb burns its cross
// (blast.js blastCells: own cell + up to bombs.range per ray, stopped
// before a wall and at the map edge); a bomb on a burning cell of it blows
// in the same tick (breadth-first in placement order); a cell hit again
// restarts at bombs.flame and takes the later bomb's by.
//   Task 5, the hits (Rulings 12-14): flameHits, last in world.tick. Ghosts
// on a burning cell go home as eyes, no score; heroes there die through the
// core's w.killHeroes with deadTo by.bomb {n: dropper + 1} / by.ownBomb.
//   Economy Task 3, paid bombs: `paid` {[heroId]: n} are the shop's bombs.
// They travel with the player: onReset / onOwned clear stock, bombs,
// flames and boxes, never paid. A hero is armed when stock + paid > 0;
// dropBomb spends the box stock first, then paid, and a paid spend reports
// {k:"spent", seat, item:"bomb", ref:"bomb"}. takeBombs caps the stock so
// that stock + paid <= bombs.max. The relay's kit / give (mission plugin)
// write paid only through setPaid / addPaid (pre-flight F20). stockOf stays
// "box bombs"; the View's stock is the HUD count, stock + paid.
// Pure: no DOM, no Math.random, no time. `view` names the adapter-side module.
import { sumOf } from "../../core/hash.js";
import { cellKey, keyOf, keyXY, shieldOn } from "../../core/machine/util.js";
import { blastCells } from "./blast.js";
// the states bombsOn / boxRoom / boxCell / dropOk / dropBack, the spawn rows
// world.bombBox and cell.kind, the timers rows world.schedule and
// world.tick, the intent
// rows hero.drop and the interaction row enterCell hero bomb
import tables from "./tables.json" with { type: "json" };

const st = w => (w.layerState && w.layerState.bombs) || null;

// an empty layer state; the boxes are stored as bombBox, the layer's field
// (w.bombBox), and travel as `box` (sorted keys)
const empty = (paid = {}) => ({ stock: {}, paid, bombs: [], flames: [], bombBox: new Set() });

// the snapshot's shape: every check must hold (all of them, no order)
const isInt = Number.isInteger;
const isCount = v => isInt(v) && v >= 0;
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const listOf = (v, ok) => Array.isArray(v) && v.every(e => isObj(e) && ok(e));
const VALID = Object.freeze([
  d => isObj(d),
  d => isObj(d.stock) && Object.entries(d.stock).every(([id, n]) => isCount(Number(id)) && isCount(n)),
  d => isObj(d.paid) && Object.entries(d.paid).every(([id, n]) => isCount(Number(id)) && isCount(n)),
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
    return { stock: { ...s.stock }, paid: { ...s.paid },
             bombs: s.bombs.map(b => ({ key: b.key, fuse: b.fuse, by: b.by })),
             flames: s.flames.map(f => ({ key: f.key, left: f.left, by: f.by })),
             box: [...s.bombBox].sort((a, b) => a - b) };
  },
  check(w, d){ CHECKED[VALID.every(ok => ok(d ?? null))](); },
  restore(w, d){
    const s = st(w);
    s.stock = { ...d.stock };
    s.paid = { ...d.paid };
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
// the hero's paid bombs; no layer or no entry = 0
const paidOf = (w, h) => (st(w) ? st(w).paid[h.id] : undefined) ?? NO_STOCK;
// box and paid bombs together (armed, the caps, the HUD count)
const totalOf = (w, h) => stockOf(w, h) + paidOf(w, h);
// by "the count is above 0": stored, or no entry (one shape for "none")
const PUT_PAID = {
  true:  (s, id, n) => { s.paid[id] = n; },
  false: (s, id) => { delete s.paid[id]; },
};
const putPaid = (s, id, n) => PUT_PAID[n > NO_STOCK](s, id, n);
// by "the world runs the layer": a world without it has nothing to write
const WITH_LAYER = {
  true:  (fn) => fn(),
  false: () => NO_STOCK,
};
// kit: the hero's paid bombs set to n (absolute; the relay checked n)
function setPaid(w, h, n){
  WITH_LAYER[st(w) !== null](() => putPaid(st(w), h.id, n));
}
// give: n more paid bombs, capped so that stock + paid <= bombs.max;
// returns the cut part (0 when all of it landed, or without the layer)
function addPaid(w, h, n){
  return WITH_LAYER[st(w) !== null](() => {
    const room = Math.max(w.numbers.BOMB_MAX - totalOf(w, h), NO_STOCK);
    const add = Math.min(n, room);
    putPaid(st(w), h.id, paidOf(w, h) + add);
    return n - add;
  });
}
// a report for the relay (Task 5's w.reports; none yet: dropped, as the
// mission plugin does)
const report = (w, r) => { (w.reports ?? []).push(r); };
// by "the hero has a box bomb": which pile a drop spends
const SPEND = {
  true:  (w, h) => { st(w).stock[h.id] = stockOf(w, h) - PER_DROP; },
  false: (w, h) => {
    putPaid(st(w), h.id, paidOf(w, h) - PER_DROP);
    report(w, { k: "spent", seat: h.id, item: "bomb", ref: "bomb" });
  },
};
// one drop spends one bomb
const PER_DROP = 1;
// a play tick burns one tick of every fuse and every flame
const ONE_TICK = 1;
// a fuse at LIT blows up this tick; a flame at OUT is gone
const LIT = 0;
const OUT = 0;
const isDue = b => b.fuse <= LIT;
const NONE = 0;

// a flame on `key` at full time (left = bombs.flame) taken by `by`: a cell
// already burning restarts and takes the later bomb's by (Ruling 11);
// `flames` indexes the layer's list by key
function light(s, flames, key, by, full){
  const f = flames.get(key) ?? addFlame(s, flames, key);
  f.left = full;
  f.by = by;
}
// a new entry on the list (light fills left and by)
function addFlame(s, flames, key){
  const f = { key };
  s.flames.push(f);
  flames.set(key, f);
  return f;
}
// bomb b blows: its cross burns (blast.js) and every bomb still lying on a
// burning cell of it is lit (fuse LIT): it blows in the next round of the
// same tick (Ruling 10)
function blow(w, s, flames, b){
  const cells = blastCells(w, b.key, w.numbers.BOMB_RANGE);
  cells.forEach(k => light(s, flames, k, b.by, w.numbers.BOMB_FLAME));
  const hit = new Set(cells);
  s.bombs.forEach(o => { o.fuse = hit.has(o.key) ? LIT : o.fuse; });
}

// Task 5, the death marker of a flame's victim (Ruling 14): the dropper's
// seat number from 1, or its own bomb (dispatch on dropper === victim)
const SEAT_FROM_ONE = 1;
const BOMB_BY = {
  false: (by) => ({ key: "by.bomb", n: by + SEAT_FROM_ONE }),
  true:  () => ({ key: "by.ownBomb" }),
};
// Controller ruling (Task 5, deviation from the brief's cool = true): a bomb
// death passes cool = false, exactly like a classic ghost death. Conquest
// still fails the attempt (goals attemptFails reads !!w.cq); classic ends as
// from a ghost (over); owned has no goals row. cool = true would pick
// attemptLost in classic and throw on w.cq = null.
const BOMB_COOL = false;
// the marker of hero h killed by a flame of dropper `by`
const markOf = (by, h) => BOMB_BY[by === h.id](by);

// stock, bombs, flames and boxes gone (a failed attempt, the maze owned);
// paid bombs stay (they travel with the player)
function clear(w){
  if (st(w)) w.layerState.bombs = empty(st(w).paid);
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
//   heroArmed  the hero has a box or a paid bomb (no layer or no entry: not);
//   cellBombed a bomb lies on the hero's cell.
const checks = {
  hasBombs:   (w) => st(w) !== null,
  boxCapped:  (w) => w.bombBox.size >= w.numbers.BOMB_ON_MAP,
  isBombBox:  (w, o) => st(w) !== null && w.bombBox.has(o.key),
  heroArmed:  (w, h) => totalOf(w, h) > NO_STOCK,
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
  // to `max` less the paid bombs (give and max come from the row:
  // bombs.give, bombs.max), so that stock + paid <= max
  takeBombs(acc, { world: w, ctx }, give, max){
    const h = ctx.subj.a;
    w.bombBox.delete(ctx.key);
    const cap = Math.max(max - paidOf(w, h), NO_STOCK);
    st(w).stock[h.id] = Math.max(Math.min(stockOf(w, h) + give, cap), NO_STOCK);
    return acc;
  },
  // intent dropOk hero drop: a bomb on the hero's cell, burning bombs.fuse
  // ticks, one bomb less: from the box stock first, then paid (SPEND)
  dropBomb(acc, { world: w, subject: h }){
    st(w).bombs.push({ key: cellKey(h), fuse: w.numbers.BOMB_FUSE, by: h.id });
    SPEND[stockOf(w, h) > NO_STOCK](w, h);
    return acc;
  },
  // Task 4, timers bombsOn world.tick, in this sequence (Ruling 8: play
  // ticks only, cool burns nothing): burnDown, fuseDown, detonate.
  // burnDown: every flame one tick less; one at OUT is gone (a flame lit
  // this tick is not burnt down in it: detonate comes later)
  burnDown(acc, { world: w }){
    const s = st(w);
    s.flames.forEach(f => { f.left -= ONE_TICK; });
    s.flames = s.flames.filter(f => f.left > OUT);
    return acc;
  },
  // fuseDown: every bomb's fuse one tick less (never below LIT)
  fuseDown(acc, { world: w }){
    st(w).bombs.forEach(b => { b.fuse = Math.max(b.fuse - ONE_TICK, LIT); });
    return acc;
  },
  // detonate (Rulings 10, 11): breadth-first in placement order. A round
  // takes the bombs that are due (fuse LIT) off the list and blows them in
  // list order; a bomb their flames reach is lit and blows in the next
  // round; the tick ends when none is due. The flames: left = bombs.flame,
  // by = the bomb's by, the last writer wins on a cell hit twice.
  detonate(acc, { world: w }){
    const s = st(w);
    const flames = new Map(s.flames.map(f => [f.key, f]));
    for (let due = s.bombs.filter(isDue); due.length > NONE; due = s.bombs.filter(isDue)){
      s.bombs = s.bombs.filter(b => !isDue(b));
      due.forEach(b => blow(w, s, flames, b));
    }
    return acc;
  },
  // flameHits (Ruling 12), after detonate: who stands on a burning cell
  // (the actor's rounded cell). A ghost that is not eyes goes home as eyes
  // (spawn ghost.repel, no score; eyes are not hit again); every alive
  // hero dies, power or not, through the shared core path w.killHeroes
  // (hero.die, onHeroDie hooks, resolveEnd once), marked by the flame's bomb
  // (BOMB_BY). Owner 2026-11-18: the untouchable are left alone, a ghost on
  // a nest cell (w.gsawns) and a hero in its entry shield (shieldOn).
  flameHits(acc, { world: w }){
    const burning = new Map(st(w).flames.map(f => [f.key, f]));
    const nest = new Set(w.gsawns.map(([x, y]) => keyOf(x, y)));
    w.ghosts.filter(g => !g.eaten && !nest.has(cellKey(g)) && burning.has(cellKey(g)))
      .forEach(g => w.machine.value("spawn", "ghost", "repel", w, g));
    // the victim's cell key once: its flame, or none
    const victims = w.heroes.filter(h => h.alive && !shieldOn(w, h))
      .map(h => ({ h, f: burning.get(cellKey(h)) }))
      .filter(v => v.f)
      .map(({ h, f }) => ({ h, by: markOf(f.by, h) }));
    w.killHeroes(victims, BOMB_COOL);
    return acc;
  },
};

// Task 7: the plugin's entry in the View, plain data for bombs/view.js
// draw2d: bombs {x, y, fuse}, flames {x, y}, boxes {x, y} in cells (boxes in
// key order), stock indexed by hero id (a missing entry = 0): the HUD
// count, box plus paid bombs (economy Task 3). It only reads
// the world. null when the layer is absent.
const xy = k => { const [x, y] = keyXY(k); return { x, y }; };
function viewData(w){
  const s = st(w);
  if (!s) return null;
  const stock = [];
  // a missing entry and a hole between ids both read NO_STOCK (below)
  for (const h of (w.heroes || [])) stock[h.id] = totalOf(w, h);
  return { bombs: s.bombs.map(b => ({ ...xy(b.key), fuse: b.fuse })),
           flames: s.flames.map(f => xy(f.key)),
           boxes: [...s.bombBox].sort((a, b) => a - b).map(xy),
           stock: Array.from(stock, n => n ?? NO_STOCK) };
}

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

export { bombsOf, stockOf, paidOf, setPaid, addPaid };
