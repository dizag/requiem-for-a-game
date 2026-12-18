// src/app/draw/drawing.js — the drawing's side of the Track port (src/ports/track.js): where every
// actor is DRAWN this frame. It takes the control points the world's side published since the last
// frame, gives each to its actor's follower (follower.js), runs the drawing's clock (clock.js) and
// answers the drawn places. The world's View is only dressed with them (draw): the heroes and the
// ghosts get their drawn place and heading, everything else is the View's own.
// The ONE place the drawing meets the world is the port: it never reads a world, and nothing of
// it goes back (the HUD, the wire and the rules never see a drawn place).
//   o.track: a Track (take, open, live); o.tickMs; o.cfg: DRAW (src/config/draw.js)
// What it gives out: hero(i), the drawn hero (ports/steer.js DrawnHero), and draw(view).
import { DRAW } from "../../config/draw.js";
import { SCALE } from "../../core/units.js";
import { createDrawClock } from "./clock.js";
import { createFollower } from "./follower.js";
import { makeFold } from "./fold.js";

const KINDS = Object.freeze({ heroes: "hero", ghosts: "ghost" });

export function createDrawing({ track, tickMs, cfg = DRAW }){
  let clock = createDrawClock({ tickMs, cfg });
  let followers = { heroes: [], ghosts: [] }, places = { heroes: [], ghosts: [] }, at = null;
  const followerOf = (list, i) => {
    const kind = KINDS[list];
    return followers[list][i] || (followers[list][i] = createFollower({ open: (cx, cy) => track.open(kind, cx, cy), cfg }));
  };
  function feed(tk){
    if (tk.fresh || clock.seen(tk.tick, tk.at)){
      if (tk.fresh){ clock = createDrawClock({ tickMs, cfg }); clock.seen(tk.tick, tk.at); }
      followers = { heroes: [], ghosts: [] };                                  // another world, or far off: afresh
    }
    for (const list of Object.keys(KINDS))
      tk[list].forEach((p, i) => { if (p) followerOf(list, i).push(tk.tick, p); });
  }
  /** the frame at ms: the new control points are taken and every actor moved -> the drawn tick (fractional; null: none yet) */
  function advance(ms){
    for (const tk of track.take()) feed(tk);
    at = clock.advance(ms, track.live());
    for (const list of Object.keys(KINDS))
      places[list] = followers[list].map((f) => (f && at !== null ? f.frame(at) : null));
    return at;
  }
  /** hero i as drawn: {x, y, h, snapped} in mc, or null */
  const hero = (i) => places.heroes[i] || null;
  /** hero i's own turn code went out (ports/steer.js SentTurn, in the world's ticks): the turn to
      `to` at the junction `cell`, run by the world after tick `lands`. Until the tick after it
      answers, the hero's places past that junction are drawn in the side passage — where the
      world's rule turns them (fold.js); window: mc past the junction that rule still turns from */
  function hint(i, { cell, to, window, lands }){
    const f = followers.heroes[i];
    if (!f || !cell || !Number.isFinite(lands)) return;
    f.hint(makeFold({ cell, to, window, lands, open: (cx, cy) => track.open(KINDS.heroes, cx, cy) }));
  }
  const dress = (list, drawn) => list.map((m, i) => (drawn[i] ? Object.assign({}, m, { x: drawn[i].x / SCALE, y: drawn[i].y / SCALE, h: drawn[i].h }) : m));
  /** view: the world's View; o.angle: the camera's angle (camera.js) -> the View to render */
  function draw(view, { angle } = {}){
    return Object.assign({}, view, { heroes: dress(view.heroes, places.heroes), ghosts: dress(view.ghosts, places.ghosts),
                                     ...(angle === undefined ? {} : { camera: Object.assign({}, view.camera, { angle }) }) });
  }
  return { advance, hero, hint, draw, at: () => at };
}
