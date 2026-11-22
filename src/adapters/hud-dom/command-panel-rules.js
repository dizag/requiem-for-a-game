// src/adapters/hud-dom/command-panel-rules.js — the command panel's rules,
// no DOM: the types / kinds / modifiers tables, picking a ghost, the area /
// route / home cells, the tpl + mod commands APPLY sends, and a click / drag
// on the maze per type (TAP / DRAG). command-panel.js re-exports these and
// keeps the DOM part (createCommandPanel).
import { DEFAULTS } from "../../config/numbers.js";

// the panel's types -> the template kinds the plugins register
const TYPES = ["guard", "patrol", "hunt", "ambush"];
const KINDS = { guard: "ghost.patrol", patrol: "ghost.route", hunt: "ghost.hunt",
                ambush: "ghost.ambush" };
// the panel's modifiers (data-mod) -> the {k:"mod"} command's mod, null = none
const MODS = { none: null, stealth: "stealth", rush: "rush" };
const MODS_VIEW = "ghost-mods";   // the plugin whose View entry holds the ghosts' modifiers
// the command limits (config.json "commands"; the plugins check the same numbers)
const { ROUTE_MIN, ROUTE_MAX, CMD_RANGE_MIN, CMD_RANGE_MAX } = DEFAULTS;
const PICK_R = 1.0;          // a click within one cell of a ghost picks it
const DRAG_PX = 6;           // a press that moves less is a click

/** the ghost nearest to (wx, wy) within PICK_R cells -> its ci, else -1 */
function pickGhost(view, wx, wy){
  let best = -1, bd = PICK_R * PICK_R;
  for (const g of view.ghosts){
    if (g.eaten) continue;
    const d = (g.x - wx) * (g.x - wx) + (g.y - wy) * (g.y - wy);
    if (d <= bd){ bd = d; best = g.ci; }
  }
  return best;
}

/** two maze points (cells) -> [x0, y0, x1, y1] whole cells inside the maze */
function regionOf(view, a, b){
  const cx = (x) => Math.max(0, Math.min(view.cols - 1, Math.round(x)));
  const cy = (y) => Math.max(0, Math.min(view.rows - 1, Math.round(y)));
  const x0 = cx(a[0]), x1 = cx(b[0]), y0 = cy(a[1]), y1 = cy(b[1]);
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
}

/** a maze point (cells) -> the whole cell [x, y] inside the maze */
function cellAt(view, w){
  return [Math.max(0, Math.min(view.cols - 1, Math.round(w[0]))),
          Math.max(0, Math.min(view.rows - 1, Math.round(w[1])))];
}

/** the route with one more point; at ROUTE_MAX points it stays as it is */
function addPoint(route, cell){
  const r = Array.isArray(route) ? route : [];
  return r.length >= ROUTE_MAX ? r : r.concat([[cell[0], cell[1]]]);
}

// the tpl command of each type from the panel's state s, null when it is
// not complete; d = {onDetect, range}, already clamped (field order = wire)
const TPL = {
  guard: (s, d) => (Array.isArray(s.region)
    ? { k: "tpl", ghost: s.ghost, kind: KINDS.guard, region: s.region.slice(),
        onDetect: d.onDetect, range: d.range } : null),
  patrol: (s, d) => {
    const r = s.route;
    if (!Array.isArray(r) || r.length < ROUTE_MIN || r.length > ROUTE_MAX) return null;
    return { k: "tpl", ghost: s.ghost, kind: KINDS.patrol, route: r.map(p => [p[0], p[1]]),
             onDetect: d.onDetect, range: d.range };
  },
  hunt: (s) => ({ k: "tpl", ghost: s.ghost, kind: KINDS.hunt }),
  ambush: (s) => (Array.isArray(s.home)
    ? { k: "tpl", ghost: s.ghost, kind: KINDS.ambush, home: [s.home[0], s.home[1]] } : null),
};

/** the panel's choice -> the tpl command, or null when it is not complete.
 *  s.type: one of TYPES, none = "guard" */
function tplCmd(s){
  if (!s || !(s.ghost >= 0)) return null;
  const type = s.type || "guard";
  if (!Object.hasOwn(TPL, type)) return null;
  const range = Math.max(CMD_RANGE_MIN, Math.min(CMD_RANGE_MAX, Math.round(+s.range) || CMD_RANGE_MIN));
  const onDetect = s.onDetect === "aggressive" ? "aggressive" : "passive";
  return TPL[type](s, { onDetect, range });
}

/** what APPLY sends for the panel's choice s: the tpl command, then the
 *  modifier's {k:"mod"} unless it is none, each as a {k:"cmd", c} intent;
 *  [] when the choice is not complete */
function applyIntents(s){
  const c = tplCmd(s);
  if (!c) return [];
  const mod = Object.hasOwn(MODS, s.mod) ? MODS[s.mod] : null;
  const cmds = mod ? [c, { k: "mod", ghost: c.ghost, mod }] : [c];
  return cmds.map(x => ({ k: "cmd", c: x }));
}

// what each type shows besides the common parts ([data-part] in the template)
const SHOW = {
  guard: ["area", "detect"],
  patrol: ["route", "detect"],
  hunt: [],
  ambush: ["home"],
};
// the hint under the type buttons, per type (text keys)
const HINT = { guard: "cmd.hint", patrol: "cmd.hintRoute", hunt: "cmd.hintHunt",
               ambush: "cmd.hintHome" };

/** true when the whole cell [x, y] is a wall of the View's maze */
function isWall(view, cell){
  return view.maze[cell[1] * view.cols + cell[0]] === 1;
}

// a click on an open cell (not on a ghost), per type; other types ignore it
const TAP = {
  patrol: (S, cell) => { S.route = addPoint(S.route, cell); },
  ambush: (S, cell) => { S.home = cell; },
};
// a drag from maze point a to b, per type; other types ignore it
const DRAG = {
  guard: (S, view, a, b) => { S.region = regionOf(view, a, b); },
};

/** ghost g's modifier as the row's value, from the ghost-mods plugin's
 *  View entry (there while the panel is open); "none" without one */
function modInView(view, g){
  const d = view && view.plugins && view.plugins[MODS_VIEW];
  const e = d && Array.isArray(d.ghosts) ? d.ghosts.find(x => x.ghost === g) : null;
  return e && Object.hasOwn(MODS, e.mod) ? e.mod : "none";
}

/** pick ghost g, whose modifier now is mod ("none" when left out); another
 *  ghost than the one picked starts from an empty area / route / home and
 *  its own modifier, so APPLY never sends one ghost's choice for another
 *  and a re-applied type keeps the ghost's modifier */
function selectGhost(S, g, mod){
  if (g !== S.ghost){
    S.region = null; S.route = []; S.home = null;
    S.mod = Object.hasOwn(MODS, mod) ? mod : "none";
  }
  S.ghost = g;
}

/** a click at maze point w (cells): picks a ghost within PICK_R, else the
 *  type's TAP on that cell — a wall cell adds nothing */
function tap(S, view, w){
  const g = pickGhost(view, w[0], w[1]);
  if (g >= 0){ selectGhost(S, g, modInView(view, g)); return; }
  const cell = cellAt(view, w);
  if (isWall(view, cell) || !Object.hasOwn(TAP, S.type)) return;
  TAP[S.type](S, cell);
}

/** a drag from maze point a to b: the type's DRAG, if it has one */
function drag(S, view, a, b){
  if (Object.hasOwn(DRAG, S.type)) DRAG[S.type](S, view, a, b);
}

export { TYPES, KINDS, MODS, MODS_VIEW, ROUTE_MIN, ROUTE_MAX, CMD_RANGE_MIN,
         CMD_RANGE_MAX, PICK_R, DRAG_PX, pickGhost, regionOf, cellAt, addPoint,
         TPL, tplCmd, applyIntents, SHOW, HINT, isWall, TAP, DRAG, modInView,
         selectGhost, tap, drag };
