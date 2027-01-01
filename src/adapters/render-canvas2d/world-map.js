// render-canvas2d/world-map.js — world-map Task 11: the world map painter on
// a 2D canvas. Simple shapes: a filled square per known square (mine, an
// owner's colour by ownerIdx, or empty; mine framed), an outline per fog cell (a
// neighbour I do not know), a dot on the square I am in. No colour of its
// own: palette is the theme's "worldmap" (src/adapters/assets-pixelnight);
// cellPx is the config's WORLDMAP_CELL_PX. The map's top-left cell is its
// model's bounds corner (x0, y0); y grows to the south, as on the grid.

import { drawMarketSign } from "./market-sign.js";
import { goalPulse } from "./world-map-goal.js";

const GAP = 0.08;        // a square's inset in its cell, as a part of the cell
const HERE_R = 0.32;     // the here dot's radius, as a part of the square (owner 2026-12-09: bigger)
const HERE_RIM = 2;      // the here dot's dark rim, px
const PING_R = 0.85;     // how far the here ping spreads, as a part of the square (past its edge)
const PING_W = 3;        // the ping ring's line, px
const BADGE_FONT = 0.26; // the tempo badge's font size, as a part of the square
const BADGE_PAD = 0.04;  // its distance from the square's corner, as a part of the square
const BADGE_FAMILY = "monospace";
const NUMBER_FONT = 0.26; // the maze number's font size, as a part of the square (top-right corner)
const TAG_FONT = 0.32;    // the owner's three characters' font size (bottom-right corner), as a part of the square

// an owner's colour by its index (any integer, negatives too)
const ownerColour = (owners, k) => owners[((k % owners.length) + owners.length) % owners.length];
// a cell's fill -> how it is drawn
const PAINT = {
  mine:    (ctx, P, c, r) => square(ctx, c.ownerIdx === null ? P.mine : ownerColour(P.owners, c.ownerIdx), r),
  // owner 2026-12-09: an owner the map cannot name is grey, never a guess
  foreign: (ctx, P, c, r) => square(ctx, c.ownerIdx === null ? P.unknown : ownerColour(P.owners, c.ownerIdx), r),
  empty:   (ctx, P, c, r) => square(ctx, P.empty, r),
  market:  (ctx, P, c, r) => square(ctx, P.market, r), // Market T3
  fog:     (ctx, P, c, r) => outline(ctx, P.fog, r),
};
function square(ctx, colour, r){ ctx.fillStyle = colour; ctx.fillRect(r.x, r.y, r.s, r.s); }
function outline(ctx, colour, r){ ctx.strokeStyle = colour; ctx.lineWidth = 1; ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.s - 1, r.s - 1); }
// owner 2026-12-09 ("I can't tell the white dot well"): a big dot with a
// dark rim, and a ring that spreads from it and fades, once per pingMs
function dot(ctx, P, r){
  ctx.fillStyle = P.here; ctx.strokeStyle = P.hereRim; ctx.lineWidth = HERE_RIM;
  ctx.beginPath();
  ctx.arc(r.x + r.s / 2, r.y + r.s / 2, r.s * HERE_R, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
}
function ping(ctx, P, r, phase){
  ctx.globalAlpha = 1 - phase; ctx.strokeStyle = P.here; ctx.lineWidth = PING_W;
  ctx.beginPath();
  ctx.arc(r.x + r.s / 2, r.y + r.s / 2, r.s * (HERE_R + (PING_R - HERE_R) * phase), 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
}
const PING = { true: ping, false: () => undefined };
// the square my carried package goes to: a five-point star (owner 2026-12-06)
const STAR_R = 0.46, STAR_IN = 0.45, POINTS = 5;
function star(ctx, colour, r){
  const cx = r.x + r.s / 2, cy = r.y + r.s / 2, R = r.s * STAR_R;
  ctx.fillStyle = colour;
  ctx.beginPath();
  for (let i = 0; i < POINTS * 2; i++){
    const a = -Math.PI / 2 + i * Math.PI / POINTS, k = i % 2 ? R * STAR_IN : R;
    ctx.lineTo(cx + Math.cos(a) * k, cy + Math.sin(a) * k);
  }
  ctx.closePath(); ctx.fill();
}
const GOAL = { true: star, false: () => undefined };
// maze tempo Task 9: a square off the normal speed carries its percent,
// small, in its top-left corner (the here mark's colour)
function badge(ctx, P, c, r, text){
  ctx.fillStyle = P.here;
  ctx.font = Math.max(1, Math.round(r.s * BADGE_FONT)) + "px " + BADGE_FAMILY;
  ctx.textAlign = "left"; ctx.textBaseline = "top";
  ctx.fillText(text(c.tempo), r.x + r.s * BADGE_PAD, r.y + r.s * BADGE_PAD);
}
const BADGE = { true: badge, false: () => undefined };
// owner 2026-12-09: the market square carries a market stall sign (market-sign.js)
const SIGN = { true: (ctx, P, r) => drawMarketSign(ctx, P.marketSign, r), false: () => undefined };
// owner 2026-12-08: a known square shows its maze number (worldmap/number.js)
// small in its top-right corner, a light figure with a dark rim
function rimmed(ctx, P, r, text, part, y, baseline){
  const x = r.x + r.s * (1 - BADGE_PAD);
  ctx.font = Math.max(1, Math.round(r.s * part)) + "px " + BADGE_FAMILY;
  ctx.textAlign = "right"; ctx.textBaseline = baseline;
  ctx.strokeStyle = P.numberRim; ctx.lineWidth = 2; ctx.strokeText(text, x, y);
  ctx.fillStyle = P.number; ctx.fillText(text, x, y);
}
const number = (ctx, P, c, r) => rimmed(ctx, P, r, String(c.no), NUMBER_FONT, r.y + r.s * BADGE_PAD, "top");
const NUMBER = { true: number, false: () => undefined };
// owner 2027-01-01: an owned square names its owner by three characters of
// its ID in the bottom-right corner (2027-01-02: bigger, to be read); mine is
// written over the here dot
const tag = (ctx, P, c, r) => rimmed(ctx, P, r, c.tag, TAG_FONT, r.y + r.s * (1 - BADGE_PAD), "bottom");
const TAG = { true: tag, false: () => undefined };
// owner 2026-12-08: my own squares carry a frame on the square's edge, a
// light line (palette.own, f px) with a dark 1 px line inside it
// (palette.ownRim), so it reads on any owner's colour
function ring(ctx, colour, r, w, o){
  ctx.strokeStyle = colour; ctx.lineWidth = w;
  ctx.strokeRect(r.x + o, r.y + o, r.s - 2 * o, r.s - 2 * o);
}
const OWN = { true: (ctx, P, r, f) => { ring(ctx, P.own, r, f, f / 2); ring(ctx, P.ownRim, r, 1, f + 0.5); },
              false: () => undefined };

// remote command Task 3: the frames, on the cell's whole box. Under attack:
// a red frame pulsing in alpha; watched: palette.viewing, one frame inside it.
function frame(ctx, colour, alpha, cell, f, inward){
  const o = inward * f + f / 2, s = cell.s - 2 * o;
  ctx.globalAlpha = alpha; ctx.strokeStyle = colour; ctx.lineWidth = f;
  ctx.strokeRect(cell.x + o, cell.y + o, s, s);
  ctx.globalAlpha = 1;
}
// clans part 2 (owner 2026-12-09): a clan member's square is framed in the
// clan's colour, in the gap around the square (its own colour never changes)
const CLAN = { true: (ctx, c, box, w) => frame(ctx, c.clan, 1, box, w, 0), false: () => undefined };
const ATTACK = { true: (ctx, P, c, box, o) => frame(ctx, P.attack, o.alpha, box, o.f, 0), false: () => undefined };
const VIEWING = { true: (ctx, P, c, box, o) => frame(ctx, P.viewing, 1, box, o.f, o.c.attacked ? 1 : 0), false: () => undefined };

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {{cells:Array, bounds:{x0:number,y0:number,x1:number,y1:number}}} model  mapModel's
 * @param {{cellPx:number, palette:Object, tempoText?:function(number):string}} o  tempoText: the badge's words for a percent (the caller's text port)
 */
function paintWorldMap(ctx, model, o){
  const P = o.palette, px = o.cellPx, b = model.bounds;
  const inset = Math.round(px * GAP), text = o.tempoText || String;
  // the pulse: 0.5 + 0.5 sin(2 pi t / pulseMs); no clock, full strength
  const alpha = o.pulseMs > 0 && Number.isFinite(o.t) ? 0.5 + 0.5 * Math.sin(2 * Math.PI * o.t / o.pulseMs) : 1;
  const f = o.framePx > 0 ? o.framePx : 2;
  ctx.clearRect(0, 0, (b.x1 - b.x0 + 1) * px, (b.y1 - b.y0 + 1) * px);
  for (const c of model.cells){
    const r = { x: (c.x - b.x0) * px + inset, y: (c.y - b.y0) * px + inset, s: px - 2 * inset };
    (Object.hasOwn(PAINT, c.fill) ? PAINT[c.fill] : PAINT.empty)(ctx, P, c, r);
    OWN[c.fill === "mine"](ctx, P, r, f);
    GOAL[c.goal === true](ctx, P.goal, r);
    BADGE[Number.isInteger(c.tempo)](ctx, P, c, r, text);
    SIGN[c.fill === "market"](ctx, P, r);
    TAG[typeof c.tag === "string" && c.here !== true](ctx, P, c, r);
    NUMBER[Number.isInteger(c.no)](ctx, P, c, r);
    const box = { x: (c.x - b.x0) * px, y: (c.y - b.y0) * px, s: px }, fo = { alpha, f, c };
    CLAN[typeof c.clan === "string" && inset > 0](ctx, c, box, inset);
    ATTACK[c.attacked === true](ctx, P, c, box, fo);
    VIEWING[c.viewing === true](ctx, P, c, box, fo);
  }
  // the destination's pulse over every square (owner 2026-12-14)
  const goal = model.cells.find((c) => c.goal === true), goalClock = o.goalMs > 0 && Number.isFinite(o.t);
  if (goal && goalClock) goalPulse(ctx, P, { x: (goal.x - b.x0) * px + inset, y: (goal.y - b.y0) * px + inset, s: px - 2 * inset },
                                   (o.t % o.goalMs) / o.goalMs);
  // my square's mark last, over every square (the ping reaches past its edge)
  const me = model.cells.find((c) => c.here === true);
  if (!me) return;
  const r = { x: (me.x - b.x0) * px + inset, y: (me.y - b.y0) * px + inset, s: px - 2 * inset };
  dot(ctx, P, r);
  const clock = o.pingMs > 0 && Number.isFinite(o.t);
  PING[clock](ctx, P, r, clock ? (o.t % o.pingMs) / o.pingMs : 0);
  TAG[typeof me.tag === "string"](ctx, P, me, r);
}

export { paintWorldMap, ownerColour };
