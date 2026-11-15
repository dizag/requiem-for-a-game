// towers/view.js — adapter side of the towers plugin (canvas 2D). Draws the
// untaken towers the way pac-render.js draws an energizer today: a pulsing
// disc with a halo. It reads only the view object it is given, never the
// world, NET or globals, and touches no DOM at import time.
//   view  {simMs, towers:[{x, y, taken}]}  (cell coordinates)
//   theme {cell, halo?, core?}             (pixels per cell, colours)
// ctx is already transformed into world space (cell * x, cell * y), as for
// the energizers in pac-render.js.

function draw2d(ctx, view, theme){
  if (!view || !view.towers) return;
  const CELL = theme.cell;
  const pulse = 6.5 + 1.6 * Math.sin((view.simMs || 0) / 120);
  for (const t of view.towers){
    if (t.taken) continue;
    ctx.fillStyle = theme.halo || "rgba(120,240,255,.18)";
    ctx.beginPath(); ctx.arc(t.x * CELL, t.y * CELL, pulse + 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = theme.core || "#fff2b0";
    ctx.beginPath(); ctx.arc(t.x * CELL, t.y * CELL, pulse, 0, Math.PI * 2); ctx.fill();
  }
}

export { draw2d };
