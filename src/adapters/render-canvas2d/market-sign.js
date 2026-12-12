// render-canvas2d/market-sign.js — owner 2026-12-09: the market square on the
// world map carries a small market stall (a striped awning with a scalloped
// edge over a counter), upright, light body with a dark rim like the emblems,
// so it is told from a plain bronze square at a glance. The colours come from
// the theme (worldmap.marketSign {awning, stripe, rim, counter, coin,
// coinMark, coinSign, frame}); the sign is
// centred and sits a little low so the maze number (top-right) stays clear.
//
// drawMarketSign(ctx, S, r): S the theme's marketSign part, r the square's box {x, y, s}.

const STRIPES = 4;       // the awning's stripes
// owner 2026-12-12 ("make the market square recognisable"): a bigger stall,
// a gold coin on its counter and a bright frame round the whole square
const LEFT = 0.12;       // the sign's left edge, as a part of the square (76% wide)
const WIDTH = 0.76;      // the sign's width, as a part of the square
const TOP = 0.24;        // the awning's top edge
const AWNING_H = 0.2;    // the awning's straight part (the scallops hang below it)
const COUNTER_TOP = 0.6, COUNTER_BOTTOM = 0.88; // the counter's rows
const COUNTER_INSET = 0.04; // the counter is a bit narrower than the awning
const RIM_W = 1;         // the dark rim's line width, px
const COIN_R = 0.13;     // the coin's radius, as a part of the square
const COIN_FONT = 0.2;   // the coin's sign size, as a part of the square
const FRAME = 0.07;      // the bright frame's width, as a part of the square (at least 2 px)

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
function coin(ctx, S, r){
  const x = r.x + r.s / 2, y = r.y + (COUNTER_TOP + COUNTER_BOTTOM) / 2 * r.s, rad = COIN_R * r.s;
  ctx.fillStyle = S.coin; ctx.strokeStyle = S.rim; ctx.lineWidth = RIM_W;
  ctx.beginPath(); ctx.arc(x, y, rad, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
  ctx.fillStyle = S.coinMark; ctx.font = `bold ${Math.round(COIN_FONT * r.s)}px sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(S.coinSign, x, y + 0.5);
}
function frame(ctx, S, r){
  const w = Math.max(2, Math.round(FRAME * r.s));
  ctx.strokeStyle = S.frame; ctx.lineWidth = w;
  ctx.strokeRect(r.x + w / 2, r.y + w / 2, r.s - w, r.s - w);
}
// the pieces, back to front
const PARTS = [frame, counter, ...Array.from({ length: STRIPES }, (_, i) => (ctx, S, r) => stripe(ctx, S, r, i)), coin];

function drawMarketSign(ctx, S, r){
  for (const part of PARTS) part(ctx, S, r);
}
export { drawMarketSign };
