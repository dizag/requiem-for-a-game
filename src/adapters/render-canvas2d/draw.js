// render-canvas2d/draw.js — the 2D canvas's shared drawing helpers: what
// the game's renderer (render.js, around my hero) and the admin page's
// whole-map renderer (whole.js, the whole maze) both draw the same way.
// Each helper takes the context, the theme T (themeOf) and the View, and
// draws in world space (cell centres at cell * CELL) unless it says
// otherwise. No DOM, no colour of its own: every colour is the theme's
// (src/adapters/assets-pixelnight). The only state is the jump arcs' frame
// counter (createArcs), which a renderer owns.

/** @typedef {import("../../core/view.js").View} View */

import { createNotes } from "./jump.js";
import { ownerColour } from "./world-map.js";

const CELL = 34;                     // pixels per cell (world space)
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];   // N E S W

const font = (px, bold, fam) => (bold ? "700 " : "") + px + "px " + fam;

// the assets the 2D canvas draws with, by short name
function themeOf(A){
  return {
    bg: A.get("bg"), wall: A.get("wall"), dot: A.get("dot"), en: A.get("energizer"),
    hero: A.get("hero"), ghost: A.get("ghost"), tower: A.get("tower"),
    pal: A.get("palette"), hud: A.get("hud"), parcel: A.get("parcel"), art: A.get("art"),
    emblem: A.get("emblem"),
  };
}
// what a plugin's draw2d gets as its theme (src/ports/render.js PluginTheme)
// tints: {seat(i), owner()} -> a colour index or null (render.js opts);
// the plugins get them as colours: seatColour(i) / ownerColour() -> a
// colour or null (the towers' flags, owner 2026-12-05)
const tintColour = (T, f) => (...a) => { const k = f ? f(...a) : null;
  return Number.isInteger(k) ? ownerColour(T.pal.seat, k) : null; };
const pluginTheme = (T, tints = {}) => Object.freeze({ cell: CELL,
                                           seatColour: tintColour(T, tints.seat),
                                           ownerColour: tintColour(T, tints.owner), halo: T.tower.halo, core: T.tower.core,
                                           neutral: T.tower.neutral, base: T.tower.base,
                                           flag: T.tower.flag, edge: T.tower.edge,
                                           ghost: T.pal.ghost, player: T.pal.player,
                                           parcel: T.parcel,
                                           bomb: T.art.bomb, bombRim: T.art.bombRim,
                                           fuse: T.art.fuse, spark: T.art.spark });

// the "frightened ghost" look for the viewer at `seat` (siege Task 15, spec
// §7.1): outside owned, any alive hero on power (the core's w.frt); in owned
// the ghosts never panic, so each viewer on power sees them frightened unless
// they are its own (calm: the frame's extras, app/ghosts-mine.js): an attacker,
// and the owner once a flag is lost, can eat them (siege eatGhost; owner's
// report 2026-12-14: power in its own maze with a flag lost, the ghosts not blue)
function frightFor(v, seat, calm = false){
  if (v.mode !== "owned") return v.heroes.some(h => h.alive && h.pow > 0);
  const h = v.heroes[seat];
  return !!(h && h.alive && h.pow > 0) && !calm;
}

// an owned maze's 8 seats need 8 colours; elsewhere the player palette
const seatPal = (T, v) => (v.siege && T.pal.seat) || T.pal.player;
// a hero's colour: its player's own (tint(i): its home square's index into
// palette.seat, as on the world map; owner 2026-12-05) when known, else its
// seat's
function heroCol(T, v, i, tint){
  const k = tint ? tint(i) : null;
  if (Number.isInteger(k)) return ownerColour(T.pal.seat, k);
  const PP = seatPal(T, v), h = v.heroes[i];
  return PP[(h && Number.isInteger(h.ci) ? h.ci : i) % PP.length];
}
// owner 2026-12-08: a player's colour never changes, power too (a flag is an
// energizer); power is a ring in the power colour just outside the body.
// Drawn before the body; no power, nothing
const RING_GAP = 4, RING_W = 3;
const RING = {
  true: (ctx, T, x, y, r) => {
    ctx.strokeStyle = T.hero.power; ctx.lineWidth = RING_W;
    ctx.beginPath(); ctx.arc(x, y, r + RING_GAP, 0, Math.PI * 2); ctx.stroke();
  },
  false: () => {},
};
function powerRing(ctx, T, pow, x, y, r){ RING[pow > 0](ctx, T, x, y, r); }
// the energizers' pulse at the View's sim time
const pulseAt = (v) => 6.5 + 1.6 * Math.sin(v.simMs / 120);

// walls as one rock mass over the cells x0..x1, y0..y1 (outside the maze
// counts as open, so the border has its rim)
function drawWalls(ctx, T, v, x0, x1, y0, y1){
  const HALF = CELL / 2;
  const notWall = (x, y) => x < 0 || x >= v.cols || y < 0 || y >= v.rows ||
                            v.maze[y * v.cols + x] !== 1;
  const wallC = [], plateC = [], edgeS = [];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++){
      if (notWall(x, y)) continue;
      const cx = x * CELL, cy = y * CELL;
      wallC.push(cx, cy);
      if (((x * 73 + y * 151) & 3) === 1) plateC.push(cx, cy);
      if (notWall(x, y - 1)) edgeS.push(cx - HALF - 1.4, cy - HALF, cx + HALF + 1.4, cy - HALF);
      if (notWall(x, y + 1)) edgeS.push(cx - HALF - 1.4, cy + HALF, cx + HALF + 1.4, cy + HALF);
      if (notWall(x - 1, y)) edgeS.push(cx - HALF, cy - HALF - 1.4, cx - HALF, cy + HALF + 1.4);
      if (notWall(x + 1, y)) edgeS.push(cx + HALF, cy - HALF - 1.4, cx + HALF, cy + HALF + 1.4);
    }
  if (!wallC.length) return;
  const rects = (list, pad) => {
    ctx.beginPath();
    for (let i = 0; i < list.length; i += 2)
      ctx.rect(list[i] - HALF - pad, list[i + 1] - HALF - pad, CELL + 2 * pad, CELL + 2 * pad);
  };
  rects(wallC, 3); ctx.fillStyle = T.wall.shade; ctx.fill();
  rects(wallC, .4); ctx.fillStyle = T.wall.body; ctx.fill();
  rects(plateC, .4); ctx.fillStyle = T.wall.plate; ctx.fill();
  if (edgeS.length){
    ctx.beginPath();
    for (let i = 0; i < edgeS.length; i += 4){
      ctx.moveTo(edgeS[i], edgeS[i + 1]);
      ctx.lineTo(edgeS[i + 2], edgeS[i + 3]);
    }
    ctx.strokeStyle = T.wall.seam; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = T.wall.rim; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.lineWidth = 1;
  }
}

// the dots inside the cells x0..x1, y0..y1
function drawDots(ctx, T, v, x0, x1, y0, y1){
  ctx.shadowColor = T.dot.glow;
  ctx.shadowBlur = 5;
  ctx.fillStyle = T.dot.fill;
  ctx.beginPath();
  for (const k of v.dots){
    const x = (k / 1000) | 0, y = k % 1000;
    if (x < x0 || x > x1 || y < y0 || y > y1) continue;
    ctx.moveTo(x * CELL + 3.6, y * CELL);
    ctx.arc(x * CELL, y * CELL, 3.6, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.shadowBlur = 0;
}

// the energizers for which keep(x, y) holds
function drawEnergizers(ctx, T, v, keep){
  const epulse = pulseAt(v);
  for (const k of v.energ){
    const ex = (k / 1000) | 0, ey = k % 1000;
    if (!keep(ex, ey)) continue;
    ctx.fillStyle = T.en.halo;
    ctx.beginPath(); ctx.arc(ex * CELL, ey * CELL, epulse + 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = T.en.core;
    ctx.beginPath(); ctx.arc(ex * CELL, ey * CELL, epulse, 0, Math.PI * 2); ctx.fill();
  }
}

// each plugin's draw2d, in plugin order, with its own View entry and my seat
function drawPlugins(ctx, views, theme, v){
  for (const id of Object.keys(v.plugins)){
    const m = views[id];
    if (m && typeof m.draw2d === "function") m.draw2d(ctx, v.plugins[id], theme, v.me);
  }
}

// artifacts T11: the floor piles [{x, y, sprite}] by the skin's drawing
// (sprites: name -> fn(ctx, x, y, size, theme), box the fallback; none: no
// piles), for which keep(x, y) holds
function drawPiles(ctx, T, art, sprites, keep){
  if (!art || !sprites) return;
  const size = T.art.pile * CELL;
  for (const f of art.floor || []){
    if (!keep(f.x, f.y)) continue;
    const draw = sprites[f.sprite] ?? sprites.box;
    if (draw) draw(ctx, f.x * CELL, f.y * CELL, size, T.art);
  }
}
// a ring round each hero whose selected slot is a shield (art.shielded:
// hero ids), the hero at (px, py) = at(i) (null: not drawn)
function drawHalos(ctx, T, art, at){
  if (!art) return;
  ctx.strokeStyle = T.art.halo; ctx.lineWidth = T.art.haloW;
  for (const id of art.shielded || []){
    const p = at(id);
    if (!p) continue;
    ctx.beginPath(); ctx.arc(p[0], p[1], T.art.haloR * CELL, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.lineWidth = 1;
}
// a jump's arc {x0, y0, x1, y1} (cells), `age` frames old of T.art.arcFrames:
// a curve bulging T.art.arcLift cells off the line, fading as it ages
function drawArc(ctx, T, j, age){
  const n = T.art.arcFrames, lift = T.art.arcLift * CELL;
  const ax = j.x0 * CELL, ay = j.y0 * CELL, bx = j.x1 * CELL, by = j.y1 * CELL;
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
  ctx.save();
  ctx.globalAlpha = Math.max(0, 1 - age / n);
  ctx.strokeStyle = T.art.arc; ctx.lineWidth = T.art.arcW;
  ctx.beginPath(); ctx.moveTo(ax, ay);
  ctx.quadraticCurveTo((ax + bx) / 2 + dy / len * lift, (ay + by) / 2 - dx / len * lift, bx, by);
  ctx.stroke();
  ctx.restore();
}
// the jump arcs a renderer shows: each note plays T.art.arcFrames frames
// once (jump.js createNotes: a note kept in the view is never a second arc)
function createArcs(T){
  const notes = createNotes(T.art.arcFrames);
  return function draw(ctx, art){
    for (const a of notes(art && art.jumps, !!art)) drawArc(ctx, T, a.j, a.age);
  };
}

// towers [{x, y, holder, ready}] for which keep(x, y) holds (siege Task 20,
// spec §7.3): a dark plinth ringed in the holder's colour with its pennant
// (a neutral tower, holder -1: a grey ring, no pennant), and the tower
// energizer on top only while it is there (ready)
// a tower's pennant (theme tower.flag, fractions of a cell s): a pole and a
// triangle in `col`, both with a dark edge so an owner's flag stands out
// from its ring and the energizer of the same colour. Every tower flies one:
// grey while nobody holds it.
function drawPennant(ctx, TW, cx, cy, s, col){
  const F = TW.flag, px = cx + F.poleX * s, top = cy - F.pole * s, foot = cy - F.foot * s;
  ctx.strokeStyle = TW.edge; ctx.lineWidth = F.poleW + F.edgeW * 2;
  ctx.beginPath(); ctx.moveTo(px, foot); ctx.lineTo(px, top); ctx.stroke();
  ctx.strokeStyle = col; ctx.lineWidth = F.poleW;
  ctx.beginPath(); ctx.moveTo(px, foot); ctx.lineTo(px, top); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(px, top); ctx.lineTo(px + F.w * s, top + F.h * s / 2); ctx.lineTo(px, top + F.h * s);
  ctx.closePath();
  ctx.fillStyle = col; ctx.fill();
  ctx.strokeStyle = TW.edge; ctx.lineWidth = F.edgeW; ctx.stroke();
}

// a tower's mark at (cx, cy): a base disc of radius r, a ring of radius
// ringR and width ringW in `col`, and the pennant at scale s. The big screen
// (15, 13.5, 3, one cell) and the minimap (its own small sizes) share it.
function drawTowerMark(ctx, T, cx, cy, r, ringR, ringW, s, col, pennant = true){
  ctx.fillStyle = T.tower.base || T.wall.shade;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = ringW;
  ctx.beginPath(); ctx.arc(cx, cy, ringR, 0, Math.PI * 2); ctx.stroke();
  if (pennant) drawPennant(ctx, T.tower, cx, cy, s, col);
}

// pennant false: no flat flag (the 3D city stands one up)
function drawTowers(ctx, T, v, towers, keep, tint, pennant = true){
  const epulse = pulseAt(v);
  for (const tw of towers){
    if (!keep(tw.x, tw.y)) continue;
    const cx = tw.x * CELL, cy = tw.y * CELL;
    const col = tw.holder >= 0 ? heroCol(T, v, tw.holder, tint) : (T.tower.neutral || T.hero.dead);
    drawTowerMark(ctx, T, cx, cy, 15, 13.5, 3, CELL, col, pennant);
    ctx.lineWidth = 1;
    if (!tw.ready) continue;
    ctx.fillStyle = T.tower.halo;
    ctx.beginPath(); ctx.arc(cx, cy, epulse + 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = T.tower.core;
    ctx.beginPath(); ctx.arc(cx, cy, epulse - 1, 0, Math.PI * 2); ctx.fill();
  }
}

// a ghost's colour: frightened (blinking) when anyPow, else its palette one
function ghostCol(T, v, g, anyPow){
  return anyPow ? (((v.simMs >> 7) & 1) ? T.ghost.frightA : T.ghost.frightB)
                : T.pal.ghost[(g.ci || 0) % T.pal.ghost.length];
}
// one ghost at the point (px, py): its body (unless eaten) and its eyes
// looking along its heading turned by the camera (c, s = cos, sin of the
// angle; 1, 0 = no turn). Sizes are in the context's units.
function drawGhost(ctx, T, px, py, g, gcol, c, s){
  if (!g.eaten){
    ctx.save();
    ctx.shadowColor = gcol; ctx.shadowBlur = 11;
    ctx.fillStyle = gcol;
    ctx.beginPath(); ctx.arc(px, py, 12, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = T.ghost.rim; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px, py, 13.2, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  const d = DIRS[g.h];
  const ex = d[0] * c - d[1] * s, ey = d[0] * s + d[1] * c;
  ctx.fillStyle = T.ghost.eye;
  ctx.beginPath();
  ctx.arc(px + ex * 4 - ey * 3.6, py + ey * 4 + ex * 3.6, 3.2, 0, 7);
  ctx.arc(px + ex * 4 + ey * 3.6, py + ey * 4 - ex * 3.6, 3.2, 0, 7);
  ctx.fill();
  ctx.fillStyle = T.ghost.pupil;
  ctx.beginPath();
  ctx.arc(px + ex * 6 - ey * 3.6, py + ey * 6 + ex * 3.6, 1.5, 0, 7);
  ctx.arc(px + ex * 6 + ey * 3.6, py + ey * 6 - ex * 3.6, 1.5, 0, 7);
  ctx.fill();
}

export { CELL, DIRS, font, themeOf, pluginTheme, frightFor, heroCol, powerRing, drawWalls, drawDots,
         drawEnergizers, drawPlugins, drawTowers, drawTowerMark, ghostCol, drawGhost, drawPiles, drawHalos,
         drawArc, createArcs };
