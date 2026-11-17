// ghost-route — PATROL (ghost types Task 2): a ghost template that walks a
// route of cells. In an owned maze the owner gives a ghost the template kind
// "ghost.route" through ghost-patrol's {k:"tpl"} command:
//   {route:[[x,y], ...2..6 points], onDetect:"passive"|"aggressive", range:1..8}
// Stored entry {kind, route, onDetect, range, i}: i = the index of the route
// point the ghost heads to, 0 at first (it walks to route[0] first).
// Each decision of such a ghost (state machine Task 8: the layer
// ghostTemplate, state "router" = owned + a route entry; `target` =
// routeTarget, `aim` = routeAim, the same answer without moving i):
//   Detect  as GUARD (ghost-patrol's detect): the nearest alive foreign hero
//           within `range` BFS steps; aggressive -> its cell, passive ->
//           w.fleeCell(g, hero). The route index stays where it was.
//   Route   the ghost on route[i] -> i = (i + 1) % n; the answer is route[i]
//           (the core steers there by BFS).
// The limits 2..6 points and range 1..8 are command limits (spec), not game
// numbers: they stay here, not in config/numbers.js.
// Touch: dim gTpl "route-passive" | "route-aggressive" (ghost-patrol declares
// the dim; no row of its own — the general siege rows decide).
// No world layer, no legacyHash: the only state, i, rides in the template entry.
// View (Task 5): viewData -> the route for the owner's panel (view.js).
// Pure: no DOM, no Math.random, no time. `view` names the adapter-side module.
import { detect, key, reachableCell, ON_DETECT, ON_DETECT_KEYS } from "../ghost-patrol/index.js";
import tables from "./tables.json" with { type: "json" };

const KIND = "ghost.route";
const isInt = Number.isInteger;

// validation of the fields, first failure = the why; shared by the command
// (check) and the restore (valid)
function check(w, c){
  const r = c.route;
  if (!Array.isArray(r) || r.length < 2 || r.length > 6 ||
      !r.every(p => Array.isArray(p) && p.length === 2 && isInt(p[0]) && isInt(p[1]) &&
                    p[0] >= 0 && p[0] < w.COLS && p[1] >= 0 && p[1] < w.ROWS))
    return "bad route";
  if (!r.every(([x, y]) => reachableCell(w, x, y))) return "bad point";
  for (let j = 0; j < r.length; j++){
    const q = r[(j + 1) % r.length];
    if (r[j][0] === q[0] && r[j][1] === q[1]) return "same point";
  }
  if (ON_DETECT_KEYS.indexOf(c.onDetect) < 0) return "bad onDetect";
  if (!isInt(c.range) || c.range < 1 || c.range > 8) return "bad range";
  return null;
}

// stored params from a snapshot: the command's checks plus i in [0, n)
function valid(w, p){
  if (p.kind !== KIND) return "bad kind";
  const why = check(w, p);
  if (why) return why;
  if (!isInt(p.i) || p.i < 0 || p.i >= p.route.length) return "bad i";
  return null;
}

function make(c){
  return { kind: KIND, route: c.route.map(p => p.slice()), onDetect: c.onDetect,
           range: c.range, i: 0 };
}

// the ghost's answer {i: the route index to keep, k: the cell it heads for}
function answer(w, g){
  const p = w.tpl[g.ci];
  const gx = Math.round(g.x / 1000), gy = Math.round(g.y / 1000);
  const h = detect(w, gx, gy, p.range);
  if (h) return { i: p.i, k: ON_DETECT[p.onDetect](w, g, h) };
  const at = p.route[p.i];
  const i = at[0] === gx && at[1] === gy ? (p.i + 1) % p.route.length : p.i;
  const to = p.route[i];
  return { i, k: key(to[0], to[1]) };
}

const mine = (w, g) => { const p = w.tpl[g.ci]; return !!p && p.kind === KIND; };

// the layer ghostTemplate's methods and check (./tables.json)
const methods = {
  routeAim: (acc, { world, subject }) => answer(world, subject).k,
  routeTarget: (acc, { world, subject }) => {
    const a = answer(world, subject);
    world.tpl[subject.ci].i = a.i;
    return a.k;
  },
};
const checks = { tplRoute: mine };

// ghost types Task 5: the plugin's entry in the View (src/core/view.js), as
// ghost-patrol's: the ghosts with a route template, their route and colour
// index; show = the owner's command panel is open (extras.panelOpen), and
// view.js draws the routes only then. No route ghost -> no entry (null).
function viewData(w, extras){
  const ghosts = [];
  const tpl = w.tpl || [];
  for (let i = 0; i < tpl.length; i++){
    const p = tpl[i];
    if (!p || p.kind !== KIND) continue;
    ghosts.push({ ghost: i, ci: i, route: p.route.map(q => q.slice()) });   // tpl key = g.ci
  }
  if (!ghosts.length) return null;
  return { show: !!(extras && extras.panelOpen), ghosts };
}

const template = {
  kind: KIND, check, make, valid,
  gTpl: p => "route-" + p.onDetect,
};

export default {
  id: "ghost-route", version: 1,
  dims: [],
  layers: [],
  kinds: [],
  rules: [],
  actions: {},
  templates: [template],
  hooks: {},
  tables,
  methods,
  checks,
  // adapter side only: `await import(plugin.view)`; the core never loads it
  view: new URL("./view.js", import.meta.url).href,
  viewData,
};

export { KIND };
