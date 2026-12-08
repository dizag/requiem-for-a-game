// src/adapters/hud-dom/command-panel-rules.js — the command panel's rules,
// no DOM: the kinds table, the area and cell helpers (regionOf, cellAt,
// nearestOpen). command-orders.js (what each press does) builds on these.
import { DEFAULTS } from "../../config/numbers.js";

// the panel's three kinds -> the template kind each sends (AMBUSH sends none:
// tplClear frees the ghost, the world's bait radar does the rest). The old
// kinds (route, hunt, mods) stay in the world rules, not in the panel.
const KINDS = { position: "ghost.position", patrol: "ghost.patrol", ambush: null };
// the panel's modifiers (data-mod) -> the {k:"mod"} command's mod, null = none
const MODS = { none: null, stealth: "stealth", rush: "rush" };
const MODS_VIEW = "ghost-mods";   // the plugin whose View entry holds the ghosts' modifiers
// the command limits (config.json "commands"; the plugins check the same numbers)
const { CMD_RANGE_MIN, CMD_RANGE_MAX } = DEFAULTS;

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

/** the open cell nearest to cell (itself when open): rings of growing
 *  radius, first in scan order; null when the maze has none */
function nearestOpen(view, cell){
  const [cx, cy] = cell, max = Math.max(view.cols, view.rows);
  for (let r = 0; r <= max; r++)
    for (let y = cy - r; y <= cy + r; y++)
      for (let x = cx - r; x <= cx + r; x++){
        const inside = x >= 0 && y >= 0 && x < view.cols && y < view.rows;
        if (inside && Math.max(Math.abs(x - cx), Math.abs(y - cy)) === r && !isWall(view, [x, y]))
          return [x, y];
      }
  return null;
}

export { CMD_RANGE_MIN, CMD_RANGE_MAX, KINDS, regionOf, cellAt, isWall, modInView, nearestOpen };
