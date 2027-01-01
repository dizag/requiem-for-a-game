// render-three-city/hud-layer.js — the screen-space interface of the 3D city, drawn on the
// see-through top layer the app mounts over the surface (#miniCv): the same drawings as the 2D
// canvas (render-canvas2d: overlays.js, emblems.js, guide.js, banner-text.js — shared skin, not
// copied), placed by the 3D camera.
//   waiting screen · emblem and P label over every hero · north marker (follow-rotate) ·
//   arrow to the way out (delivery guide) · queued turn, wall hint, near-ghost frame · banner ·
//   minimap (last: no text covers it; not while the whole maze shows)
// project(wx, wy, upM) -> surface pixels of a point in cells, upM metres above the ground;
// overBoat(i, upM) -> the same over seat i's boat as drawn (the emblems and the arrow hang on the boat).
import { drawBanner, drawMinimap, drawHints } from "../render-canvas2d/overlays.js";
import { drawWaiting } from "../render-canvas2d/waiting.js";
import { heroEmblem } from "../render-canvas2d/emblems.js";
import { guideCell } from "../render-canvas2d/guide.js";
import { cellSpan, ringRadius, drawRing } from "../render-canvas2d/guide-ring.js";
import { sightOf } from "./guide-sight.js";
import { inUi, atUi } from "../render-canvas2d/ui-scale.js";
import { themeOf, heroCol as colOf, font } from "../render-canvas2d/draw.js";
import { heroDown } from "../render-canvas2d/down.js";
import { shipInGate } from "../render-canvas2d/in-gate.js";
import { bannerOf, waitingOf } from "../render-canvas2d/banner-text.js";
import { MODES, HINTS } from "../render-canvas2d/camera-modes.js";

export class HudLayer {
  /** @param {Object} opts  the renderer's options (assets, t, desktop, seatTint, seatEmblem, goal, portal) @param {Object} cfg CITY_3D.hud */
  constructor(opts, cfg) {
    this.o = opts; this.cfg = cfg; this.T = themeOf(opts.assets); this.t = opts.t || ((k) => k);
    this.G = opts.goal ? opts.assets.get("guide") : null;
    this.top = null; this.ctx = null;
  }

  mount(layer) { this.top = layer || null; this.ctx = layer && layer.getContext ? layer.getContext("2d") : null; }

  /** Starts empty at the surface's size; false: no layer to draw on. */
  #clear(W, H) {
    if (!this.ctx) return false;
    if (this.top.width !== W) this.top.width = W;
    if (this.top.height !== H) this.top.height = H;
    this.ctx.clearRect(0, 0, W, H);
    return true;
  }

  /**
   * @param {Object} v the View  @param {Object} [ex] the frame's extras {away, calm}
   * @param {{surface:HTMLCanvasElement, mode:string, whole:boolean, project:Function, overBoat?:Function}} s
   * @returns {boolean} true: the waiting screen covers the maze
   */
  // the phone view's interface was laid out for a 460 px wide canvas (index.html); the city's canvas
  // fills its box at the screen's pixels, so the interface grows with it (hud.uiBaseWidthPx)
  #fill(s) { return s.mode === "follow-rotate" ? s.surface.width / this.cfg.uiBaseWidthPx : 1; }

  draw(v, ex, s) {
    const W = s.surface.width, H = s.surface.height;
    if (!this.#clear(W, H)) return false;
    const ctx = this.ctx, T = this.T, u = MODES[s.mode].ui(this.o.desktop) * this.#fill(s);
    if (waitingOf(v)) {
      inUi(ctx, u, () => drawWaiting(ctx, T, this.t, W / u, H / u, this.o.poster));
      return true;
    }
    const hero = v.heroes[v.me];
    if (!hero) return false;
    const down = heroDown(hero, ex);
    const over = (i, h, upM) => (s.overBoat && s.overBoat(i, upM)) || s.project(h.x, h.y, upM);
    this.#labels(v, u, over, down);
    if (s.mode === "follow-rotate") this.#marker(W);
    this.project = s.project; this.#guide(v, over(v.me, hero, 0), over(v.me, hero, this.cfg.guideUpM));
    inUi(ctx, u, () => drawHints(ctx, T, v, hero, HINTS[s.mode], this.t, W / u, H / u, !!(ex && ex.calm), (ex && ex.lift) || 0));
    const { txt, sub, tone } = bannerOf(v, down, this.t);
    if (s.surface.dataset) s.surface.dataset.msg = txt || "";        // what the banner shows (gates)
    if (txt) inUi(ctx, u, () => drawBanner(ctx, T, W / u, H / u, txt, sub, T.hud[tone]));
    if (s.mode === "follow-rotate" || !s.whole)
      inUi(ctx, u, () => {                                           // the 2D minimap, grown from its corner
        const k = this.cfg.minimapScale; ctx.save(); ctx.scale(k, k); ctx.globalAlpha = this.cfg.minimapAlpha;
        drawMinimap(ctx, T, v, hero.x, hero.y, (vv, i) => colOf(T, vv, i, this.o.seatTint));
        ctx.restore();
      });
    return false;
  }

  // every hero on the board: its emblem over the boat, and (others) its P label in its colour
  #labels(v, u, over, down) {
    const ctx = this.ctx, F = this.T.hud.font, up = this.cfg.labelUpM;
    v.heroes.forEach((h, i) => {
      const mine = i === v.me;
      if (!h.alive || (mine && down) || (!mine && h.done) || shipInGate(v, h.id)) return;
      const p = over(i, h, up);
      if (!p) return;
      inUi(ctx, u, () => heroEmblem(ctx, this.T.emblem, this.o.seatEmblem, i, atUi(p, u)));
      if (mine || v.nHeroes < 2) return;
      const q = atUi(p, u);
      inUi(ctx, u, () => {
        ctx.fillStyle = colOf(this.T, v, i, this.o.seatTint);
        ctx.font = font(11, true, F);
        ctx.fillText("P" + (i + 1), q[0] + 13, q[1] - 9);
      });
    });
  }

  // the north marker: a small triangle at the top centre (as the 2D canvas)
  #marker(W) {
    const ctx = this.ctx;
    ctx.fillStyle = this.T.hero.marker;
    ctx.beginPath(); ctx.moveTo(W / 2, 16); ctx.lineTo(W / 2 - 8, 32); ctx.lineTo(W / 2 + 8, 32); ctx.closePath(); ctx.fill();
  }

  // the delivery guide: the big thin ring on my boat (hud.guideUpM up), its arrow toward the door
  // (guide-ring.js; the direction from the ground point, guide-sight.js)
  #guide(v, me, up) {
    if (!this.G || !me || shipInGate(v, v.me)) return;
    const dc = guideCell(v, this.o.goal(), this.o.portal);
    const flat = (x, y) => this.project(x, y, 0);
    const ring = dc && sightOf(me, up, flat(dc.x, dc.y), ringRadius(this.G.ring, cellSpan(flat, dc)));
    if (ring) drawRing(this.ctx, this.G, ring, v.simMs);
  }
}
