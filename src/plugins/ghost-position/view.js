// ghost-position/view.js — adapter side of POSITION (canvas 2D). The command
// panel's plan (command-plan.js) marks each POSITION ghost's point in the
// ghost's colour: a diamond on the cell. Pure: it reads only its arguments,
// never the world or globals, and touches no DOM at import.
//   ctx is in world space with cell centres at cell * cellPx.

function drawPoint(ctx, point, color, cellPx){
  if (!Array.isArray(point) || point.length !== 2) return;
  const cx = point[0] * cellPx, cy = point[1] * cellPx, r = cellPx * 0.45;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, cellPx / 10);
  ctx.beginPath();
  ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.stroke();
}

// No draw2d: drawn only in the command panel's plan, never on the maze.

export { drawPoint };
