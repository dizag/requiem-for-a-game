// ghost-patrol — the player's first ghost template (spec §11, B0 Task 10).
// In an owned maze the owner gives a ghost the template kind "ghost.patrol":
//   {region:[x0,y0,x1,y1], onDetect:"passive"|"aggressive", range:1..8}
// The plugin's own {k:"tpl"} command (cmds below) checks mode, owner and
// ghost index, then this template's check() (the field order and the exact
// `why` strings below) and stores make(c) in w.tpl[ghost] (the ownership
// layer, serialized). {k:"tplClear", ghost} sets it back to null.
// Each decision of such a ghost (state machine Task 8: the layer
// ghostTemplate, state "patroller" = owned + a patrol entry; its `target`
// method patrolTarget, its pure `aim` patrolAim — the same answer with the
// first candidate instead of the draw and nothing kept; any candidate is a
// reachable cell, so the core can steer to the drawn one iff to the first):
//   Detect  BFS path distance (open cells, w.cell) from the ghost's cell to
//           each alive foreign hero (hero.id !== w.ownerSeat) <= range; the
//           nearest wins, ties -> lowest hero id.
//   On detect  aggressive -> that hero's cell (the core steers by BFS);
//              passive -> w.fleeCell(g, hero): the core's own scatterMode
//              "flee" pick (the neighbour farthest from the hero), not a copy.
//   Patrol  a target cell `tgt` kept in the template entry. Picked with one
//           w.rnd() draw from the candidate cells, in row-major order, when it
//           is null, reached or no longer a candidate. Ghost inside the
//           region: candidates are the region cells it reaches without
//           leaving the region, and the answer is the next step on a
//           region-only BFS path — so a patrolling ghost never leaves its
//           region. Ghost outside (e.g. after a chase): candidates are the
//           region's reachable cells (open and in w.reach); the answer is
//           `tgt` and the core steers there.
//   A region whose in-region component is the ghost's cell alone gives null
//   (the core's owned random walk).
// Touch: dim gTpl ("patrol-passive" | "patrol-aggressive", from gTpl()). No
// row of its own since siege Task 15 (spec §7.1: who kills at a touch is the
// general siege rows' call, ghostKillsForeign / foreignPoweredEatsGhost /
// ownBlocksGhost, for passive and aggressive alike); the former
// patrolKillsForeign is gone, as it would tie with ghostKillsForeign and
// kill a powered attacker. gTpl stays for later, more specific rows.
// No legacyHash: cqSnap (and so every golden hash) is untouched. No world
// layer: the only state, tgt, rides in the template entry.
// Pure: no DOM, no Math.random, no time. `view` names the adapter-side module.

import tables from "./tables.json" with { type: "json" };

const KIND = "ghost.patrol";
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => x * 1000 + y;
const isInt = Number.isInteger;

const inRegion = (r, x, y) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
const reachableCell = (w, x, y) => w.cell(x, y) && w.reach.has(y * w.COLS + x);

// what a GUARD / PATROL ghost answers when it detects hero h, by onDetect
const ON_DETECT = {
  aggressive: (w, g, h) => key(Math.round(h.x / 1000), Math.round(h.y / 1000)),
  passive: (w, g, h) => w.fleeCell(g, h),
};
const ON_DETECT_KEYS = Object.keys(ON_DETECT);

// the region's reachable cells, row-major
function regionCells(w, r){
  const out = [];
  for (let y = r[1]; y <= r[3]; y++)
    for (let x = r[0]; x <= r[2]; x++) if (reachableCell(w, x, y)) out.push(key(x, y));
  return out;
}

// BFS from (sx, sy) over open cells, optionally only inside region r, up to
// maxDepth steps (Infinity = all); Map key -> steps
function bfs(w, sx, sy, r, maxDepth){
  const dist = new Map([[key(sx, sy), 0]]);
  let fr = [[sx, sy]];
  for (let d = 0; d < maxDepth && fr.length; d++){
    const next = [];
    for (const [x, y] of fr)
      for (const [dx, dy] of DIRS){
        const nx = x + dx, ny = y + dy, k = key(nx, ny);
        if (dist.has(k) || !w.cell(nx, ny) || (r && !inRegion(r, nx, ny))) continue;
        dist.set(k, d + 1); next.push([nx, ny]);
      }
    fr = next;
  }
  return dist;
}

// validation steps 5..8 (1..4 are the core's); first failure = the why.
// Shared by the command (check) and the restore (valid).
function check(w, c){
  const r = c.region;
  if (!Array.isArray(r) || r.length !== 4 || !r.every(isInt) ||
      r[0] < 0 || r[1] < 0 || r[0] > r[2] || r[1] > r[3] || r[2] >= w.COLS || r[3] >= w.ROWS)
    return "bad region";
  if (!regionCells(w, r).length) return "empty region";
  if (ON_DETECT_KEYS.indexOf(c.onDetect) < 0) return "bad onDetect";
  if (!isInt(c.range) || c.range < 1 || c.range > 8) return "bad range";
  return null;
}

// stored params from a snapshot: the same field checks as the command —
// "empty region" included: the terrain is the same maze (its sum is checked),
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
  return { kind: KIND, region: c.region.slice(), onDetect: c.onDetect, range: c.range,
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
    if (!h.alive || h.id === w.ownerSeat) continue;
    const d = dist.get(key(Math.round(h.x / 1000), Math.round(h.y / 1000)));
    if (d !== undefined && (d < bd || (d === bd && h.id < best.id))){ bd = d; best = h; }
  }
  return best ? { h: best, d: bd } : null;
}

// the nearest alive foreign hero within `range` BFS steps; ties -> lowest id
function detect(w, gx, gy, range){
  const n = nearestIntruder(w, gx, gy, range);
  return n ? n.h : null;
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

// the next step (a neighbour key) on a region-only BFS path to tgt
function stepTo(w, r, gx, gy, tgt){
  const back = bfs(w, (tgt / 1000) | 0, tgt % 1000, r, Infinity);
  let step = null, bd = Infinity;
  for (const [dx, dy] of DIRS){
    const d = back.get(key(gx + dx, gy + dy));
    if (d !== undefined && d < bd){ bd = d; step = key(gx + dx, gy + dy); }
  }
  return step;
}

// the ghost's answer {tgt: the patrol target to keep, k: the cell it heads
// for | null}, the pick by `how` (PICK)
function answer(w, g, how){
  const p = w.tpl[g.ci];
  const gx = Math.round(g.x / 1000), gy = Math.round(g.y / 1000), here = key(gx, gy);
  const h = detect(w, gx, gy, p.range);
  if (h) return { tgt: p.tgt, k: ON_DETECT[p.onDetect](w, g, h) };
  const r = p.region;
  if (!inRegion(r, gx, gy)){
    const cands = regionCells(w, r);
    const tgt = p.tgt === null || cands.indexOf(p.tgt) < 0 ? pick(w, cands, here, how) : p.tgt;
    return { tgt, k: tgt };
  }
  // inside: only cells reachable without leaving the region
  const comp = bfs(w, gx, gy, r, Infinity);
  const tgt = p.tgt === null || p.tgt === here || !comp.has(p.tgt)
    ? pick(w, regionCells(w, r).filter(k => comp.has(k)), here, how) : p.tgt;
  return { tgt, k: tgt === null ? null : stepTo(w, r, gx, gy, tgt) };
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
// a patrol template, their region and colour index (the theme maps ci to a
// colour). show = the owner's command panel is open (extras.panelOpen):
// view.js draws the outlines only then.
function viewData(w, extras){
  const ghosts = [];
  const tpl = w.tpl || [];
  for (let i = 0; i < tpl.length; i++){
    const p = tpl[i];
    if (!p || p.kind !== KIND) continue;
    ghosts.push({ ghost: i, ci: i, region: p.region.slice() });   // tpl key = g.ci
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
  dims: ["gTpl"],
  layers: [],
  kinds: [],
  rules: [],
  actions: {},
  templates: [template],
  hooks: {},
  tables,
  methods,
  checks,
  cmds,
  // adapter side only: `await import(plugin.view)`; the core never loads it
  view: new URL("./view.js", import.meta.url).href,
  viewData,
};

export { KIND, regionCells, bfs, detect, key, nearestIntruder, reachableCell, ON_DETECT,
         ON_DETECT_KEYS };
