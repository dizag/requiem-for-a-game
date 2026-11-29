// src/adapters/hud-dom/command-panel-rules.js — the command panel's rules,
// no DOM: the kinds / modifiers tables, the area / route / home cells and
// the tpl + mod commands an order sends. command-orders.js (what each press
// does) builds on these.
import { DEFAULTS } from "../../config/numbers.js";

// the panel's types -> the template kinds the plugins register
const KINDS = { guard: "ghost.patrol", patrol: "ghost.route", hunt: "ghost.hunt",
                ambush: "ghost.ambush" };
// the panel's modifiers (data-mod) -> the {k:"mod"} command's mod, null = none
const MODS = { none: null, stealth: "stealth", rush: "rush" };
const MODS_VIEW = "ghost-mods";   // the plugin whose View entry holds the ghosts' modifiers
// the command limits (config.json "commands"; the plugins check the same numbers)
const { ROUTE_MIN, ROUTE_MAX, CMD_RANGE_MIN, CMD_RANGE_MAX } = DEFAULTS;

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
 *  s.type: guard / patrol / hunt / ambush, none = "guard" */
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

/** true when the whole cell [x, y] is a wall of the View's maze */
function isWall(view, cell){
  return view.maze[cell[1] * view.cols + cell[0]] === 1;
}

/** ghost g's modifier as the row's value, from the ghost-mods plugin's
 *  View entry (there while the panel is open); "none" without one */
function modInView(view, g){
  const d = view && view.plugins && view.plugins[MODS_VIEW];
  const e = d && Array.isArray(d.ghosts) ? d.ghosts.find(x => x.ghost === g) : null;
  return e && Object.hasOwn(MODS, e.mod) ? e.mod : "none";
}

export { CMD_RANGE_MIN, CMD_RANGE_MAX, regionOf, cellAt, addPoint, tplCmd, applyIntents,
         isWall, modInView };
