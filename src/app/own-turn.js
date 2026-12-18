// src/app/own-turn.js — my hero's turn, drawn from the press (owner 2026-12-18: "at a turn it
// puts the hero back and turns along the diagonal"). A turn code carries the junction the
// player saw (seen-cell.js) and the world turns there when the code lands, D + 1 ticks later
// (core/controllers/seen-turn.js): the hero, by then up to a few cells past the junction, is
// put back on it and the same distance into the side passage. Drawn as the world has it, the
// hero ran on for those ticks and then jumped back and sideways in one frame, the camera with it.
// Here the drawing takes the turn at the press: until the code lands, a place of my hero past
// that junction is drawn the same distance into the side passage instead (never past its first
// wall) — exactly where the world puts the hero when the code lands, so nothing jumps then.
// Drawing only: it reads places and answers places; the world, the wire and the other seats
// never see it. A code that never turned the hero (lost, the hero died) is forgotten slackTicks
// after it was due: the hero is drawn where the world has it again.
//   o.cfg: OWN_TURN (src/config/own-turn.js)
import { SCALE, DIRS } from "../core/units.js";
import { OWN_TURN } from "../config/own-turn.js";

const across = (h, to) => h >= 0 && h < DIRS.length && (to - h + DIRS.length) % 2 === 1;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

// mc the place is past the centre (ex, ey) along heading h on that centre's line; else 0
function pastOf(m, ex, ey){
  const [dx, dy] = DIRS[m.h];
  if (Math.abs(dx === 0 ? m.x - ex : m.y - ey) > 1e-6) return 0;
  return dx === 0 ? (m.y - ey) * dy : (m.x - ex) * dx;
}

// open cells in a row from (cx, cy) toward `to`, at most `most`
function runOf(cx, cy, to, open, most){
  const [dx, dy] = DIRS[to];
  let n = 0;
  while (n < most && open(cx + dx * (n + 1), cy + dy * (n + 1))) n++;
  return n;
}

export function createOwnTurn({ cfg = OWN_TURN } = {}){
  let turns = [];                     // [{ex, ey, to, run, until, at}] in mc, oldest first
  /** a turn code went out. cell: [cx, cy] the player saw; to: the pressed compass direction;
      tick: the world's tick now; at: the drawing's clock now; open(cx, cy): my hero's cells;
      most: cells the world may put the hero back (hero.seenTurn, rounded up) */
  function expect({ cell, to, tick, at, open, most }){
    if (!cell || !(to >= 0 && to < DIRS.length)) return;
    const [cx, cy] = cell;
    turns = turns.filter((u) => !(u.ex === cx * SCALE && u.ey === cy * SCALE && u.to === to));
    turns.push({ ex: cx * SCALE, ey: cy * SCALE, to, run: runOf(cx, cy, to, open, most) * SCALE,
                 until: tick + cfg.landTicks + cfg.slackTicks, at: Number.isFinite(at) ? at : tick });
    if (turns.length > cfg.keep) turns.shift();
  }
  // one pressed turn on a place in mc -> the place drawn
  function fold(m, u, clock){
    if (!across(m.h, u.to)) return m;
    const past = pastOf(m, u.ex, u.ey);
    if (!(past > 0)) return m;
    const s = Math.min(past, u.run), [dx, dy] = DIRS[u.to];
    const k = cfg.easeTicks > 0 ? clamp01((clock - u.at) / cfg.easeTicks) : 1;
    return Object.assign({}, m, { x: m.x + (u.ex + dx * s - m.x) * k, y: m.y + (u.ey + dy * s - m.y) * k, h: u.to });
  }
  // the pressed turns laid one after another on a place in mc at tick t; took(u): a turn that bent it
  function walk(m, t, clock, took){
    let out = m;
    for (const u of turns){
      if (t > u.until) continue;
      const f = fold(out, u, clock);
      if (f !== out) took(u);
      out = f;
    }
    return out;
  }
  /** m: my hero's place {x, y, h} at tick t, in `unit` mc (1: mc, SCALE: cells); clock: the
      drawing's clock -> the place to draw (m itself when no turn waits for it) */
  function bend(m, t, clock, unit = 1){
    if (!m || !turns.length) return m;
    let bent = false;
    const out = walk(unit === 1 ? m : Object.assign({}, m, { x: m.x * unit, y: m.y * unit }), t, clock, () => { bent = true; });
    if (!bent) return m;
    return unit === 1 ? out : Object.assign(out, { x: out.x / unit, y: out.y / unit });
  }
  /** the headings my hero at place m (mc) of tick t is drawn through before the world turns it:
      the pressed turns that bend it, in their order ([] when none) — for what turns with the
      hero (the camera: own-cam.js) */
  function heads(m, t){
    const hs = [];
    if (m && turns.length) walk(m, t, Infinity, (u) => hs.push(u.to));
    return hs;
  }
  const reset = () => { turns = []; };
  return { expect, bend, heads, reset };
}
