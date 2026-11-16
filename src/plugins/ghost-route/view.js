// ghost-route/view.js — adapter side of PATROL (ghost types Task 5, canvas
// 2D), after ghost-patrol/view.js. While the owner's panel is open (show)
// each route ghost's route is drawn in the ghost's colour: lines from point
// to point, closed back to the first (the ghost walks the route round), and
// each point a small disc with its number 1..n in route order. Pure: it
// reads only its arguments, never the world or globals, and touches no DOM
// at import.
//   ctx is in world space with cell centres at cell * cellPx (as
//   towers/view.js and ghost-patrol/view.js).

function drawRoute(ctx, route, color, cellPx){
  if (!Array.isArray(route) || route.length < 1) return;
  const P = route.map(([x, y]) => [x * cellPx, y * cellPx]);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, cellPx / 10);
  ctx.beginPath();
  ctx.moveTo(P[0][0], P[0][1]);
  for (let i = 1; i < P.length; i++) ctx.lineTo(P[i][0], P[i][1]);
  if (P.length > 2) ctx.lineTo(P[0][0], P[0][1]);
  ctx.stroke();
  const r = cellPx * 0.3;
  ctx.font = "700 " + Math.round(cellPx * 0.36) + "px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  for (let i = 0; i < P.length; i++){
    ctx.beginPath(); ctx.arc(P[i][0], P[i][1], r, 0, Math.PI * 2); ctx.stroke();
    ctx.fillText(String(i + 1), P[i][0], P[i][1]);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

// The render port's plugin draw: view = this plugin's View entry
// {show, ghosts:[{ghost, ci, route}]}; theme {cell, ghost:[colours]}.
function draw2d(ctx, view, theme){
  if (!view || !view.show) return;
  const pal = theme.ghost;
  for (const g of view.ghosts) drawRoute(ctx, g.route, pal[g.ci % pal.length], theme.cell);
}

export { drawRoute, draw2d };
