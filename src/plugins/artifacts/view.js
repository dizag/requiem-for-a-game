// artifacts/view.js — adapter side of the bombs (canvas 2D; artifacts T7:
// moved from the bombs plugin, a floor pile drawn as the old box), the
// placeholder look (Ruling 18, after towers/view.js; the real look comes with
// the design): a box is a small square, a bomb a filled circle, a burning
// cell a cross of two bars. It reads only the view object it is given, never
// the world, NET or globals, and touches no DOM at import time.
//   view  {bombs:[{x, y, fuse}], flames:[{x, y}], boxes:[{x, y}], stock}
//         (cell coordinates)
//   theme {cell, bomb?, flame?, box?}  (pixels per cell, colours)
// ctx is already transformed into world space, cell centres at cell * x/y.

// sizes as fractions of theme.cell
const BOX_SIDE = 0.5;     // the box square's side
const BOMB_R = 0.35;      // the bomb circle's radius
const FLAME_LEN = 1;      // a flame bar's length (one whole cell)
const FLAME_W = 0.4;      // a flame bar's thickness
const HALF = 0.5;
const FULL_TURN = Math.PI * 2;
// fallback colours when the theme has none
const BOX_COLOR = "#c8843a";
const BOMB_COLOR = "#1b1b1f";
const FLAME_COLOR = "rgba(255,150,40,.85)";

function square(ctx, cx, cy, side){
  ctx.fillRect(cx - side * HALF, cy - side * HALF, side, side);
}
function cross(ctx, cx, cy, len, wid){
  ctx.fillRect(cx - len * HALF, cy - wid * HALF, len, wid);
  ctx.fillRect(cx - wid * HALF, cy - len * HALF, wid, len);
}

function draw2d(ctx, view, theme){
  if (!view) return;
  const CELL = theme.cell;
  ctx.fillStyle = theme.box || BOX_COLOR;
  for (const b of view.boxes || []) square(ctx, b.x * CELL, b.y * CELL, BOX_SIDE * CELL);
  ctx.fillStyle = theme.flame || FLAME_COLOR;
  for (const f of view.flames || []) cross(ctx, f.x * CELL, f.y * CELL, FLAME_LEN * CELL, FLAME_W * CELL);
  ctx.fillStyle = theme.bomb || BOMB_COLOR;
  for (const b of view.bombs || []){
    ctx.beginPath(); ctx.arc(b.x * CELL, b.y * CELL, BOMB_R * CELL, 0, FULL_TURN); ctx.fill();
  }
}

export { draw2d };
