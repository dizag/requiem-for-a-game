// src/adapters/hud-dom/command-orders.js — what each press of the COMMAND
// (ghost control) panel does, no DOM (spec 2026-12-08-ghost-command-design):
// a group of ghosts, three kinds, one tap. State S = {sel:Set<ghost>, type:
// "position"|"patrol"|"ambush", baitType}. The presses (pressGhost, pressAll, pressType)
// send nothing; a tap on the plan sends the order of the kind to every
// living ghost in the group, at once (there is no APPLY).
//   POSITION (the default, owner 2026-12-08): a ghost.position template on
//           the tapped cell, each ghost its slot (its place in the group).
//   PATROL: a ghost.patrol template centred on the tapped cell (the area is
//           the world's: PATROL_AREA steps along the paths).
//   AMBUSH: tplClear (the ghosts roam freely) + the bait intent; the world's
//           bait radar (ghost-ambush) springs it, so no template is sent.
import { DEFAULTS } from "../../config/numbers.js";
import { CMD_RANGE_MIN, CMD_RANGE_MAX, KINDS, modInView, cellAt, nearestOpen }
  from "./command-panel-rules.js";
import { pickBait, pileAt, baitBlock } from "./command-bait.js";

const { CMD_RANGE_DEF } = DEFAULTS;
const cmd = (c) => ({ k: "cmd", c });

/** a detect range kept inside CMD_RANGE_MIN..CMD_RANGE_MAX (the plugins
 *  reject any other) */
function clampRange(r){
  return Math.max(CMD_RANGE_MIN, Math.min(CMD_RANGE_MAX, Math.round(+r) || CMD_RANGE_MIN));
}

/** the indexes of the View's living ghosts */
const livingOf = (view) =>
  ((view && view.ghosts) || []).flatMap((g, i) => (g && !g.eaten ? [i] : []));

/** a fresh panel state: every living ghost picked, POSITION, no bait chosen */
function newState(view){
  return { sel: new Set(livingOf(view)), type: "position", baitType: null };
}

/** the picked ghosts that live now, in order */
const livingSel = (S, view) => livingOf(view).filter(g => S.sel.has(g));

/** a ghost's button: out of the group, or back in */
function pressGhost(S, g){
  if (!S.sel.delete(g)) S.sel.add(g);
  return [];
}

/** every living ghost is in the group (and there is at least one) */
function allPicked(S, view){
  const L = livingOf(view);
  return L.length > 0 && L.every(g => S.sel.has(g));
}

// ALL toggles (owner 2026-12-08): all picked -> DESELECT ALL empties the
// group; otherwise ALL picks every living ghost
const ALL_PRESS = {
  true:  (S) => { S.sel = new Set(); },
  false: (S, view) => { S.sel = new Set(livingOf(view)); },
};
function pressAll(S, view){
  ALL_PRESS[allPicked(S, view)](S, view);
  return [];
}

// the kinds a press may pick
const TYPES = { position: true, patrol: true, ambush: true };

/** the kind of the next tap */
function pressType(S, type){
  if (Object.hasOwn(TYPES, type)) S.type = type;
  return [];
}

// the plugins whose View entry holds an order -> the panel's type and how
// the entry's points fill the order (first one with the ghost wins)
const ORDER_VIEWS = [
  { plugin: "ghost-position", type: "position", fill: (o, e) => { o.point = [e.point[0], e.point[1]]; } },
  { plugin: "ghost-patrol", type: "guard",  fill: (o, e) => { o.area = e.area.map(p => [p[0], p[1]]); } },
  { plugin: "ghost-route",  type: "patrol", fill: (o, e) => { o.route = e.route.map(p => [p[0], p[1]]); } },
  { plugin: "ghost-ambush", type: "ambush", fill: (o, e) => { o.home = [e.home[0], e.home[1]]; } },
];

/** ghost g's order as the View shows it -> {type, point, area, route, home,
 *  mod}; type null when no order plugin has the ghost */
function orderInView(view, g){
  const o = { type: null, point: null, area: null, route: [], home: null, mod: modInView(view, g) };
  const plugins = (view && view.plugins) || {};
  for (const v of ORDER_VIEWS){
    const d = plugins[v.plugin];
    const e = d && Array.isArray(d.ghosts) ? d.ghosts.find(x => x.ghost === g) : null;
    if (!e) continue;
    o.type = v.type; v.fill(o, e);
    return o;
  }
  return o;
}

// a tap on an open cell of the plan, per kind: the intents it sends
// (S.sel's living ghosts only)
const TAP = {
  position: (S, view, c, ghosts) =>
    ghosts.map((ghost, slot) => cmd({ k: "tpl", ghost, kind: KINDS.position, point: [c[0], c[1]],
                                      range: clampRange(CMD_RANGE_DEF), slot })),
  patrol: (S, view, c, ghosts) =>
    ghosts.map(ghost => cmd({ k: "tpl", ghost, kind: KINDS.patrol, center: [c[0], c[1]],
                              onDetect: "aggressive", range: clampRange(CMD_RANGE_DEF) })),
  ambush: (S, view, c, ghosts, pack) => {
    const type = pickBait(pack, S.baitType);
    if (type === null || pileAt(view, c)) return [];
    S.baitType = type;
    return ghosts.map(ghost => cmd({ k: "tplClear", ghost }))
      .concat([{ k: "bait", type, x: c[0], y: c[1] }]);
  },
};

// by kind: does a tap need a living picked ghost? AMBUSH does not: the bait
// and its radar belong to the maze and take every living ghost (spec)
const NEEDS_GHOST = { position: true, patrol: true, ambush: false };

/** a tap on the plan's cell: the kind's TAP for the living picked ghosts;
 *  a wall cell moves to the nearest open one. [] for POSITION / PATROL with no ghost
 *  to order; AMBUSH still sends its bait (no tplClear) */
function tapCell(S, view, cell, pack){
  const ghosts = livingSel(S, view);
  if (!Object.hasOwn(TAP, S.type) || (NEEDS_GHOST[S.type] && !ghosts.length)) return [];
  const c = nearestOpen(view, cellAt(view, cell));
  return c ? TAP[S.type](S, view, c, ghosts, pack) : [];
}

/** CLEAR: take the bait back (the relay returns it to the pack) */
function pressClear(){ return [{ k: "bait", clear: true }]; }

/** the group loses the ghosts that no longer exist in the View; an eaten
 *  ghost stays picked (it revives: reviveAfter) and gets no order while
 *  eaten (livingSel). True when the group changed. */
function syncFromView(S, view){
  const n = ((view && view.ghosts) || []).length;
  const gone = [...S.sel].filter(g => !(g < n));
  for (const g of gone) S.sel.delete(g);
  return gone.length > 0;
}

export { clampRange, newState, orderInView, pressGhost, pressAll, allPicked, pressType, tapCell,
         pressClear, livingSel, syncFromView, pickBait, baitBlock };
