// towers — the four corner towers of conquest, the first plugin (spec §11,
// B0 Task 7). Moved out of the core unchanged:
//   tower i = the reachable open cell with the least Manhattan distance to
//   corner i (0 TL, 1 TR, 2 BR, 3 BL); a tie goes to the first in a
//   row-major scan. Integer + w.reach only, no w.rnd() draw.
//   The tower cell holds an energizer, not a dot (taken out of the start
//   dots before dots0). Entering it fires `enterCell hero tower` (kindAt),
//   whose interaction row (./tables.json, state machine Task 6) calls
//   takeTower: it takes the tower and gives the full power window.
//   A taken tower stays down until the attempt resets (onReset).
//   Conquest is won when every dot is gone and every tower is taken.
//   cqSnap prints the taken bitmask after "|Q" (legacyHash), as before.
// The layer `towers` {list:[{key, taken}]} exists only in conquest worlds;
// in classic every hook is a no-op, so classic stays bit-identical.
// Pure: no DOM, no Math.random, no time. `view` names the adapter-side module.
import { sumOf } from "../../core/hash.js";
// the one interaction row: enterCell hero tower -> takeTower
import tables from "./tables.json" with { type: "json" };

const st = w => (w.layerState && w.layerState.towers) || null;

const towersLayer = {
  id: "towers", kind: "EVENT", deps: ["terrain"], modes: ["conquest"],
  init(w){ w.layerState.towers = { list: [] }; },
  serialize(w){ return { list: st(w).list.map(t => ({ key: t.key, taken: t.taken })) }; },
  check(w, d){
    if (!d || !Array.isArray(d.list) ||
        !d.list.every(t => t && Number.isInteger(t.key) && typeof t.taken === "boolean"))
      throw new Error("restore: невалиден пласт towers");
  },
  restore(w, d){ st(w).list = d.list.map(t => ({ key: t.key, taken: t.taken })); },
  checksum(w){ return sumOf(towersLayer.serialize(w)); },
};

function findTowers(w){
  const COLS = w.COLS, ROWS = w.ROWS;
  const C = [[0, 0], [COLS - 1, 0], [COLS - 1, ROWS - 1], [0, ROWS - 1]];
  return C.map(([cx, cy]) => {
    let key = -1, bd = COLS + ROWS;
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++){
        if (!w.reach.has(y * COLS + x)) continue;
        const d = Math.abs(x - cx) + Math.abs(y - cy);
        if (d < bd){ bd = d; key = x * 1000 + y; }
      }
    return { key, taken: false };
  });
}

// index of the tower on `key`, -1 = none (first match, as the old isTower)
function towerAt(w, key){
  const s = st(w);
  if (!s) return -1;
  for (let i = 0; i < s.list.length; i++) if (s.list[i].key === key) return i;
  return -1;
}

const hooks = {
  // the tower cells leave the start dots and become energizers (before dots0)
  onCreate(w){
    const s = st(w);
    if (!s) return;
    s.list = findTowers(w);
    for (const t of s.list){ w.dots.delete(t.key); w.energ.add(t.key); }
  },
  // owned:true creation: every tower taken, as after a win (takeTower's
  // writes minus the hero part: out of w.energ, taken = true)
  onOwned(w){
    const s = st(w);
    if (s) for (const t of s.list){ w.energ.delete(t.key); t.taken = true; }
  },
  onReset(w){
    const s = st(w);
    if (s) for (const t of s.list) t.taken = false;
  },
  winCheck(w){
    const s = st(w);
    return w.dots.size === 0 && (!s || s.list.every(t => t.taken));
  },
  legacyHash(w){
    const s = st(w);
    let m = 0;                                     // 4-битова маска на взетите
    if (s) for (let i = 0; i < s.list.length; i++) if (s.list[i].taken) m |= 1 << i;
    return m;
  },
  kindAt(w, key){ return towerAt(w, key) >= 0 ? "tower" : undefined; },
  // untaken towers sit in w.energ but do not count toward the random cap
  energReserved(w){
    const s = st(w);
    let n = 0;
    if (s) for (const t of s.list) if (!t.taken) n++;
    return n;
  },
};

// the machine's method (contract fn(acc, env, ...args) -> acc, see
// core/machine/methods.js); same writes, same order as the old eatEnergizer
// tower branch. pow and score come from the row (energizers.power,
// score.energizer).
const methods = {
  takeTower(acc, { world: w, ctx }, pow, score){
    if (w.energ.delete(ctx.key)) take(w, ctx, pow, score);
    return acc;
  },
};
function take(w, ctx, pow, score){
  const ti = towerAt(w, ctx.key);
  if (ti >= 0) st(w).list[ti].taken = true;
  ctx.subj.a.pow = pow; ctx.subj.a.score += score;
}

// B0 T13: the plugin's entry in the View (src/core/view.js), plain data for
// towers/view.js draw2d; ownCells keeps the tower cells out of the base
// energizers (the plugin draws them). null outside conquest (no layer).
function viewData(w){
  const s = st(w);
  if (!s) return null;
  return { simMs: w.simMs,
           towers: s.list.map(t => ({ x: (t.key / 1000) | 0, y: t.key % 1000, taken: t.taken })),
           ownCells: s.list.map(t => t.key) };
}

export default {
  id: "towers", version: 1,
  dims: [],
  layers: [towersLayer],
  kinds: ["tower"],
  tables,
  methods,
  templates: [],
  hooks,
  // adapter side only: `await import(plugin.view)`; the core never loads it
  view: new URL("./view.js", import.meta.url).href,
  viewData,
};

export { towerAt };
