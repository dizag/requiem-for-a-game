// src/app/draw/follower.js — ONE drawn actor, led along the corridors towards its control points
// (ports/track.js; owner 2026-12-18: "the graphics are simply given control points where the
// animation should go"). It keeps the actor's last control points and answers, for the drawing's
// clock, where the actor is drawn:
//  * its PLACE at the clock: on the way between the two points round it — along the corridor and
//    round the corner (corridor.js), never across a wall; a stand ends as soon as the world is
//    seen to walk again (lead); a turn the world took at a junction
//    already passed is read as taken there (fold.js), and so is my own pressed turn (hint);
//  * when the clock is past the newest point (ticks are late) the place runs ON along the
//    corridor at the pace of the last tick, as far as the corridor goes: the actor does not stop;
//  * the DRAWN actor sits on that place. When the place moved away under it (points that came
//    after a stall and tell another story, a turn sent and not taken by the world) it does not
//    jump and it does not stand: it WALKS to the place along the corridor, a little faster
//    (catchUp), never more than dash times its pace in a frame — whatever the place did; a place
//    coming up behind it on its own line is met at a slower walk (meet), not waited for. Only a
//    jump of the world (respawn, portal), no way to the place or one longer than snapMc is drawn
//    at once, and says so (snapped).
// Pure: no world, no clock of its own, no DOM. One actor per follower.
//   o.open(cx, cy): the actor's open cells; o.cfg: DRAW (src/config/draw.js)
import { DRAW } from "../../config/draw.js";
import { DIRS } from "../../core/units.js";
import { route, lengthOf, pointAt, runAhead } from "./corridor.js";
import { folded, foldPast, seenFold } from "./fold.js";

const EPS = 1e-3;
const l1 = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export function createFollower({ open, cfg = DRAW }){
  let knots = [];                     // control points [{t, x, y, h, jump, gen}] oldest first
  let folds = [];                     // turns taken at a junction already passed (fold.js)
  let drawn = null, prev = null;      // the drawn actor {x, y, h}; the clock of the last frame
  let gen = 0, shown = -1, pace = 0;  // jumps so far / drawn; mc per tick it walks at

  const bent = (k) => folded(k, k.t, folds, open);
  const keepFold = (f) => { if (f){ folds = folds.filter((u) => !(u.ex === f.ex && u.ey === f.ey && u.to === f.to)); folds.push(f); if (folds.length > cfg.foldKeep) folds.shift(); } };

  /** a control point of tick t: {x, y, h, jump} */
  function push(t, p){
    const last = knots[knots.length - 1];
    if (last && t <= last.t){ knots = []; folds = []; drawn = null; }       // back in time: afresh
    // the world's own two points (a hint never reads as a put-back): a turn it put back, a walk, or
    // a step no actor walks (a jump the world did not name)
    const back = last && !p.jump ? seenFold(last, p, open) : null;
    const step = last ? l1(last, p) / (t - last.t) : 0;
    const jump = !!p.jump || !knots.length || (!back && step > cfg.jumpMc);
    if (jump) gen++;
    const k = { t, x: p.x, y: p.y, h: p.h, jump, gen };
    if (!jump){
      keepFold(back);
      // its pace: a plain walk's step — and a step far over the pace so far is a leap, not a new pace
      if (!back && step > 0 && p.h === last.h && (p.x === last.x || p.y === last.y)) pace = pace > 0 ? Math.min(step, cfg.paceUp * pace) : Math.min(step, cfg.jumpMc);
    }
    knots.push(k);
    if (knots.length > cfg.keep) knots.shift();
    // my sent turn the world has answered by now (its fold came above, or it never turned) is over
    folds = folds.filter((f) => f.until >= knots[0].t && (f.lands === null || f.lands >= t));
  }
  /** my own sent turn (fold.js makeFold, with lands): the places past its junction are drawn in
      its side passage until the world answers. Not taken when the world will not turn there:
      where the actor stands when the code lands is further past the junction than the window */
  function hint(f){
    if (!f || !knots.length) return;
    const last = knots[knots.length - 1];
    if (f.lands !== null && f.lands >= last.t){
      const then = bent(coast(f.lands - last.t)), [dx, dy] = DIRS[then.h] || [0, 0];
      const past = dx === 0 ? (then.y - f.ey) * dy : (then.x - f.ex) * dx;
      if (past > 0 && !(foldPast(then, f, open) > 0)) return;
    }
    keepFold(f);
  }

  // the newest point, run on c ticks along its heading (the corridor's end holds it)
  function coast(c){
    const n = knots.length, last = knots[n - 1], before = knots[n - 2];
    const walks = !!before && !last.jump && l1(before, last) > 0;       // it moved in its last tick
    const d = walks ? Math.min(pace * c, runAhead(last, last.h, open)) : 0;
    const [dx, dy] = DIRS[last.h] || [0, 0];
    return { t: last.t + c, x: last.x + dx * d, y: last.y + dy * d, h: last.h, gen: last.gen };
  }
  // ticks of the stand before point j+1 that its first step out is drawn over as well (0: the
  // step from j to j+1 is not a first step out of a stand). An actor that stood (a wall, a dead
  // end) and walks again is seen to walk only when that tick comes — a whole lag after the world
  // moved; its stand is over, so the step out starts in the stand's last ticks (cfg.leadTicks at
  // most, never more than it really stood) and still ends on its tick: it leaves at once, slower
  function lead(j){
    const a = knots[j], b = knots[j + 1];
    if (j < 1 || b.jump || l1(a, b) === 0) return 0;
    let k = j;
    while (k > 0 && !knots[k].jump && l1(knots[k - 1], a) === 0) k--;
    return Math.min(cfg.leadTicks, a.t - knots[k].t);
  }
  // the place at the clock: {x, y, h, gen}
  function placeAt(clock){
    const first = knots[0], last = knots[knots.length - 1];
    if (clock <= first.t) return bent(first);
    if (clock >= last.t) return bent(coast(clock - last.t));
    let i = knots.length - 2;
    while (i > 0 && knots[i].t > clock) i--;
    let from = knots[i].t;
    for (let j = knots.length - 2; j >= i; j--){            // a step out of a stand that has begun by this clock
      const l = lead(j);
      if (l > 0 && clock >= knots[j].t - l){ i = j; from = knots[j].t - l; break; }
    }
    const a = bent(knots[i]), b = bent(knots[i + 1]);
    const way = knots[i + 1].jump ? null : route(a, b, open, { h: a.h });
    if (!way) return Object.assign({}, a, { gen: knots[i].gen });           // a jump: there when its tick comes
    const p = pointAt(way, lengthOf(way) * (clock - from) / (b.t - from));
    return { x: p.x, y: p.y, h: way.length > 2 && p.leg === 0 ? a.h : b.h, gen: b.gen };
  }
  // mc the drawn actor is ahead of a place that comes up behind it on the place's own line (0: it is not)
  function aheadOf(place, moved){
    if (!(moved > EPS)) return 0;
    const [dx, dy] = DIRS[place.h] || [0, 0];
    const ahead = (drawn.x - place.x) * dx + (drawn.y - place.y) * dy, off = Math.abs((drawn.x - place.x) * dy) + Math.abs((drawn.y - place.y) * dx);
    return off < EPS && ahead > 0 && ahead <= cfg.holdMc ? ahead : 0;
  }

  /** the frame at the drawing's clock -> {x, y, h, snapped} in mc, or null (no point yet) */
  function frame(clock){
    if (!knots.length || !Number.isFinite(clock)) return null;
    const place = placeAt(clock);
    const snap = () => { drawn = { x: place.x, y: place.y, h: place.h }; shown = place.gen; prev = clock; return Object.assign({ snapped: true }, drawn); };
    if (!drawn || prev === null || place.gen !== shown) return snap();
    if (clock < prev) prev = clock;                       // the clock was put back (the world stood still): the place went back
    const was = placeAt(prev), moved = was.gen === place.gen ? l1(was, place) : 0, ticks = clock - prev;
    const way = route(drawn, place, open, { h: drawn.h, chord: cfg.bodyMc, to: place.h });
    const len = way ? lengthOf(way) : Infinity;
    if (len > cfg.snapMc) return snap();
    prev = clock;
    const walk = (pace || cfg.paceMc) * ticks;            // a frame's walk at its own pace
    const ahead = aheadOf(place, moved);
    if (ahead > 0){
      // the place comes up behind: go on, slower, so it meets the actor (never a stand, never a step back)
      const go = Math.min(cfg.meet * Math.min(moved, walk), runAhead(drawn, place.h, open));
      const [dx, dy] = DIRS[place.h];
      drawn = { x: drawn.x + dx * go, y: drawn.y + dy * go, h: place.h };
    } else {
      // on its place when the place only walked; else towards it, faster the further off; never
      // more than a dash in one frame — a place that leapt is walked to, not leapt to
      const want = len <= moved + EPS ? len : Math.max(moved + cfg.catchUp * Math.max(1, len / cfg.farMc) * walk, Math.min(len, walk));
      const p = pointAt(way, Math.min(len, want, cfg.dash * walk));
      drawn = { x: p.x, y: p.y, h: place.h };
    }
    return Object.assign({ snapped: false }, drawn);
  }
  return { push, hint, frame };
}
