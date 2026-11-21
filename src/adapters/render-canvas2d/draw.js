// render-canvas2d/draw.js — the 2D canvas's shared drawing helpers: what
// the game's renderer (render.js, around my hero) and the admin page's
// whole-map renderer (whole.js, the whole maze) both draw the same way.
// Each helper takes the context, the theme T (themeOf) and the View, and
// draws in world space (cell centres at cell * CELL) unless it says
// otherwise. No state, no DOM, no colour of its own: every colour is the
// theme's (src/adapters/assets-pixelnight).

/** @typedef {import("../../core/view.js").View} View */

const CELL = 34;                     // pixels per cell (world space)
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];   // N E S W

const font = (px, bold, fam) => (bold ? "700 " : "") + px + "px " + fam;

// the assets the 2D canvas draws with, by short name
function themeOf(A){
  return {
    bg: A.get("bg"), wall: A.get("wall"), dot: A.get("dot"), en: A.get("energizer"),
    hero: A.get("hero"), ghost: A.get("ghost"), tower: A.get("tower"),
    pal: A.get("palette"), hud: A.get("hud"), parcel: A.get("parcel"),
  };
}
// what a plugin's draw2d gets as its theme (src/ports/render.js PluginTheme)
const pluginTheme = (T) => Object.freeze({ cell: CELL, halo: T.tower.halo, core: T.tower.core,
                                           ghost: T.pal.ghost, player: T.pal.player,
                                           parcel: T.parcel });

// the "frightened ghost" look for the viewer at `seat` (siege Task 15, spec
// §7.1): outside owned, any alive hero on power (the core's w.frt); in owned
// the ghosts never panic, so only a powered attacker (not the owner) sees
// them frightened, as they are the ones it can eat
function frightFor(v, seat){
  if (v.mode !== "owned") return v.heroes.some(h => h.alive && h.pow > 0);
  const h = v.heroes[seat];
  return !!(h && h.alive && h.pow > 0 && v.conquest && seat !== v.conquest.ownerSeat);
}

// an owned maze's 8 seats need 8 colours; elsewhere the player palette
const seatPal = (T, v) => (v.siege && T.pal.seat) || T.pal.player;
function heroCol(T, v, i){
  const PP = seatPal(T, v), h = v.heroes[i];
  return PP[(h && Number.isInteger(h.ci) ? h.ci : i) % PP.length];
}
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

// each plugin's draw2d, in plugin order, with its own View entry
function drawPlugins(ctx, views, theme, v){
  for (const id of Object.keys(v.plugins)){
    const m = views[id];
    if (m && typeof m.draw2d === "function") m.draw2d(ctx, v.plugins[id], theme);
  }
}

// towers [{x, y, holder, ready}] for which keep(x, y) holds (siege Task 20,
// spec §7.3): a dark plinth ringed in the holder's colour with its pennant
// (a neutral tower, holder -1: a grey ring, no pennant), and the tower
// energizer on top only while it is there (ready)
function drawTowers(ctx, T, v, towers, keep){
  const epulse = pulseAt(v);
  for (const tw of towers){
    if (!keep(tw.x, tw.y)) continue;
    const cx = tw.x * CELL, cy = tw.y * CELL;
    const col = tw.holder >= 0 ? heroCol(T, v, tw.holder) : (T.tower.neutral || T.hero.dead);
    ctx.fillStyle = T.tower.base || T.wall.shade;
    ctx.beginPath(); ctx.arc(cx, cy, 15, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, 13.5, 0, Math.PI * 2); ctx.stroke();
    if (tw.holder >= 0){
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx + 9, cy - 6); ctx.lineTo(cx + 9, cy - 26); ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(cx + 9, cy - 26); ctx.lineTo(cx + 22, cy - 21.5); ctx.lineTo(cx + 9, cy - 17);
      ctx.closePath(); ctx.fill();
    }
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

export { CELL, DIRS, font, themeOf, pluginTheme, frightFor, heroCol, drawWalls, drawDots,
         drawEnergizers, drawPlugins, drawTowers, ghostCol, drawGhost };
