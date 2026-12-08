// src/adapters/hud-dom/command-plan.js — the COMMAND panel's small live
// plan of the whole maze (spec 2026-11-29-command-panel-design, Task 3).
// Pure canvas drawing on a plain 2D ctx: no DOM lookup, no HTML, no theme
// import; colours come only from col = {ghost(ci), hero(i, view), ours,
// foreign, wall, ink (the route numbers' dark colour), neutral (a tower
// nobody holds), radar (the bait's ring), bait (its dot)}, and the sizes
// only from sz = {fadeAlpha, heroR, meR, ghostSize, ringGap, iconSize,
// routeR, routeFont, routeCover, tower (a tower's radius, % of a cell),
// baitRadar (the bait radar's radius, cells)}: the commands.plan.* numbers
// (numbers-table.js), in % except routeR / routeFont (CSS px), handed in
// by main.js (no config
// import here either). Plan space: cell (x, y) covers [x*cell, (x+1)*cell)
// on each axis.
// Draw order: walls, the siege towers, the bait's radar ring, the picked
// group's points, the ghosts, the live heroes
// with their marks (ring ours / foreign + a tiny line icon, heroMark).
import { drawArea } from "../../plugins/ghost-patrol/view.js";
import { drawPoint } from "../../plugins/ghost-position/view.js";
import { routePath } from "./plan-path.js";
import { drawHome } from "../../plugins/ghost-ambush/view.js";
import { orderInView } from "./command-orders.js";
import { ICON } from "./command-plan-icons.js";

const PCT = 100;                               // the sz values are in %
// ghost in the picked group (S.sel) vs the rest -> its alpha in %
const GHOST_ALPHA = { true: () => PCT, false: (sz) => sz.fadeAlpha };
// me vs others -> the dot's radius in % of a cell
const HERO_R = { true: (sz) => sz.meR, false: (sz) => sz.heroR };

/** the plan's size in a maxW x maxH box: whole cells, at least 2 px each */
function planLayout(cols, rows, maxW, maxH){
  const cell = Math.max(2, Math.floor(Math.min(maxW / cols, maxH / rows)));
  return { cell, w: cols * cell, h: rows * cell };
}

/** plan pixel (px, py) -> [x, y] cell, null outside the plan */
function planCell(L, view, px, py){
  if (!(px >= 0 && py >= 0 && px < L.w && py < L.h)) return null;
  return [Math.floor(px / L.cell), Math.floor(py / L.cell)];
}

// ---- heroMark: pure, tables only ----

// the modes where heroes are marked owner / transit / attack
const MARKED_MODE = { owned: true };

/** "owner" for the owner seat, the seat number for everyone else; the one
 *  function clans will replace */
function sideOf(view, i){
  const own = view.conquest ? view.conquest.ownerSeat : null;
  return { true: "owner", false: i }[i === own];
}

// first rule that holds names the why
const WHY_RULES = [
  { why: "none",    when: (v) => !Object.hasOwn(MARKED_MODE, v.mode) || !v.conquest },
  { why: "owner",   when: (v, i) => i === v.conquest.ownerSeat },
  { why: "transit", when: (v, i) => ((v.plugins && v.plugins.portals && v.plugins.portals.transit) || []).includes(i) },
  { why: "attack",  when: () => true },
];
const SIDE = { true: "ours", false: "foreign" };

/** hero i's marks as seen from seat me (default view.me; the commander,
 *  a watcher with no seat, passes the owner seat) -> {side, why} */
function heroMark(view, i, me = view.me){
  const why = WHY_RULES.find(r => r.when(view, i)).why;
  return { side: SIDE[sideOf(view, i) === sideOf(view, me)], why };
}

// ---- drawing ----

function drawWalls(ctx, view, c, col){
  ctx.fillStyle = col.wall;
  for (let i = 0; i < view.maze.length; i++){
    if (view.maze[i] !== 1) continue;
    ctx.fillRect((i % view.cols) * c, Math.floor(i / view.cols) * c, c, c);
  }
}

// a tower's holder -> its colour: a hero's, else the neutral grey
const TOWER_COL = { true: (col, v, h) => col.hero(h, v), false: (col) => col.neutral || col.wall };

/** the siege towers: a disc in the holder's colour with a dark rim and a
 *  small flag (pole + triangle) on it, radius sz.tower % of a cell */
function drawTowers(ctx, view, c, col, sz){
  const r = Math.max(2, c * sz.tower / PCT);
  ctx.save();                        // the strokes below must not leak to later drawers
  for (const tw of (view.siege ? view.siege.towers : [])){
    const x = (tw.x + 0.5) * c, y = (tw.y + 0.5) * c;
    const color = TOWER_COL[tw.holder >= 0](col, view, tw.holder);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = col.ink || col.wall; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - r * 2);
    ctx.lineTo(x + r, y - r * 1.5); ctx.lineTo(x, y - r); ctx.closePath();
    ctx.fillStyle = color; ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

/** a route as the ghost walks it (owner 2026-12-08): along the maze's
 *  corridors (plan-path.js), not straight from point to point; dashed
 *  (sz.pathDash % of a cell) and see-through (sz.pathAlpha %) in the
 *  ghost's colour. Cell centres at cell*c, as the plugins' drawings. */
function drawRoutePath(ctx, view, route, color, c, sz){
  const P = routePath(view, route);
  if (P.length < 2) return;
  const dash = c * sz.pathDash / PCT;
  ctx.save();
  ctx.globalAlpha = sz.pathAlpha / PCT;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, c / 6);
  ctx.setLineDash([dash, dash]);
  ctx.beginPath();
  ctx.moveTo(P[0][0] * c, P[0][1] * c);
  for (let i = 1; i < P.length; i++) ctx.lineTo(P[i][0] * c, P[i][1] * c);
  ctx.stroke();
  ctx.restore();
}

// each kind of point -> its drawing (cell centres at cell*c, hence the
// half-cell shift below): the plugins' own area, point and home, the plan's route
const POINT_DRAW = [
  { key: "area",   draw: (ctx, view, v, color, c) => drawArea(ctx, v, color, c) },
  { key: "point",  draw: (ctx, view, v, color, c) => drawPoint(ctx, v, color, c) },
  { key: "route",  draw: (ctx, view, v, color, c, sz) => drawRoutePath(ctx, view, v, color, c, sz) },
  { key: "home",   draw: (ctx, view, v, color, c) => drawHome(ctx, v, color, c) },
];

/** the route's numbers, readable on the plan: a disc of sz.routeR px (at
 *  least sz.routeCover % of a cell) in the ghost's colour per point, its
 *  number (sz.routeFont px) in col.ink on it */
function drawRouteLabels(ctx, route, color, c, col, sz){
  if (!Array.isArray(route)) return;
  ctx.font = "700 " + sz.routeFont + "px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const rad = Math.max(sz.routeR, c * sz.routeCover / PCT);
  for (let i = 0; i < route.length; i++){
    const x = route[i][0] * c, y = route[i][1] * c;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col.ink || col.wall;
    ctx.fillText(String(i + 1), x, y);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

// the picked group's ghosts, ascending (S.sel is a Set)
const pickedOf = (S) => (S && S.sel ? [...S.sel].sort((a, b) => a - b) : []);

/** the orders of the picked group, as the View shows them */
function drawPoints(ctx, view, S, c, col, sz){
  for (const gi of pickedOf(S)){
    const g = view.ghosts[gi];
    const color = col.ghost(g ? g.ci : gi);
    const P = orderInView(view, gi);
    ctx.save();
    ctx.translate(c / 2, c / 2);
    for (const d of POINT_DRAW) d.draw(ctx, view, P[d.key], color, c, sz);
    drawRouteLabels(ctx, P.route, color, c, col, sz);
    ctx.restore();
  }
}

/** the bait on the floor (the View's artifacts floor, bait:true): its dot and
 *  the radar's ring, sz.baitRadar cells round it, dashed, in col.radar */
function drawBait(ctx, view, c, col, sz){
  const a = view.plugins && view.plugins.artifacts;
  const baits = (a && Array.isArray(a.floor) ? a.floor : []).filter(f => f.bait);
  if (!baits.length) return;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  for (const f of baits){
    const x = (f.x + 0.5) * c, y = (f.y + 0.5) * c;
    ctx.strokeStyle = col.radar;
    ctx.beginPath(); ctx.arc(x, y, sz.baitRadar * c, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = col.bait;
    ctx.beginPath(); ctx.arc(x, y, Math.max(2, c * sz.tower / PCT / 2), 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// a ghost square: filled, or hollow while eaten
const hollow = (ctx, x, y, s, color) => { ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.strokeRect(x, y, s, s); };
const GHOST_RECT = {
  true:  hollow,
  false: (ctx, x, y, s, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, s, s); },
};
// a ghost not picked: a full-alpha outline in its own colour over its faded
// body, so all of them stay easy to see (the eaten one is an outline already)
const FADED_RIM = { true: hollow, false: () => {} };

function drawGhosts(ctx, view, S, c, col, sz){
  const s = Math.max(2, c * sz.ghostSize / PCT);
  for (let i = 0; i < view.ghosts.length; i++){
    const g = view.ghosts[i];
    const picked = !!(S && S.sel && S.sel.has(i)), x = (g.x + 0.5) * c - s / 2, y = (g.y + 0.5) * c - s / 2;
    ctx.globalAlpha = GHOST_ALPHA[picked](sz) / PCT;
    GHOST_RECT[!!g.eaten](ctx, x, y, s, col.ghost(g.ci));
    ctx.globalAlpha = 1;
    FADED_RIM[!picked && !g.eaten](ctx, x, y, s, col.ghost(g.ci));
  }
  ctx.globalAlpha = 1;
}

/** every alive hero (shield and stealth ignored): a dot, a ring, an icon
 *  (its half size at most half a cell); marks as seen from seat me */
function drawHeroes(ctx, view, c, col, sz, me){
  for (let i = 0; i < view.heroes.length; i++){
    const h = view.heroes[i];
    if (!h || !h.alive) continue;
    const x = (h.x + 0.5) * c, y = (h.y + 0.5) * c;
    const r = Math.max(1, c * HERO_R[i === me](sz) / PCT);
    ctx.fillStyle = col.hero(i, view);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    const m = heroMark(view, i, me);
    ctx.strokeStyle = col[m.side];
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y, r + Math.max(1, c * sz.ringGap / PCT), 0, Math.PI * 2); ctx.stroke();
    ICON[m.why](ctx, x + r, y - r, Math.min(c / 2, Math.max(2, r * sz.iconSize / PCT)));
  }
}

/** the whole plan: walls, the bait, the picked group's points, ghosts, heroes; me =
 *  the seat the hero marks are seen from (default view.me) */
function drawPlan(ctx, view, S, L, col, sz, me = view.me){
  const c = L.cell;
  drawWalls(ctx, view, c, col);
  drawTowers(ctx, view, c, col, sz);
  drawBait(ctx, view, c, col, sz);
  drawPoints(ctx, view, S, c, col, sz);
  drawGhosts(ctx, view, S, c, col, sz);
  drawHeroes(ctx, view, c, col, sz, me);
}

export { planLayout, planCell, drawPlan, heroMark };
