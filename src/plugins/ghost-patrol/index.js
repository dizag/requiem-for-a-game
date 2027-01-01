// ghost-patrol — the player's first ghost template (spec §11, B0 Task 10;
// owner 2026-12-08: a circle along the paths, not a square).
// In an owned maze the owner gives a ghost the template kind "ghost.patrol":
//   {center:[x,y], onDetect:"passive"|"aggressive", range:1..8}
// The area = the reachable cells at most PATROL_AREA steps along the paths
// from the centre (as the ambush's radar), in BFS order.
// The plugin's own {k:"tpl"} command (cmds below) checks mode, owner and
// ghost index, then this template's check() (the field order and the exact
// `why` strings below) and stores make(c) in w.tpl[ghost] (the ownership
// layer, serialized). {k:"tplClear", ghost} sets it back to null.
// Each decision of such a ghost (the layer ghostTemplate, state "patroller"
// = owned + a patrol entry; its `target` method patrolTarget, its pure `aim`
// patrolAim — the same answer with the first candidate instead of the draw
// and nothing kept):
//   Detect  BFS path distance from the ghost's cell to each alive foreign
//           hero <= range; the nearest wins, ties -> lowest hero id.
//   On detect  aggressive -> that hero's cell; passive -> w.fleeCell(g, hero).
//   Patrol  a target cell `tgt` kept in the template entry, a cell of the
//           area; picked anew (one w.rnd() draw) when null, reached or no
//           longer in the area. The ghost walks the normal shortest path to
//           it and is never held inside the area, so it never turns back
//           at an edge: the new pick prefers the area cells whose shortest
//           path does not start with a half turn (the cell behind the
//           ghost); only when there is none, any area cell.
// Touch: dim gTpl ("patrol-passive" | "patrol-aggressive", from gTpl()).
// No world layer: the only state, tgt, rides in the template entry.
// Pure: no DOM, no Math.random, no time. `view` names the adapter-side module.

import tables from "./tables.json" with { type: "json" };
import { DIRS, HALF_TURN } from "../../core/units.js";
import { cellOf, cellKey, keyOf, keyXY, ghostIgnores } from "../../core/machine/util.js";

const KIND = "ghost.patrol";
const key = keyOf;
const isInt = Number.isInteger;

const reachableCell = (w, x, y) => w.cell(x, y) && w.reach.has(y * w.COLS + x);

// what a GUARD / PATROL ghost answers when it detects hero h, by onDetect
const ON_DETECT = {
  aggressive: (w, g, h) => cellKey(h),
  passive: (w, g, h) => w.fleeCell(g, h),
};
const ON_DETECT_KEYS = Object.keys(ON_DETECT);

// the area around centre c: its reachable cells within PATROL_AREA path
// steps, in BFS order (the centre first)
function areaCells(w, c){
  if (!reachableCell(w, c[0], c[1])) return [];
  return [...bfs(w, c[0], c[1], null, w.numbers.PATROL_AREA).keys()]
    .filter(k => reachableCell(w, ...keyXY(k)));
}

// BFS from (sx, sy) over open cells, up to maxDepth steps (Infinity = all),
// never entering the cell key `block` (null = none); Map key -> steps
function bfs(w, sx, sy, block, maxDepth){
  const dist = new Map([[key(sx, sy), 0]]);
  if (block !== null && block !== undefined) dist.set(block, -1);
  let fr = [[sx, sy]];
  for (let d = 0; d < maxDepth && fr.length; d++){
    const next = [];
    for (const [x, y] of fr)
      for (const [dx, dy] of DIRS){
        const nx = x + dx, ny = y + dy, k = key(nx, ny);
        if (dist.has(k) || !w.cell(nx, ny)) continue;
        dist.set(k, d + 1); next.push([nx, ny]);
      }
    fr = next;
  }
  if (block !== null && block !== undefined) dist.delete(block);
  return dist;
}

// validation steps 5..8 (1..4 are the core's); first failure = the why.
// Shared by the command (check) and the restore (valid).
const CHECKS = [
  [(w, c) => Array.isArray(c.center) && c.center.length === 2 && c.center.every(isInt) &&
             c.center[0] >= 0 && c.center[0] < w.COLS && c.center[1] >= 0 && c.center[1] < w.ROWS,
   "bad center"],
  [(w, c) => areaCells(w, c.center).length > 0, "empty area"],
  [(w, c) => ON_DETECT_KEYS.indexOf(c.onDetect) >= 0, "bad onDetect"],
  [(w, c) => isInt(c.range) && c.range >= w.numbers.CMD_RANGE_MIN && c.range <= w.numbers.CMD_RANGE_MAX,
   "bad range"],
];
function check(w, c){
  const bad = CHECKS.find(([ok]) => !ok(w, c));
  return bad ? bad[1] : null;
}

// stored params from a snapshot: the same field checks as the command —
// "empty area" included: the terrain is the same maze (its sum is checked),
// so a template accepted at command time always has a reachable cell — plus
// tgt null or a non-negative integer cell key (a stale tgt is re-picked)
function valid(w, p){
  if (p.kind !== KIND) return "bad kind";
  const why = check(w, p);
  if (why) return why;
  if (p.tgt !== null && !(isInt(p.tgt) && p.tgt >= 0)) return "bad tgt";
  return null;
}

function make(c){
  return { kind: KIND, center: c.center.slice(), onDetect: c.onDetect, range: c.range,
           tgt: null };
}

// the nearest intruder (alive hero, id !== w.ownerSeat) within `range` BFS
// steps (Infinity = the whole maze) from (gx, gy): {h, d} | null; ties ->
// lowest hero id, unreachable ones are ignored. Shared by every ghost type
// (GUARD / PATROL detect, HUNT, AMBUSH).
function nearestIntruder(w, gx, gy, range){
  const dist = bfs(w, gx, gy, null, range);
  let best = null, bd = range + 1;
  for (const h of w.heroes){
    if (!h.alive || ghostIgnores(w, h)) continue;
    const d = dist.get(cellKey(h));
    if (d !== undefined && (d < bd || (d === bd && h.id < best.id))){ bd = d; best = h; }
  }
  return best ? { h: best, d: bd } : null;
}

// the nearest alive foreign hero within `range` BFS steps; ties -> lowest id
function detect(w, gx, gy, range){
  const n = nearestIntruder(w, gx, gy, range);
  return n ? n.h : null;
}

// what onDetect makes of a hero in range for hunts() (src/core/hunts.js)
const AFTER = { aggressive: true, passive: false };
// ghost g, led by the entry p {onDetect, range}, is after a hero it detects
// (GUARD / PATROL, ghost-route)
function afterSeen(w, g, p){
  const c = cellOf(g);
  return AFTER[p.onDetect] && detect(w, c.x, c.y, p.range) !== null;
}

// a new tgt from `cands` (never the ghost's own cell), by `how`: "draw" =
// one w.rnd() draw (the target), "first" = the first, no draw (the aim)
const PICK = {
  draw: (w, list) => list[(w.rnd() * list.length) | 0],
  first: (w, list) => list[0],
};
function pick(w, cands, here, how){
  const list = cands.filter(k => k !== here);
  return list.length ? PICK[how](w, list) : null;
}

// the cell behind ghost g (its half turn), null when that is a wall
function behind(w, g, gx, gy){
  const d = DIRS[(g.h + HALF_TURN) % DIRS.length];
  return d && w.cell(gx + d[0], gy + d[1]) ? key(gx + d[0], gy + d[1]) : null;
}

// the area cells the ghost reaches by a shortest path that does not start
// behind it (strictly shorter than any way through the cell behind)
function aheadOf(w, g, gx, gy, cands){
  const back = behind(w, g, gx, gy);
  if (back === null) return cands;
  const fwd = bfs(w, gx, gy, back, Infinity);
  const viaBack = bfs(w, ...keyXY(back), key(gx, gy), Infinity);
  return cands.filter(k => fwd.has(k) && !(viaBack.get(k) + 1 <= fwd.get(k)));
}

// the ghost's answer {tgt: the patrol target to keep, k: the cell it heads
// for | null}, the pick by `how` (PICK)
function answer(w, g, how){
  const p = w.tpl[g.ci];
  const { x: gx, y: gy } = cellOf(g), here = key(gx, gy);
  const h = detect(w, gx, gy, p.range);
  if (h) return { tgt: p.tgt, k: ON_DETECT[p.onDetect](w, g, h) };
  const area = areaCells(w, p.center);
  if (p.tgt !== null && p.tgt !== here && area.indexOf(p.tgt) >= 0) return { tgt: p.tgt, k: p.tgt };
  const own = area.filter(k => k !== here);
  const ahead = aheadOf(w, g, gx, gy, own);
  const tgt = pick(w, ahead.length ? ahead : own, here, how);
  return { tgt, k: tgt };
}

const mine = (w, g) => { const p = w.tpl[g.ci]; return !!p && p.kind === KIND; };

// the layer ghostTemplate's methods and check (./tables.json)
const methods = {
  patrolAim: (acc, { world, subject }) => answer(world, subject, "first").k,
  patrolTarget: (acc, { world, subject }) => {
    const a = answer(world, subject, "draw");
    world.tpl[subject.ci].tgt = a.tgt;
    return a.k;
  },
};
const checks = { tplPatrol: mine };

// B0 T13: the plugin's entry in the View (src/core/view.js): the ghosts with
// a patrol template, their centre, area cells ([x, y], BFS order) and colour
// index (the theme maps ci to a colour). show = the owner's command panel is open (extras.panelOpen):
// view.js draws the outlines only then.
function viewData(w, extras){
  const ghosts = [];
  const tpl = w.tpl || [];
  for (let i = 0; i < tpl.length; i++){
    const p = tpl[i];
    if (!p || p.kind !== KIND) continue;
    ghosts.push({ ghost: i, ci: i, center: p.center.slice(),   // tpl key = g.ci
                  area: areaCells(w, p.center).map(k => keyXY(k)) });
  }
  return { show: !!(extras && extras.panelOpen), ghosts };
}

const template = {
  kind: KIND, check, make, valid,
  gTpl: p => "patrol-" + p.onDetect,
};

// Commands (net protocol §6.2), moved from sim.js applyCmd with the same
// checks: owned mode, the owner's seat, a ghost index; tpl then needs a
// template of c.kind (w.templateOf: any loaded plugin's) whose check passes.
// No w.rnd() here: the target is drawn at the ghost's decision.
function ghostCmd(w, seat, c){
  return w.mode === "owned" && seat === w.ownerSeat &&
    isInt(c.ghost) && c.ghost >= 0 && c.ghost < w.ghosts.length;
}
function tplOf(w, c){
  return typeof c.kind === "string" ? w.templateOf(c.kind) : undefined;
}
const cmds = {
  tpl: {
    check(w, seat, c){
      if (!ghostCmd(w, seat, c)) return false;
      const t = tplOf(w, c);
      return !!t && !t.check(w, c);
    },
    apply(w, seat, c){ w.tplSet(c.ghost, tplOf(w, c).make(c)); },   // replaces the old one
  },
  tplClear: {
    check: ghostCmd,
    apply(w, seat, c){ w.tplSet(c.ghost, null); },
  },
};

export default {
  id: "ghost-patrol", version: 1,
  layers: [],
  kinds: [],
  templates: [template],
  hooks: {},
  tables,
  methods,
  checks,
  cmds,
  hunts: { templated: (w, g) => mine(w, g) && afterSeen(w, g, w.tpl[g.ci]) },
  // adapter side only: `await import(plugin.view)`; the core never loads it
  view: new URL("./view.js", import.meta.url).href,
  viewData,
};

export { afterSeen, areaCells, bfs, detect, key, nearestIntruder, reachableCell, ON_DETECT, ON_DETECT_KEYS };
