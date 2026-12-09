// render-canvas2d/market-sign.js — owner 2026-12-09: the market square on the
// world map carries a small market stall (a striped awning with a scalloped
// edge over a counter), upright, light body with a dark rim like the emblems,
// so it is told from a plain bronze square at a glance. The colours come from
// the theme (worldmap.marketSign {awning, stripe, rim, counter}); the sign is
// centred and sits a little low so the maze number (top-right) stays clear.
//
// drawMarketSign(ctx, S, r): S the theme's marketSign part, r the square's box {x, y, s}.

const STRIPES = 4;       // the awning's stripes
const LEFT = 0.17;       // the sign's left edge, as a part of the square (about 66% wide)
const WIDTH = 0.66;      // the sign's width, as a part of the square
const TOP = 0.34;        // the awning's top edge
const AWNING_H = 0.16;   // the awning's straight part (the scallops hang below it)
const COUNTER_TOP = 0.66, COUNTER_BOTTOM = 0.84; // the counter's rows
const COUNTER_INSET = 0.04; // the counter is a bit narrower than the awning
const RIM_W = 1;         // the dark rim's line width, px

// one awning stripe: a straight body with a half circle hanging from it
function stripe(ctx, S, r, i){
  const w = WIDTH * r.s / STRIPES, x = r.x + LEFT * r.s + i * w;
  const y0 = r.y + TOP * r.s, y1 = y0 + AWNING_H * r.s;
  ctx.fillStyle = i % 2 === 0 ? S.awning : S.stripe;
  ctx.strokeStyle = S.rim; ctx.lineWidth = RIM_W;
  ctx.beginPath();
  ctx.moveTo(x, y0); ctx.lineTo(x + w, y0); ctx.lineTo(x + w, y1);
  ctx.arc(x + w / 2, y1, w / 2, 0, Math.PI, false);
  ctx.lineTo(x, y0); ctx.closePath();
  ctx.fill(); ctx.stroke();
}
function counter(ctx, S, r){
  const x = r.x + (LEFT + COUNTER_INSET) * r.s, w = (WIDTH - 2 * COUNTER_INSET) * r.s;
  const y = r.y + COUNTER_TOP * r.s, h = (COUNTER_BOTTOM - COUNTER_TOP) * r.s;
  ctx.fillStyle = S.counter; ctx.strokeStyle = S.rim; ctx.lineWidth = RIM_W;
  ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h);
}
// the pieces, back to front
const PARTS = [counter, ...Array.from({ length: STRIPES }, (_, i) => (ctx, S, r) => stripe(ctx, S, r, i))];

function drawMarketSign(ctx, S, r){
  for (const part of PARTS) part(ctx, S, r);
}
export { drawMarketSign };
