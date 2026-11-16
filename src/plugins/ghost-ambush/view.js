// ghost-ambush/view.js — adapter side of AMBUSH (ghost types Task 5, canvas
// 2D), after ghost-patrol/view.js. While the owner's panel is open (show)
// each ambush ghost's home cell gets a mark in the ghost's colour: a ring
// with a cross inside the cell. Pure: it reads only its arguments, never the
// world or globals, and touches no DOM at import.
//   ctx is in world space with cell centres at cell * cellPx.

function drawHome(ctx, home, color, cellPx){
  if (!Array.isArray(home) || home.length !== 2) return;
  const cx = home[0] * cellPx, cy = home[1] * cellPx, r = cellPx * 0.4, a = cellPx * 0.25;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, cellPx / 10);
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - a, cy - a); ctx.lineTo(cx + a, cy + a);
  ctx.moveTo(cx + a, cy - a); ctx.lineTo(cx - a, cy + a);
  ctx.stroke();
}

// The render port's plugin draw: view = this plugin's View entry
// {show, ghosts:[{ghost, ci, home}]}; theme {cell, ghost:[colours]}.
function draw2d(ctx, view, theme){
  if (!view || !view.show) return;
  const pal = theme.ghost;
  for (const g of view.ghosts) drawHome(ctx, g.home, pal[g.ci % pal.length], theme.cell);
}

export { drawHome, draw2d };
