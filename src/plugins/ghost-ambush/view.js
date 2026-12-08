// ghost-ambush/view.js — adapter side of AMBUSH (ghost types Task 5, canvas
// 2D), after ghost-patrol/view.js. The command panel's plan
// (command-plan.js) gives each ambush ghost's home cell gets a mark in the ghost's colour: a ring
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

// No draw2d (owner 2026-12-08): drawn only in the command panel's plan
// (command-plan.js), never on the maze the hero plays in.

export { drawHome };
