// render-canvas2d/whole.js — the whole-map renderer (admin page Task 6): the
// Render port on a 2D canvas that fits the whole maze in the surface, for
// the admin page's map cards and (Task 7) its watch view. Same port as
// createCanvas2D ({mount, frame, dispose, toScreen, toWorld}), so the app's
// loop can drive it, plus setNames(names) (the hero labels) and
// setMarks(marks) (the map cards' marked cells, src/app/admin/maps.js
// mapMarks: the View carries no nest or start cells).
//
// It reads only the View, the assets, the plugin view modules and the marks;
// it draws with render.js's own helpers (draw.js) and the theme's colours.
// It draws every ghost of view.ghosts (the admin page builds a commander
// View). The legend explaining the colours is admin.html's markup, not drawn.
//
// Layer order of a frame:
//   1. background
//   2. world space (fitted): walls, the portal cells, the marks (ghost nest, start cells,
//      energizer start cells), dots, energizers, each plugin's draw2d (bombs
//      and flames among them), the towers (the holder's colour in an owned
//      maze, neutral otherwise), ghosts, heroes
//   3. screen space: the hero labels (font sized to the cell, theme `label`)

/** @typedef {import("../../core/view.js").View} View */

import { CELL, font, themeOf, pluginTheme, heroCol, drawWalls, drawDots, drawEnergizers,
         drawPlugins, drawTowers, frightFor, ghostCol, drawGhost, drawPiles, drawHalos } from "./draw.js";

const HERO_R = 13;            // a hero disc's radius (world-space units, as render.js)
const MARK_PAD = 2;           // a start / energizer mark's inset in its cell
const NO_MARKS = Object.freeze({ house: [], starts: [], energ: [], towers: [] });

/**
 * @param {{canvas?:*, assets:Object, views?:Object, portal?:number,
 *          t?:function(string, Object=): string}} opts
 *   portal: the maze value of a portal cell (the core's terrain CELL.PORTAL,
 *   handed in by the app; this adapter imports nothing from the core)
 */
function createWholeMap(opts){
  const T = themeOf(opts.assets);
  const M = opts.assets.get("mark");
  const L = opts.assets.get("label");
  const PORTAL = Number.isInteger(opts.portal) ? opts.portal : null;
  const views = opts.views || {};
  const t = opts.t || ((key) => key);
  const theme = pluginTheme(T);
  let el = null, ctx = null;
  let names = [], marks = NO_MARKS;

  function mount(surface){
    el = surface;
    ctx = el && el.getContext ? el.getContext("2d") : null;
  }
  function dispose(){ el = null; ctx = null; }
  function setNames(list){ names = Array.isArray(list) ? list.slice() : []; }
  function setMarks(m){ marks = { ...NO_MARKS, ...(m || {}) }; }

  // the fit: whole cells, the maze centred in the surface
  function fit(v){
    const W = el ? el.width : 0, H = el ? el.height : 0;
    const cell = Math.max(1, Math.floor(Math.min(W / v.cols, H / v.rows)));
    return { cell, ox: Math.floor((W - cell * v.cols) / 2), oy: Math.floor((H - cell * v.rows) / 2) };
  }

  function drawMarks(){
    const HALF = CELL / 2;
    ctx.fillStyle = M.house;
    for (const [x, y] of marks.house) ctx.fillRect(x * CELL - HALF, y * CELL - HALF, CELL, CELL);
    const box = (list, col, dash) => {
      ctx.strokeStyle = col; ctx.lineWidth = 3;
      ctx.setLineDash(dash);
      for (const [x, y] of list)
        ctx.strokeRect(x * CELL - HALF + MARK_PAD, y * CELL - HALF + MARK_PAD,
                       CELL - 2 * MARK_PAD, CELL - 2 * MARK_PAD);
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
    };
    box(marks.starts, M.start, []);
    box(marks.energ, M.energ, [6, 5]);
  }

  // the portal cells: the maze's own value, filled whole
  function drawPortals(v){
    if (PORTAL === null) return;
    const HALF = CELL / 2;
    let set = false;
    for (let i = 0; i < v.maze.length; i++){
      if (v.maze[i] !== PORTAL) continue;
      if (!set){ ctx.fillStyle = M.portal; set = true; }
      ctx.fillRect((i % v.cols) * CELL - HALF, Math.floor(i / v.cols) * CELL - HALF, CELL, CELL);
    }
  }

  // the towers: an owned maze's (with holders) or the map's, neutral; a
  // map tower is ready while it holds its energizer
  function towerList(v){
    if (v.siege) return v.siege.towers;
    const own = v.plugins.towers && v.plugins.towers.towers;
    const energ = new Set(v.energ);
    const ready = (x, y) => (own ? own.some((q) => q.x === x && q.y === y && !q.taken)
                                 : energ.has(x * 1000 + y));
    return marks.towers.map(([x, y]) => ({ x, y, holder: -1, ready: ready(x, y) }));
  }

  function drawHeroes(v){
    for (let i = 0; i < v.heroes.length; i++){
      const h = v.heroes[i];
      ctx.fillStyle = !h.alive ? T.hero.dead : h.pow > 0 ? T.hero.power : heroCol(T, v, i);
      ctx.beginPath(); ctx.arc(h.x * CELL, h.y * CELL, HERO_R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = T.hero.rim; ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.lineWidth = 1;
    }
  }

  function drawLabels(v, g){
    const px = Math.max(L.minPx, Math.min(L.maxPx, Math.round(g.cell * L.perCell)));
    ctx.font = font(px, true, T.hud.font);
    for (let i = 0; i < v.heroes.length; i++){
      const h = v.heroes[i];
      ctx.fillStyle = heroCol(T, v, i);
      ctx.fillText(names[i] || t("admin.maps.seat", { n: i + 1 }),
                   g.ox + (h.x + 0.5) * g.cell + g.cell / 2, g.oy + (h.y + 0.5) * g.cell - g.cell / 2);
    }
  }

  /** @param {View} v @param {number} [tick]  unused: the View is drawn as is */
  function frame(v, tick){
    if (!ctx || !v) return;
    const g = fit(v);
    ctx.fillStyle = T.bg.fill;
    ctx.fillRect(0, 0, el.width, el.height);
    ctx.save();
    ctx.translate(g.ox + g.cell / 2, g.oy + g.cell / 2);
    ctx.scale(g.cell / CELL, g.cell / CELL);
    drawWalls(ctx, T, v, 0, v.cols - 1, 0, v.rows - 1);
    drawPortals(v);
    drawMarks();
    drawDots(ctx, T, v, 0, v.cols - 1, 0, v.rows - 1);
    drawEnergizers(ctx, T, v, () => true);
    const art = v.plugins && v.plugins.artifacts;     // artifacts T11
    drawPiles(ctx, T, art, opts.sprites, () => true);
    drawPlugins(ctx, views, theme, v);
    drawHalos(ctx, T, art, (i) => { const h = v.heroes[i]; return h && h.alive ? [h.x * CELL, h.y * CELL] : null; });
    drawTowers(ctx, T, v, towerList(v), () => true);
    const anyPow = frightFor(v, v.me);
    for (const gh of v.ghosts)
      drawGhost(ctx, T, gh.x * CELL, gh.y * CELL, gh, ghostCol(T, v, gh, anyPow), 1, 0);
    drawHeroes(v);
    ctx.restore();
    drawLabels(v, g);
  }

  // cells <-> surface pixels, as frame() fits that View
  function toScreen(v, wx, wy){
    if (!el || !v) return null;
    const g = fit(v);
    return [g.ox + (wx + 0.5) * g.cell, g.oy + (wy + 0.5) * g.cell];
  }
  function toWorld(v, sx, sy){
    if (!el || !v) return null;
    const g = fit(v);
    return [(sx - g.ox) / g.cell - 0.5, (sy - g.oy) / g.cell - 0.5];
  }

  if (opts.canvas) mount(opts.canvas);
  return { mount, frame, dispose, toScreen, toWorld, setNames, setMarks };
}

export { createWholeMap };
