// assets-pixelnight/artifacts.js — the artifacts' drawings in the "Pixel
// night" look (artifacts spec 2026-11-22 §6.1, §6.10, plan Task 11): the
// skin's table name -> fn(ctx, x, y, size, theme). A catalog row's `icon`
// (the pack HUD) and `sprite` (a floor pile) are names in this table;
// spriteOf(name) is the drawing, the box for an unknown name.
//   ctx    a canvas 2D context, in any space (the maze's world space, or a
//          HUD icon's own pixels)
//   x, y   the drawing's centre; size its side (the same units)
//   theme  the colours: PIXEL_NIGHT.art (theme.js)
// Drawn in code, flat shapes and a soft rim, as the parcel and the towers
// are. No state, no DOM, no colour of its own.

const TURN = Math.PI * 2;

function disc(ctx, x, y, r, fill){
  ctx.fillStyle = fill;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TURN); ctx.fill();
}
function poly(ctx, pts, fill){
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
  ctx.closePath(); ctx.fill();
}
// points given in unit steps (u = size) from the centre
const at = (x, y, u, list) => list.map(([a, b]) => [x + a * u, y + b * u]);

// a crate: the body, a tape cross and a rim
function box(ctx, x, y, size, th){
  const h = size / 2;
  ctx.fillStyle = th.box; ctx.fillRect(x - h, y - h, size, size);
  ctx.fillStyle = th.boxTape;
  ctx.fillRect(x - h, y - size * 0.08, size, size * 0.16);
  ctx.fillRect(x - size * 0.08, y - h, size * 0.16, size);
  ctx.strokeStyle = th.boxRim; ctx.lineWidth = Math.max(1, size * 0.06);
  ctx.strokeRect(x - h, y - h, size, size);
  ctx.lineWidth = 1;
}
// a round bomb with a lit fuse
function bomb(ctx, x, y, size, th){
  const r = size * 0.36, cy = y + size * 0.08;
  disc(ctx, x, cy, r, th.bomb);
  ctx.strokeStyle = th.bombRim; ctx.lineWidth = Math.max(1, size * 0.06);
  ctx.beginPath(); ctx.arc(x, cy, r, 0, TURN); ctx.stroke();
  ctx.strokeStyle = th.fuse;
  ctx.beginPath(); ctx.moveTo(x + r * 0.5, cy - r * 0.8); ctx.lineTo(x + size * 0.3, y - size * 0.42);
  ctx.stroke();
  ctx.lineWidth = 1;
  disc(ctx, x + size * 0.3, y - size * 0.42, size * 0.08, th.spark);
}
// the bomb box on the floor: a crate with a bomb on its lid
function bombBox(ctx, x, y, size, th){
  box(ctx, x, y, size, th);
  bomb(ctx, x, y, size * 0.7, th);
}
// a kite shield with a dark boss
function shield(ctx, x, y, size, th){
  poly(ctx, at(x, y, size, [[-0.4, -0.42], [0.4, -0.42], [0.4, 0.02], [0, 0.46], [-0.4, 0.02]]), th.shield);
  disc(ctx, x, y - size * 0.06, size * 0.14, th.shieldCore);
}
// a boot with a sole
function boots(ctx, x, y, size, th){
  poly(ctx, at(x, y, size, [[-0.3, -0.44], [0.04, -0.44], [0.04, 0.12], [0.42, 0.16],
                            [0.42, 0.34], [-0.3, 0.34]]), th.boots);
  ctx.fillStyle = th.sole;
  ctx.fillRect(x - size * 0.3, y + size * 0.34, size * 0.72, size * 0.1);
}
// a lightning bolt
function bolt(ctx, x, y, size, th){
  poly(ctx, at(x, y, size, [[0.12, -0.48], [-0.3, 0.06], [-0.02, 0.06], [-0.14, 0.48],
                            [0.3, -0.08], [0.02, -0.08]]), th.bolt);
}
// a coil spring on a base plate
function spring(ctx, x, y, size, th){
  ctx.strokeStyle = th.spring; ctx.lineWidth = Math.max(1, size * 0.09);
  ctx.beginPath();
  ctx.moveTo(x - size * 0.3, y + size * 0.3);
  for (let i = 0; i < 4; i++){
    const yy = y + size * (0.2 - i * 0.18);
    ctx.lineTo(x + size * 0.3, yy); ctx.lineTo(x - size * 0.3, yy - size * 0.09);
  }
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.fillStyle = th.springBase;
  ctx.fillRect(x - size * 0.4, y + size * 0.32, size * 0.8, size * 0.12);
}
// a heart with a shine
function heart(ctx, x, y, size, th){
  disc(ctx, x - size * 0.2, y - size * 0.12, size * 0.24, th.heart);
  disc(ctx, x + size * 0.2, y - size * 0.12, size * 0.24, th.heart);
  poly(ctx, at(x, y, size, [[-0.43, -0.04], [0.43, -0.04], [0, 0.44]]), th.heart);
  disc(ctx, x - size * 0.24, y - size * 0.18, size * 0.07, th.heartShine);
}

const DRAW = Object.freeze({ bomb, bombBox, shield, boots, bolt, spring, heart, box });

// the drawing of `name`; an unknown name is the box
const spriteOf = (name) => (Object.hasOwn(DRAW, name) ? DRAW[name] : DRAW.box);

export { DRAW, spriteOf };
