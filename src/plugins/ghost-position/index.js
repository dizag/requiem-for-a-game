// ghost-position — POSITION (owner 2026-12-08): the command panel's default
// order. The owner taps a cell and the picked ghosts run there. In an owned
// maze the owner gives each ghost the template kind "ghost.position" through
// ghost-patrol's {k:"tpl"} command:
//   {point:[x,y], range:CMD_RANGE_MIN..CMD_RANGE_MAX, slot:0..}
// slot = the ghost's place in the panel's pick (0, 1, 2 ...): each ghost
// aims at its own cell around the point (spreadCells: the point, then the
// end of each corridor from it, at most POSITION_SPREAD steps, then other
// cells around it POSITION_GAP apart), so a group does not walk in one file
// and no two of four ghosts share a cell. Stored entry {kind, point, range, slot}.
// Each decision (the layer ghostTemplate, state "positioner" = owned + a
// position entry): its cell, or no aim once there (the core's random walk).
// Each owned tick (the timers row positionTick, after ghost-orders' prune
// and the ambush's tick, as STD_PLUGINS orders them), every POSITION ghost
// that is not eaten, ascending index:
//   sees an intruder (ghost-patrol's nearestIntruder) within its range ->
//     its whole group (the living ghosts whose POSITION entry has the same
//     point) acts as the AMBUSH does: their entries go (w.tplSet null, so
//     they are free when the event ends) and then, hero powered -> a "flee"
//     event (or they join the live flee on that hero); else -> they join the
//     live ambush on that hero (chase), or a new "ambush" event that this
//     ghost leads: the pincer around the hero (ghost-ambush's pincerSpots /
//     assignPincer over the group). The ambush's event rows end it.
//   else on its own cell -> its entry goes: back to its free roaming.
// Touch: dim gTpl "position" (the general siege rows decide).
// No world layer: the entry has no state of its own. No w.rnd().
// Pure: no DOM, no Math.random, no time. `view` names the adapter-side module.
import { newEvent, give, events } from "../ghost-orders/index.js";
import { corridorEnd, openDirs } from "../ghost-orders/corridor.js";
import { bfs, key, nearestIntruder, reachableCell } from "../ghost-patrol/index.js";
import { pincerSpots, assignPincer } from "../ghost-ambush/pincer.js";
import { cellOf, cellKey, keyXY } from "../../core/machine/util.js";
import tables from "./tables.json" with { type: "json" };

const KIND = "ghost.position";
const isInt = Number.isInteger;
const N = w => w.numbers;

// the command's checks, first failure = the why; shared with valid
const CHECKS = [
  [(w, c) => Array.isArray(c.point) && c.point.length === 2 && c.point.every(isInt) &&
             c.point[0] >= 0 && c.point[0] < w.COLS && c.point[1] >= 0 && c.point[1] < w.ROWS &&
             reachableCell(w, c.point[0], c.point[1]), "bad point"],
  [(w, c) => isInt(c.range) && c.range >= N(w).CMD_RANGE_MIN && c.range <= N(w).CMD_RANGE_MAX,
   "bad range"],
  [(w, c) => isInt(c.slot) && c.slot >= 0, "bad slot"],
];
function check(w, c){
  const bad = CHECKS.find(([ok]) => !ok(w, c));
  return bad ? bad[1] : null;
}
function valid(w, p){
  if (p.kind !== KIND) return "bad kind";
  return check(w, p);
}
const make = c => ({ kind: KIND, point: c.point.slice(), range: c.range, slot: c.slot });

const entryOf = (w, i) => { const p = w.tpl && w.tpl[i]; return p && p.kind === KIND ? p : null; };

// the point, then each corridor's end from it (DIRS order), then the other
// cells within POSITION_SPREAD path steps, the farthest first, each at least
// POSITION_GAP cells (rows + columns) from every one before it, then the
// rest: a point in a
// plain corridor has a cell of its own for each of the four ghosts. Unique.
const apart = (a, b) => { const [ax, ay] = keyXY(a), [bx, by] = keyXY(b); return Math.abs(ax - bx) + Math.abs(ay - by); };
function spreadCells(w, [x, y]){
  const ends = openDirs(w, x, y).map(d => corridorEnd(w, x, y, d, N(w).POSITION_SPREAD));
  const cells = [...new Set([key(x, y), ...ends])];
  const around = [...bfs(w, x, y, null, N(w).POSITION_SPREAD).keys()].reverse()
    .filter(k => reachableCell(w, ...keyXY(k)));
  // first the well spaced ones, then (a dead end has few) whatever is left
  for (const gap of [N(w).POSITION_GAP, 1])
    for (const k of around)
      if (cells.every(c => apart(c, k) >= gap)) cells.push(k);
  return cells;
}
// the cell ghost entry p heads for
const cellFor = (w, p) => { const s = spreadCells(w, p.point); return s[p.slot % s.length]; };

// ---- the decision (layer ghostTemplate) -----------------------------------

const aimOf = (acc, { world: w, subject: g }) => {
  const k = cellFor(w, entryOf(w, g.ci));
  return k === cellKey(g) ? null : k;
};

// ---- the tick (layer timers) ------------------------------------------------

const samePoint = (p, q) => q !== null && q.point[0] === p.point[0] && q.point[1] === p.point[1];
// the living ghosts with a POSITION entry on p's point, ascending
const groupOf = (w, p) => w.ghosts.flatMap((g, j) => (!g.eaten && samePoint(p, entryOf(w, j)) ? [j] : []));
const eventOn = (w, kind, h) => events(w, kind).find(e => e.hero === h) ?? null;
const powered = h => h.pow > 0;

// each way the group answers an intruder: (w, leader, group, hero) -> orders given
const ANSWER = {
  // powered: flee, a live flee on the hero first
  true: (w, by, group, h) => {
    const live = eventOn(w, "flee", h.id);
    const ev = live ? live.id : newEvent(w, { kind: "flee", by, hero: h.id });
    for (const j of group) give(w, j, { ev, act: "flee", cell: null, hero: h.id });
  },
  // else: join a live ambush on the hero, or the pincer led by `by`
  false: (w, by, group, h) => {
    const live = eventOn(w, "ambush", h.id);
    if (live){
      for (const j of group) give(w, j, { ev: live.id, act: "chase", cell: null, hero: h.id });
      return;
    }
    const ev = newEvent(w, { kind: "ambush", by, hero: h.id });
    for (const r of assignPincer(w, pincerSpots(w, h), group, by))
      give(w, r.ghost, { ev, act: r.act, cell: r.cell, hero: h.id });
  },
};

function spring(w, i, p, h){
  const group = groupOf(w, p);
  for (const j of group) w.tplSet(j, null);
  ANSWER[powered(h)](w, i, group, h);
}

function positionTick(acc, { world: w }){
  for (let i = 0; i < w.ghosts.length; i++){
    const p = entryOf(w, i), g = w.ghosts[i];
    if (!p || g.eaten) continue;
    const c = cellOf(g);
    const n = nearestIntruder(w, c.x, c.y, p.range);
    if (n) spring(w, i, p, n.h);
    else if (cellKey(g) === cellFor(w, p)) w.tplSet(i, null);
  }
  return acc;
}

// ---- the panel's plan --------------------------------------------------------

// the ghosts with a POSITION entry, their point and colour index (tpl key = g.ci)
function viewData(w, extras){
  const ghosts = [];
  const tpl = w.tpl || [];
  for (let i = 0; i < tpl.length; i++){
    const p = tpl[i];
    if (p && p.kind === KIND) ghosts.push({ ghost: i, ci: i, point: p.point.slice() });
  }
  return { show: !!(extras && extras.panelOpen), ghosts };
}

export default {
  id: "ghost-position", version: 1,
  layers: [],
  kinds: [],
  templates: [{ kind: KIND, check, make, valid, gTpl: () => "position" }],
  hooks: {},
  tables,
  methods: { positionAim: aimOf, positionTick },
  checks: { tplPosition: (w, g) => entryOf(w, g.ci) !== null },
  // adapter side only: `await import(plugin.view)`; the core never loads it
  view: new URL("./view.js", import.meta.url).href,
  viewData,
};

export { KIND, spreadCells, cellFor };
