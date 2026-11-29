// towers — the towers of conquest, the first plugin (spec §11, B0 Task 7).
//   Maps are data: the towers are the map's T cells (w.towerCells, row by
//   row), no placement rule. The map puts an energizer on a T cell, not a
//   dot (the legend's tower row: lists energ and towers). Entering it fires
//   `enterCell hero tower` (kindAt: the spawn layer's cell.kind row, which also keeps random energizers off),
//   whose interaction row (./tables.json, state machine Task 6) calls
//   takeTower: it takes the tower and gives the full power window.
//   A taken tower stays down until the attempt resets (onReset).
//   Conquest is won when every tower is taken (and conquest.needPct of the dots, 0 = none): the
//   goals layer's row world.pending counts the untaken towers (state machine
//   Task 11, was the hook winCheck), the base check goalsMet wants none.
//   cqSnap prints the taken bitmask after "|Q" (legacyHash); its bit order is
//   the map's tower order (see legacyHash, review M11).
//   Owner 2026-11-28 (MY ROOM, several kids in one maze): "знамената не се
//   променят когато например аз го взема и след мен някое дете се опита да
//   го вземе". Each tower now has a holder (a hero id, -1 = nobody): any
//   hero who steps on it holds it at once; only the first one gets the
//   energizer. "когато спечелиш 4те знамена почваш да контролираш духовете",
//   ruled 2026-11-28 as: while one hero holds every flag of a shared maze
//   (more than one hero), the ghosts do not chase it (w.ghostIgnores, read
//   by core/machine/ghost-aim.js nearestHero); a touch still counts.
//   Owner 2026-11-28: "позицията на знамето да е постоянна локация за
//   появяване на енергайзър през известно време": an eaten tower energizer
//   comes back on its cell TOWER_RESPAWN ticks later (t.back, -1 = not
//   coming; timers row towersClock -> towersBack); whoever steps on it gets
//   the power again and takes the flag.
// The layer `towers` {list:[{key, taken, holder}]} exists only in conquest worlds;
// in classic every hook is a no-op, so classic stays bit-identical.
// Pure: no DOM, no Math.random, no time. `view` names the adapter-side module.
import { sumOf } from "../../core/hash.js";
import { keyXY } from "../../core/machine/util.js";
// the interaction row enterCell hero tower -> takeTower; the spawn rows
// cell.kind (towerCell) and world.reserved (towersStand), the goals row
// world.pending (towersStand) and their states
import tables from "./tables.json" with { type: "json" };

const st = w => (w.layerState && w.layerState.towers) || null;

const towersLayer = {
  id: "towers", kind: "EVENT", deps: ["terrain"], modes: ["conquest"],
  init(w){ w.layerState.towers = { list: [] }; },
  serialize(w){ return { list: st(w).list.map(t => ({ key: t.key, taken: t.taken, holder: t.holder, back: t.back })) }; },
  check(w, d){
    if (!d || !Array.isArray(d.list) ||
        !d.list.every(t => t && Number.isInteger(t.key) && typeof t.taken === "boolean" &&
                           (t.holder === undefined || Number.isInteger(t.holder)) &&
                           (t.back === undefined || Number.isInteger(t.back))))
      throw new Error("restore: невалиден пласт towers");
  },
  // a snapshot from before the holders / the return (no holder, no back):
  // nobody holds it, its energizer is not coming back
  restore(w, d){ st(w).list = d.list.map(t => ({ key: t.key, taken: t.taken, holder: t.holder ?? -1, back: t.back ?? -1 })); },
  checksum(w){ return sumOf(towersLayer.serialize(w)); },
};

// index of the tower on `key`, -1 = none (first match, as the old isTower)
function towerAt(w, key){
  const s = st(w);
  if (!s) return -1;
  for (let i = 0; i < s.list.length; i++) if (s.list[i].key === key) return i;
  return -1;
}

const hooks = {
  // the towers are the map's T cells (already energizers, no dot)
  onCreate(w){
    const s = st(w);
    if (!s) return;
    s.list = w.towerCells.map(key => ({ key, taken: false, holder: -1, back: -1 }));
    w.ghostIgnores = (h) => holdsAll(w, h);
  },
  // owned:true creation: every tower taken, as after a win (takeTower's
  // writes minus the hero part: out of w.energ, taken = true)
  onOwned(w){
    const s = st(w);
    if (s) for (const t of s.list){ w.energ.delete(t.key); t.taken = true; }
  },
  onReset(w){
    const s = st(w);
    if (s) for (const t of s.list){ t.taken = false; t.holder = -1; t.back = -1; }
  },
  legacyHash(w){
    const s = st(w);
    // the taken bitmask, bit i = tower i of the list. review M11: the list
    // is w.towerCells, the map's T cells in row-major order (maps-are-data),
    // so on the classic four corners the bits are TL,TR,BL,BR; the old core
    // found its own towers in the order TL,TR,BR,BL. The bits of BL and BR
    // swapped with that change: a hash or "|Q" value stored before it, or a
    // comparison against the old core's mask, differs whenever exactly one
    // of the two bottom towers is taken (the goldens were re-pinned then)
    let m = 0;
    if (s) for (let i = 0; i < s.list.length; i++) if (s.list[i].taken) m |= 1 << i;
    return m;
  },
};

// state machine Task 10: the old hooks kindAt / energReserved are the spawn
// layer's rows (./tables.json): a tower cell's kind is "tower" (state
// towerCell, check isTowerCell), and the untaken towers sit in w.energ but do
// not count toward the random cap (state towersStand, check hasTowers).
const checks = {
  isTowerCell: (w, o) => towerAt(w, o.key) >= 0,
  hasTowers:   (w) => st(w) !== null,
};

// the machine's method (contract fn(acc, env, ...args) -> acc, see
// core/machine/methods.js); same writes, same order as the old eatEnergizer
// tower branch. pow and score come from the row (energizers.power,
// score.energizer).
const methods = {
  // the first hero on the tower eats its energizer (power, score); every
  // hero on it holds its flag from then on
  takeTower(acc, { world: w, ctx }, pow, score){
    const ate = w.energ.delete(ctx.key);
    FIRST[ate](ctx, pow, score);
    const ti = towerAt(w, ctx.key);
    if (ti >= 0) Object.assign(st(w).list[ti], { taken: true, holder: ctx.subj.a.id },
                               ate ? { back: w.tick + w.numbers.TOWER_RESPAWN } : {});
    return acc;
  },
  // spawn cell.kind: the cell's kind (the state towerCell picked it)
  towerKind: () => "tower",
  // spawn world.reserved and goals world.pending: the untaken towers, added
  // to the rows before
  untakenTowers: (acc = 0, { world: w }) => acc + st(w).list.filter(t => !t.taken).length,
  // spawn world.reserved: the tower energizers now in w.energ (a returned
  // one must not push a random energizer out of the cap)
  readyTowers: (acc = 0, { world: w }) => acc + st(w).list.filter(t => w.energ.has(t.key)).length,
  // timers (state towersClock): a due tower energizer comes back on its cell
  towersBack(acc, { world: w }){
    for (const t of st(w).list)
      if (t.back !== -1 && t.back <= w.tick){ w.energ.add(t.key); t.back = -1; }
    return acc;
  },
};
const FIRST = {
  true:  (ctx, pow, score) => { ctx.subj.a.pow = pow; ctx.subj.a.score += score; },
  false: () => undefined,
};
// hero h holds every flag of a shared maze (more than one hero, some towers)
function holdsAll(w, h){
  const s = st(w);
  return !!s && w.heroes.length > 1 && s.list.length > 0 && s.list.every(t => t.holder === h.id);
}

// the owner seat's hero id (its palette index), the seat itself as fallback
function ownerCi(w){
  const h = w.heroes && w.heroes[w.ownerSeat];
  return h && Number.isInteger(h.id) ? h.id : (w.ownerSeat || 0);
}

// B0 T13: the plugin's entry in the View (src/core/view.js), plain data for
// towers/view.js draw2d; ownCells keeps the tower cells out of the base
// energizers (the plugin draws them). null outside conquest (no layer).
function viewData(w){
  const s = st(w);
  if (!s) return null;
  return { simMs: w.simMs,
                      // holder: the colour index of the hero who holds it (-1 nobody)
           towers: s.list.map(t => { const [x, y] = keyXY(t.key); return { x, y, taken: t.taken, holder: t.holder, ready: w.energ.has(t.key) }; }),
           // the colour index of the maze's owner (a taken tower flies it)
           ownerCi: ownerCi(w),
           ownCells: s.list.map(t => t.key) };
}

export default {
  id: "towers", version: 1,
  layers: [towersLayer],
  kinds: ["tower"],
  tables,
  methods,
  checks,
  templates: [],
  hooks,
  // adapter side only: `await import(plugin.view)`; the core never loads it
  view: new URL("./view.js", import.meta.url).href,
  viewData,
};

export { towerAt };
