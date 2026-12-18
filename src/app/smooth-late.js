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
      const spread = offs.length ? Math.max(...offs) - base() : 0;   // how unevenly they came before this one
      offs.push(ms - t * tickMs);
      if (offs.length > cfg.windowTicks) offs.shift();
      // the ticks lost time for good (a pause between attempts, a stalled tab): the old on-time line
      // would put the clock past the newest tick, so it drew only the ticks, in steps, until that
      // line left the window (owner 2026-12-13: the ring under the boat chops). This tick is on time now
      // The same when that line leaves the clock less than minLag behind this tick (it lost 3.5 to 5
      // ticks: the lag is at maxLag and cannot cover it): the clock ran into the newest tick every
      // frame and the maze moved in steps for the whole window (measured 2026-12-18: after a death's
      // 283 ms pause, 13-26 stopped frames a second for 3 s; 20 s with the old window)
      // The ticks before came `spread` apart and still will: kept, so the lag covers it from the first
      // tick on (with nothing kept the clock stood minLag behind and every tick seen a little late
      // stopped the maze until the window had seen one)
      if (goal(ms) > t - cfg.minLag){
        const on = ms - t * tickMs;
        offs = spread > 0 && spread < cfg.maxLag * tickMs ? [on + spread, on] : [on];
      }
      return goal(ms);
    },
    /** ticks behind the on-time line now (for the tests) */
    lag,
  };
}
