// ghost-patrol/view.js — adapter side of the ghost patrol plugin (canvas 2D).
// drawArea marks a patrol's area (owner 2026-12-08: the cells within
// PATROL_AREA steps along the paths, not a square) in the ghost's colour: a
// small see-through square on each cell. The command panel's plan calls it
// (command-plan.js). Pure: it reads only its arguments, never the world or
// globals, and touches no DOM at import.
//   area    [[x, y], ...] the area's cells
//   color   CSS colour of the ghost
//   cellPx  pixels per cell; ctx is in world space with cell centres at
//           cell * cellPx (as towers/view.js).

const AREA_ALPHA = 0.35;   // drawing only: how see-through the marks are
const AREA_SIZE = 0.5;     // drawing only: a mark's side, of a cell

function drawArea(ctx, area, color, cellPx){
  if (!Array.isArray(area) || !area.length) return;
  const s = cellPx * AREA_SIZE;
  ctx.save();
  ctx.globalAlpha = AREA_ALPHA;
  ctx.fillStyle = color;
  for (const [x, y] of area) ctx.fillRect(x * cellPx - s / 2, y * cellPx - s / 2, s, s);
  ctx.restore();
}

// No draw2d (owner 2026-12-08): the orders are drawn only in the command
// panel's plan (command-plan.js), never on the maze the hero plays in.

export { drawArea };
