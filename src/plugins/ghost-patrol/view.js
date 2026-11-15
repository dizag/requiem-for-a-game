// ghost-patrol/view.js — adapter side of the ghost patrol plugin (canvas 2D).
// drawRegion strokes a patrol region's outline in the ghost's colour; the
// owner's panel calls it while open (draw2d below, B0 T13). Pure: it reads only
// its arguments, never the world or globals, and touches no DOM at import.
//   region  [x0, y0, x1, y1] (cells, inclusive)
//   color   CSS colour of the ghost
//   cellPx  pixels per cell; ctx is in world space with cell centers at
//           cell * cellPx (as towers/view.js), so the outline runs along the
//           outer cell edges, half a cell out from the corner centers.

function drawRegion(ctx, region, color, cellPx){
  if (!region || region.length !== 4) return;
  const [x0, y0, x1, y1] = region;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, cellPx / 8);
  ctx.strokeRect((x0 - 0.5) * cellPx, (y0 - 0.5) * cellPx,
                 (x1 - x0 + 1) * cellPx, (y1 - y0 + 1) * cellPx);
}

// The render port's plugin draw (B0 T13): view = this plugin's View entry
// {show, ghosts:[{ghost, ci, region}]}; theme {cell, ghost:[colours]}.
// Outlines only while the owner's panel is open (show).
function draw2d(ctx, view, theme){
  if (!view || !view.show) return;
  const pal = theme.ghost;
  for (const g of view.ghosts) drawRegion(ctx, g.region, pal[g.ci % pal.length], theme.cell);
}

export { drawRegion, draw2d };
