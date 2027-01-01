// render-canvas2d/camera-modes.js — the game renderer's cameras (desktop
// Task 4), one table by mode name:
//   "follow-rotate" (the default, mobile): the map turns by view.camera.angle
//     around my hero, who sits at the anchor and always points up, drawn
//     at the renderer's opts.followZoom (src/config/mobile.js; 1: CELL px a cell)
//   "fixed-north" (desktop): north up, the maze fitted to the surface
//     (camera-fit.js) with the desktop numbers {cellMin, cellMax, edgeCells}
//     the renderer is given (opts.desktop: src/config/desktop.js DESKTOP;
//     this adapter imports only its own files); it follows the hero only
//     when the maze does not fit
// MODES[mode].usable(desk) -> the mode can run with these numbers
// MODES[mode].ui(desk) -> the UI scale (ui-scale.js): 1, or the desktop's
//   desk.uiScale (its surface is CSS px x devicePixelRatio)
// MODES[mode].frame(v, at, W, H, last, desk, zoom) -> the camera of one frame (at:
// the hero the view follows, {x, y}; last: see toScreen below):
//   window {x0,x1,y0,y1}   the cells drawn
//   near(x, y, pad)        a world thing is close enough to draw
//   place(ctx)             the world-space transform (cells at x*CELL)
//   toScreen(wx, wy)       cells -> surface pixels (a cell's centre)
//   me                     my hero's spot on the surface
//   c, s                   the turn's cos / sin (ghost eyes, heroes)
//   heroAngle(h, mine)     a hero's mouth direction on the surface
//   actor(ctx, p, draw)    draws one actor at p, sized to the camera
//   grow(ctx)              sizes a hero drawn at the origin
//   minimap                draw the minimap
//   marker                 draw the north marker (fixed-north: north is up)
//   fit                    the fit (fixed-north) or null
//   queued(hero, dw, t) / wall(t)   the overlay texts
// MODES[mode].toScreen(v, wx, wy, last, W, H, zoom) -> the public mapping, from the
// last frame (last: {at, fit}; at null when that frame drew no hero; W, H
// the surface's size, null without one).

import { fitCamera } from "./camera-fit.js";
import { CELL, DIRS } from "./draw.js";

const R = 14;                        // cells drawn around my hero (follow-rotate, zoom 1)
const ANCHOR_UP = 140;               // my hero's height above the bottom (follow-rotate)
const QUEUED = { 1: "QUEUED: RIGHT ▸", 3: "QUEUED: LEFT ◂" };
const DIR_KEYS = ["dir.0", "dir.1", "dir.2", "dir.3"];   // N E S W

// the overlay texts by mode: queued(hero, dw, t) the queued turn, wall(t) the wall hint
// (exported: the 3D city shows the same texts for the same camera modes)
const HINTS = Object.freeze({
  "follow-rotate": { queued: (hero, dw) => QUEUED[dw] || "QUEUED: BACK ⇄", wall: () => "WALL — TURN OR 2×TAP = BACK" },
  "fixed-north": { queued: (hero, dw, t) => t("queue.compass", { dir: t(DIR_KEYS[hero.want]) }), wall: (t) => t("wall.compass") },
});

const anchorOf = (W, H) => [W / 2, H - ANCHOR_UP];

function turnedTo(AX, AY, px, py, c, s, zoom){
  const k = CELL * zoom;
  return (wx, wy) => [AX + (wx - px) * k * c - (wy - py) * k * s,
                      AY + (wx - px) * k * s + (wy - py) * k * c];
}

// an actor drawn at p, sized by k
function scaledActor(ctx, p, k, draw){ ctx.save(); ctx.translate(p[0], p[1]); ctx.scale(k, k); draw(0, 0); ctx.restore(); }

function followFrame(v, at, W, H, zoom){
  const [AX, AY] = anchorOf(W, H), px = at.x, py = at.y, reach = R / zoom;   // smaller cells: more of them
  const a = v.camera.angle, c = Math.cos(a), s = Math.sin(a);
  return {
    window: { x0: Math.floor(px - reach), x1: Math.ceil(px + reach), y0: Math.floor(py - reach), y1: Math.ceil(py + reach) },
    near: (x, y, pad) => !(Math.abs(x - px) > reach + pad || Math.abs(y - py) > reach + pad),
    place(ctx){ ctx.translate(AX, AY); ctx.rotate(a); ctx.scale(zoom, zoom); ctx.translate(-px * CELL, -py * CELL); },
    toScreen: turnedTo(AX, AY, px, py, c, s, zoom),
    me: [AX, AY], c, s,
    heroAngle(h, mine){
      if (mine) return -Math.PI / 2;
      const d = DIRS[h.h];
      return Math.atan2(d[0] * s + d[1] * c, d[0] * c - d[1] * s);
    },
    actor: (ctx, p, draw) => scaledActor(ctx, p, zoom, draw),
    grow(ctx){ ctx.scale(zoom, zoom); },
    minimap: true, marker: true, fit: null,
    ...HINTS["follow-rotate"],
  };
}

const centreOf = (f) => (wx, wy) => [f.ox + (wx + 0.5) * f.cell, f.oy + (wy + 0.5) * f.cell];

function northFrame(v, at, W, H, prev, desk){
  const f = fitCamera({ areaW: W, areaH: H, cols: v.cols, rows: v.rows, cellMin: desk.cellMin,
                        cellMax: desk.cellMax, edge: desk.edgeCells }, at, prev);
  const k = f.cell / CELL, toScreen = centreOf(f);
  const win = { x0: Math.max(0, Math.floor(-f.ox / f.cell)), x1: Math.min(v.cols - 1, Math.ceil((W - f.ox) / f.cell)),
                y0: Math.max(0, Math.floor(-f.oy / f.cell)), y1: Math.min(v.rows - 1, Math.ceil((H - f.oy) / f.cell)) };
  return {
    window: win,
    near: (x, y, pad) => x >= win.x0 - pad && x <= win.x1 + pad && y >= win.y0 - pad && y <= win.y1 + pad,
    place(ctx){ ctx.translate(f.ox + f.cell / 2, f.oy + f.cell / 2); ctx.scale(k, k); },
    toScreen, me: toScreen(at.x, at.y), c: 1, s: 0,
    heroAngle(h){ const d = DIRS[h.h]; return Math.atan2(d[1], d[0]); },
    actor: (ctx, p, draw) => scaledActor(ctx, p, k, draw),
    grow(ctx){ ctx.scale(k, k); },
    minimap: !f.whole, marker: false,
    fit: { ...f, cols: v.cols, rows: v.rows, W, H },
    ...HINTS["fixed-north"],
  };
}

// the fit was made for this maze's size (a new maze: no fit until drawn)
const fitsMaze = (f, v) => !!f && f.cols === v.cols && f.rows === v.rows;

// the last fit carries on (the dead zone) while the maze and the surface stay
const prevFit = (last, v, W, H) => {
  const f = last && last.fit;
  return fitsMaze(f, v) && f.W === W && f.H === H ? f : null;
};

const MODES = Object.freeze({
  "follow-rotate": {
    usable: () => true,
    ui: () => 1,
    frame: (v, at, W, H, last, desk, zoom = 1) => followFrame(v, at, W, H, zoom),
    toScreen(v, wx, wy, last, W, H, zoom = 1){
      const at = v && (last && last.at && last.at.me === v.me ? last.at : v.heroes[v.me]);
      if (!at) return null;
      const [AX, AY] = W == null ? [0, 0] : anchorOf(W, H), a = v.camera.angle;   // no surface: [0, 0]
      return turnedTo(AX, AY, at.x, at.y, Math.cos(a), Math.sin(a), zoom)(wx, wy);
    },
  },
  "fixed-north": {
    usable: (desk) => !!desk,
    ui: (desk) => (desk && desk.uiScale > 0 ? desk.uiScale : 1),
    frame: (v, at, W, H, last, desk) => northFrame(v, at, W, H, prevFit(last, v, W, H), desk),
    toScreen: (v, wx, wy, last) => (v && last && last.at && fitsMaze(last.fit, v) ? centreOf(last.fit)(wx, wy) : null),
  },
});

export { MODES, HINTS };
