// src/app/smooth-late.js — where the drawing's clock (smooth.js) should stand, in ticks. Each tick
// is seen at some wall time; ms - t * tickMs is the same for every tick when they come evenly, and
// larger for a tick that came late. The earliest of the last windowTicks is "on time"; the latest
// says how late a tick may come. The clock stands minLag ticks behind the on-time line, plus that
// lateness (and marginTicks) when there is any, never more than maxLag: so the tick it draws
// towards has nearly always come already.
//   cfg: SMOOTH (src/config/smooth.js)
export function createLateness(tickMs, cfg){
  let offs = [];
  const base = () => Math.min(...offs);
  function lag(){
    const worst = (Math.max(...offs) - base()) / tickMs;
    return worst > 0 ? Math.min(cfg.maxLag, cfg.minLag + worst + cfg.marginTicks) : cfg.minLag;
  }
  /** where the clock should stand at wall time ms */
  const goal = (ms) => (ms - base()) / tickMs - lag();
  return {
    goal,
    /** the start, or the world went back in time: tick t seen at ms is on time */
    reset(t, ms){ offs = [ms - t * tickMs]; },
    /** tick t seen at ms -> the goal now */
    seen(t, ms){
      offs.push(ms - t * tickMs);
      if (offs.length > cfg.windowTicks) offs.shift();
      // the ticks lost time for good (a pause between attempts, a stalled tab): the old on-time line
      // would put the clock past the newest tick, so it drew only the ticks, in steps, until that
      // line left the window (owner 2026-12-13: the ring under the boat chops). This tick is on time now
      if (goal(ms) > t) offs = [ms - t * tickMs];
      return goal(ms);
    },
    /** ticks behind the on-time line now (for the tests) */
    lag,
  };
}
