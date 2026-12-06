// mission/view.js — adapter side of the mission plugin (canvas 2D), the
// package's "Pixel night" look (economy Task 15), drawn in code as the bomb
// boxes are: a package is a square box with a tape cross and a rim; a
// carried package is a smaller one floating above another hero (owner
// 2026-12-06: the mark above my own hero shook; mine is a still icon in the
// HUD, hud-dom/carry.js, by drawParcel). It reads only
// the view object it is given, never the world, NET or globals, and
// touches no DOM at import time.
//   view  {parcels:[{x, y}], carried:[{id, x, y}]} (cell coordinates)
//   theme {cell, parcel: {body, tape, rim}} (assets-pixelnight's parcel);
//         no parcel look: nothing is drawn (this file holds no colour)
//   me    my seat (v.me): its carried mark is not drawn here
// ctx is already transformed into world space, cell centres at cell * x/y.

// sizes as fractions of theme.cell
const BOX_SIDE = 0.56;    // a floor package's side
const MARK_SIDE = 0.34;   // a carried package's side
const MARK_LIFT = 0.62;   // how far above its hero's centre the carried one floats
const TAPE_W = 0.22;      // the tape's width, a fraction of the box's side
const RIM_W = 0.08;       // the rim's line width, a fraction of the box's side
const HALF = 0.5;

function drawParcel(ctx, cx, cy, side, P){
  const x = cx - side * HALF, y = cy - side * HALF, tape = side * TAPE_W;
  ctx.fillStyle = P.body;
  ctx.fillRect(x, y, side, side);
  ctx.fillStyle = P.tape;
  ctx.fillRect(cx - tape * HALF, y, tape, side);
  ctx.fillRect(x, cy - tape * HALF, side, tape);
  ctx.strokeStyle = P.rim;
  ctx.lineWidth = side * RIM_W;
  ctx.strokeRect(x, y, side, side);
}

function draw2d(ctx, view, theme, me){
  const P = theme && theme.parcel;
  if (!view || !P) return;
  const CELL = theme.cell;
  for (const p of view.parcels || []) drawParcel(ctx, p.x * CELL, p.y * CELL, BOX_SIDE * CELL, P);
  for (const c of view.carried || [])
    if (c.id !== me) drawParcel(ctx, c.x * CELL, (c.y - MARK_LIFT) * CELL, MARK_SIDE * CELL, P);
}

export { draw2d, drawParcel };
