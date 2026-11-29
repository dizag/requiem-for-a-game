// src/adapters/hud-dom/command-plan-icons.js — the tiny line icons the
// small plan (command-plan.js) puts beside a hero, keyed by heroMark's why.
// Lines only, no font, in the ctx's current strokeStyle. (x, y) is the
// icon's centre, s its half size in px.

/** a house: a square body under a roof */
function house(ctx, x, y, s){
  ctx.beginPath();
  ctx.moveTo(x - s, y); ctx.lineTo(x, y - s); ctx.lineTo(x + s, y);
  ctx.moveTo(x - s * 0.7, y); ctx.lineTo(x - s * 0.7, y + s);
  ctx.lineTo(x + s * 0.7, y + s); ctx.lineTo(x + s * 0.7, y);
  ctx.stroke();
}

/** two opposite arrows: -> on top, <- below */
function arrows(ctx, x, y, s){
  const a = s * 0.4, u = y - s * 0.4, d = y + s * 0.4;
  ctx.beginPath();
  ctx.moveTo(x - s, u); ctx.lineTo(x + s, u);
  ctx.moveTo(x + s - a, u - a); ctx.lineTo(x + s, u); ctx.lineTo(x + s - a, u + a);
  ctx.moveTo(x + s, d); ctx.lineTo(x - s, d);
  ctx.moveTo(x - s + a, d - a); ctx.lineTo(x - s, d); ctx.lineTo(x - s + a, d + a);
  ctx.stroke();
}

/** two crossed swords: the blades as an X, each with a short guard */
function swords(ctx, x, y, s){
  const g = s * 0.35, k = s * 0.5;
  ctx.beginPath();
  ctx.moveTo(x - s, y - s); ctx.lineTo(x + s, y + s);
  ctx.moveTo(x + s, y - s); ctx.lineTo(x - s, y + s);
  ctx.moveTo(x + k - g, y + k + g); ctx.lineTo(x + k + g, y + k - g);
  ctx.moveTo(x - k - g, y + k - g); ctx.lineTo(x - k + g, y + k + g);
  ctx.stroke();
}

// heroMark's why -> its icon (none draws nothing)
const ICON = {
  owner: house,
  transit: arrows,
  attack: swords,
  none: () => {},
};

export { ICON };
