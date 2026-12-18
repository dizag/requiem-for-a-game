// src/app/track/feed.js — the world's side of the Track port (src/ports/track.js): after every
// tick it writes down where each hero and ghost stands (plain numbers, copied), for the drawing
// to take at its next frame. It only READS the world it is handed: it changes nothing there, draws
// no random number and is called after the tick is done — the world, the wire and the rules hash
// are as they were without it (test-b0/track-feed.test.mjs). It knows no drawing either.
// The open cells go the same way: copied once per world (cells.js: the terrain of a world never
// changes), so the drawing's every question is answered from the copy — nothing asks the world.
//   o.now(): ms (the page's clock); o.cfg: DRAW (jumpMc, feedKeep); o.turnMc(): how far the
//   world's rule puts a hero back to a junction it saw (the caller's number: SEEN_TURN_MC)
import { DRAW } from "../../config/draw.js";
import { cellsOf } from "./cells.js";

const far = (a, b, mc) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > mc;
const quarter = (a, b) => ((a.h - b.h) % 2 + 2) % 2 === 1;

/** one actor now against itself a tick ago -> its control point (null: none there). turnMc: a
    hero put back to a junction and as far into the side passage walked, it did not jump */
function pointOf(m, was, fresh, cfg, turnMc){
  if (!m) return null;
  const alive = m.alive !== false;
  const walked = !!was && (!far(m, was, cfg.jumpMc) || (quarter(m, was) && !far(m, was, cfg.jumpMc + 2 * turnMc)));
  const jump = fresh || !was || was.alive !== alive || !walked;
  return { x: m.x, y: m.y, h: m.h, alive, jump };
}

export function createTrackFeed({ now, cfg = DRAW, turnMc = () => 0 }){
  let out = [], last = null, world = null, cells = null, running = true;
  /** the world after a tick (or as it was opened); ago: ms since that tick was due. A world that
      did not step (the same tick again: ready, the round's end) is not published again */
  function publish(w, ago = 0){
    const other = w !== world;
    if (!other && last && w.tick === last.tick) return;
    const fresh = other || !last || w.tick !== last.tick + 1;       // another world, back in time, or ticks skipped
    const mc = turnMc() || 0;
    const of = (list, was) => list.map((m, i) => pointOf(m, was && was[i], fresh, cfg, mc));
    if (other){ world = w; cells = cellsOf(w); }
    last = { tick: w.tick, at: now() - ago, fresh, heroes: of(w.heroes, last && last.heroes), ghosts: of(w.ghosts, last && last.ghosts) };
    out.push(last);
    // more than the drawing takes at once (a hidden tab, a catch-up): the oldest go, but a world
    // that began among them is still another world to the drawing — the mark stays on what is left
    while (out.length > cfg.feedKeep){
      const gone = out.shift();
      if (gone.fresh) out[0] = Object.assign({}, out[0], { fresh: true });
    }
  }
  /** the frame's check: a world stepped or swapped some other way (a replay, a resume) is published too */
  function sync(w, live = true){ running = !!live; publish(w); }
  /** @returns {import("../../ports/track.js").TrackTick[]} */
  function take(){ const ticks = out; out = []; return ticks; }
  const open = (kind, cx, cy) => !!cells && cells.open(kind, cx, cy);
  /** false: the world stands (a pause, the round's end): no tick is late, nothing to run on for */
  const live = () => running;
  return { publish, sync, take, open, live };
}
