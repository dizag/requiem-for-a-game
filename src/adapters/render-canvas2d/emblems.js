// render-canvas2d/emblems.js — owner 2026-12-08: each player's small sign
// (crown, feather, bow…) over its pacman and on its world-map squares, so
// two players of one colour still differ at a glance. The index comes from
// the app (worldmap/tint.js emblemOf), the list and its colours from the
// theme (assets-pixelnight "emblem": kinds, fill, rim), the shapes from here
// by name. Drawn upright (never turned with the pacman), a light body with
// a dark rim, so it reads on any colour and is never taken for a dot, a
// star or a power-up.
//
// drawEmblem(ctx, E, k, x, y, size): E the theme's emblem part, k any
//   integer (taken modulo E.kinds), (x, y) the sign's centre, size its full
//   height in pixels. A null k or an unknown name draws nothing.

// each shape's path on a box of half-size h round (0, 0); y grows down
const SHAPE = {
  crown(ctx, h){
    ctx.moveTo(-h, h * 0.7); ctx.lineTo(-h, -h * 0.5); ctx.lineTo(-h * 0.5, h * 0.05);
    ctx.lineTo(0, -h); ctx.lineTo(h * 0.5, h * 0.05); ctx.lineTo(h, -h * 0.5);
    ctx.lineTo(h, h * 0.7); ctx.closePath();
  },
  feather(ctx, h){
    ctx.moveTo(-h * 0.55, h); ctx.quadraticCurveTo(-h * 0.9, -h * 0.2, h * 0.6, -h);
    ctx.quadraticCurveTo(h * 0.6, h * 0.1, -h * 0.55, h); ctx.closePath();
  },
  bow(ctx, h){
    ctx.moveTo(0, 0); ctx.lineTo(-h, -h * 0.65); ctx.lineTo(-h, h * 0.65); ctx.closePath();
    ctx.moveTo(0, 0); ctx.lineTo(h, -h * 0.65); ctx.lineTo(h, h * 0.65); ctx.closePath();
    ctx.moveTo(h * 0.25, 0); ctx.arc(0, 0, h * 0.25, 0, Math.PI * 2);
  },
  horns(ctx, h){
    ctx.moveTo(-h * 0.35, h * 0.8); ctx.quadraticCurveTo(-h * 1.1, h * 0.2, -h * 0.8, -h);
    ctx.quadraticCurveTo(-h * 0.55, h * 0.05, h * 0.0, h * 0.5); ctx.closePath();
    ctx.moveTo(h * 0.35, h * 0.8); ctx.quadraticCurveTo(h * 1.1, h * 0.2, h * 0.8, -h);
    ctx.quadraticCurveTo(h * 0.55, h * 0.05, -h * 0.0, h * 0.5); ctx.closePath();
  },
  heart(ctx, h){
    ctx.moveTo(0, h * 0.9);
    ctx.bezierCurveTo(-h * 1.3, 0, -h * 0.6, -h * 1.1, 0, -h * 0.35);
    ctx.bezierCurveTo(h * 0.6, -h * 1.1, h * 1.3, 0, 0, h * 0.9); ctx.closePath();
  },
  leaf(ctx, h){
    ctx.moveTo(-h * 0.8, h * 0.8); ctx.quadraticCurveTo(-h * 0.8, -h * 0.8, h * 0.9, -h * 0.9);
    ctx.quadraticCurveTo(h * 0.8, h * 0.8, -h * 0.8, h * 0.8); ctx.closePath();
  },
  moon(ctx, h){
    ctx.arc(0, 0, h, Math.PI * 0.3, Math.PI * 1.7);
    ctx.arc(h * 0.45, -h * 0.05, h * 0.75, Math.PI * 1.45, Math.PI * 0.55, true); ctx.closePath();
  },
  antenna(ctx, h){
    ctx.rect(-h * 0.12, -h * 0.25, h * 0.24, h * 1.2);
    ctx.moveTo(h * 0.5, -h * 0.5); ctx.arc(0, -h * 0.5, h * 0.5, 0, Math.PI * 2);
  },
};

const at = (list, k) => list[((k % list.length) + list.length) % list.length];

function drawEmblem(ctx, E, k, x, y, size){
  if (!E || !Array.isArray(E.kinds) || E.kinds.length === 0 || !Number.isInteger(k)) return;
  const shape = SHAPE[at(E.kinds, k)];
  if (!shape) return;
  const h = size / 2;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath(); shape(ctx, h);
  ctx.lineJoin = "round"; ctx.lineWidth = Math.max(1, size / 8);
  ctx.strokeStyle = E.rim; ctx.stroke();
  ctx.fillStyle = E.fill; ctx.fill();
  ctx.restore();
}

// a hero's sign above its head on the board: f(seat) -> the index or null
// (render.js opts.seatEmblem), p the hero's screen point; E.size its height,
// E.lift how far above the hero's centre (theme numbers)
function heroEmblem(ctx, E, f, seat, p){
  if (E && f) drawEmblem(ctx, E, f(seat), p[0], p[1] - E.lift, E.size);
}

// the emblem kinds this painter knows (the theme's list must use these)
const EMBLEM_KINDS = Object.freeze(Object.keys(SHAPE));

export { drawEmblem, heroEmblem, EMBLEM_KINDS };
