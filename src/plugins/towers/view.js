// towers/view.js — adapter side of the towers plugin (canvas 2D). Every tower
// is a dark plinth with a flag, so a new player sees the four towers from the
// start: a free tower flies a grey flag and carries the tower energizer (a
// pulsing disc with a halo); a taken tower flies the owner's colour, so four
// coloured flags say the maze is (nearly) theirs. It reads only the view
// object it is given, never the world, NET or globals, and touches no DOM at
// import time.
// A held tower (holder >= 0, MY ROOM) flies its holder's colour instead.
//   view  {simMs, towers:[{x, y, taken, holder}], ownerCi}  (cell coordinates)
//   theme {cell, halo?, core?, neutral?, base?, player?, flag?, edge?, standing?
//          (true: no flat flag — the 3D city stands one up, render-three-city/props),
//          seatColour?(seat), ownerColour?()} (a player's own colour or null)
// ctx is already transformed into world space (cell * x, cell * y), as for
// the energizers in pac-render.js. The plinth sizes are fractions of a cell
// (as draw.js drawTowers); the flag's are the theme's (theme.flag, shared
// with the siege towers), drawn with a dark edge (theme.edge) so the owner's
// flag stands out from its ring of the same colour (owner 2026-11-23).
const SIZE = Object.freeze({ plinth: 0.45, ring: 0.4 });
const FLAG = Object.freeze({ pole: 1.2, poleX: 0.3, foot: 0.2, w: 0.8, h: 0.55, poleW: 3, edgeW: 2 });
const EDGE = "rgba(2,6,18,.9)";

// a taken flag: its player's own colour when the page knows it
// (theme.seatColour / ownerColour, owner 2026-12-05). A held flag, else,
// its holder's seat colour (the colour its hero is drawn in); owner
// 2026-12-09: the away owner's flag, not known -> grey, never a palette
// guess (its first colour is yellow, like my own pacman)
const NEUTRAL = "#8b93a3";
const own = (f, ...a) => (typeof f === "function" ? f(...a) : null);
const seatPal = (theme, i) => { const p = theme.player; return p && p.length ? p[i % p.length] : null; };
function flagColour(view, theme, t){
  const grey = theme.neutral || NEUTRAL;
  if (!t.taken) return grey;
  if (t.holder >= 0) return own(theme.seatColour, t.holder) || seatPal(theme, t.holder) || grey;
  return own(theme.ownerColour) || grey;
}

function drawPlinth(ctx, theme, cx, cy, s, col){
  ctx.fillStyle = theme.base || "rgba(2,6,18,.75)";
  ctx.beginPath(); ctx.arc(cx, cy, SIZE.plinth * s, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy, SIZE.ring * s, 0, Math.PI * 2); ctx.stroke();
}

function drawFlag(ctx, theme, cx, cy, s, col){
  const F = theme.flag || FLAG, edge = theme.edge || EDGE;
  const px = cx + F.poleX * s, top = cy - F.pole * s, foot = cy - F.foot * s;
  ctx.strokeStyle = edge; ctx.lineWidth = F.poleW + F.edgeW * 2;
  ctx.beginPath(); ctx.moveTo(px, foot); ctx.lineTo(px, top); ctx.stroke();
  ctx.strokeStyle = col; ctx.lineWidth = F.poleW;
  ctx.beginPath(); ctx.moveTo(px, foot); ctx.lineTo(px, top); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(px, top); ctx.lineTo(px + F.w * s, top + F.h * s / 2); ctx.lineTo(px, top + F.h * s);
  ctx.closePath();
  ctx.fillStyle = col; ctx.fill();
  ctx.strokeStyle = edge; ctx.lineWidth = F.edgeW; ctx.stroke();
  ctx.lineWidth = 1;
}

function drawEnergizer(ctx, theme, cx, cy, pulse){
  ctx.fillStyle = theme.halo || "rgba(120,240,255,.18)";
  ctx.beginPath(); ctx.arc(cx, cy, pulse + 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = theme.core || "#fff2b0";
  ctx.beginPath(); ctx.arc(cx, cy, pulse - 1, 0, Math.PI * 2); ctx.fill();
}

function draw2d(ctx, view, theme){
  if (!view || !view.towers) return;
  const s = theme.cell;
  const pulse = 6.5 + 1.6 * Math.sin((view.simMs || 0) / 120);
  for (const t of view.towers){
    const cx = t.x * s, cy = t.y * s, col = flagColour(view, theme, t);
    drawPlinth(ctx, theme, cx, cy, s, col);
    if (!theme.standing) drawFlag(ctx, theme, cx, cy, s, col);   // the 3D city stands it up itself
    // ready: the energizer is on the cell (it comes back after a while)
    if (t.ready ?? !t.taken) drawEnergizer(ctx, theme, cx, cy, pulse);
  }
}

export { draw2d, flagColour };
