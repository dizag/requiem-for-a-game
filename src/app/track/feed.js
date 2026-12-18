// src/app/track/feed.js — the world's side of the Track port (src/ports/track.js): after every
// tick it writes down where each hero and ghost stands (plain numbers, copied), for the drawing
// to take at its next frame. It only READS the world it is handed: it changes nothing there, draws
// no random number and is called after the tick is done — the world, the wire and the rules hash
// are as they were without it (test-b0/track-feed.test.mjs). It knows no drawing either.
//   o.now(): ms (the page's clock); o.cfg: DRAW (jumpMc, feedKeep)
import { DRAW } from "../../config/draw.js";

const far = (a, b, mc) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > mc;
const quarter = (a, b) => ((a.h - b.h) % 2 + 2) % 2 === 1;

/** one actor now against itself a tick ago -> its control point (null: none there). turnMc: how
    far the world's own rule puts a hero back to a junction it saw (core seen-turn: back to the
    centre and as far into the side passage) — a walk, not a jump */
function pointOf(m, was, fresh, cfg, turnMc){
  if (!m) return null;
  const alive = m.alive !== false;
  const walked = !!was && (!far(m, was, cfg.jumpMc) || (quarter(m, was) && !far(m, was, cfg.jumpMc + 2 * turnMc)));
  const jump = fresh || !was || was.alive !== alive || !walked;
  return { x: m.x, y: m.y, h: m.h, alive, jump };
}

export function createTrackFeed({ now, cfg = DRAW }){
  let out = [], last = null, world = null, running = true;
  /** the world after a tick (or as it was opened); ago: ms since that tick was due */
  function publish(w, ago = 0){
    const fresh = w !== world || !last || w.tick !== last.tick + 1;
    const turnMc = (w.numbers && w.numbers.SEEN_TURN_MC) || 0;
    const of = (list, was) => list.map((m, i) => pointOf(m, was && was[i], fresh, cfg, turnMc));
    world = w;
    last = { tick: w.tick, at: now() - ago, fresh, heroes: of(w.heroes, last && last.heroes), ghosts: of(w.ghosts, last && last.ghosts) };
    out.push(last);
    if (out.length > cfg.feedKeep) out.shift();
  }
  /** the frame's check: a world stepped or swapped some other way (a replay, a resume) is published too */
  function sync(w, live = true){ running = !!live; if (w !== world || !last || w.tick !== last.tick) publish(w); }
  /** @returns {import("../../ports/track.js").TrackTick[]} */
  function take(){ const ticks = out; out = []; return ticks; }
  const open = (kind, cx, cy) => !!world && world.canEnter(kind, cx, cy);
  /** false: the world stands (a pause, the round's end): no tick is late, nothing to run on for */
  const live = () => running;
  return { publish, sync, take, open, live };
}
