// src/app/quality/monitor.js — when to step the drawing's quality (owner
// 2026-12-18: the 3D city is heavy on older machines). It is fed the gaps
// between the frames the game draws and judges them in windows (the mean gap
// of windowMs of frames): slow windows in a row step one level down at once;
// many fast windows in a row step one level up. The way up is careful: a
// level left again for slowness soon after a step up (it was too much) waits
// `backoff` x longer before the next try, so a machine on the edge does not
// flip between two levels. A gap too long to be a frame (a hidden tab, the
// lobby) only starts a new window. Pure: no clock, no page; the numbers are
// src/config/quality.js QUALITY.monitor.
//   createQualityMonitor({cfg, levels, level}) -> {frame(gapMs) -> level | null (no change), level()}
"use strict";

export function createQualityMonitor({ cfg, levels, level = 0 }){
  const top = levels - 1;
  let now = Math.min(top, Math.max(0, level | 0));
  let sum = 0, n = 0, slow = 0, fast = 0;
  let sinceUp = Infinity;                       // windows since the last step up
  const wait = new Array(levels).fill(cfg.upAfter);   // fast windows needed to step up from level i

  const startWindow = () => { sum = 0; n = 0; };

  function judge(mean){
    sinceUp++;
    if (mean > cfg.slowMs){ slow++; fast = 0; }
    else if (mean < cfg.fastMs){ fast++; slow = 0; }
    else { slow = 0; fast = 0; }
    if (slow >= cfg.downAfter && now < top){
      if (sinceUp <= cfg.probeWindows) wait[now + 1] *= cfg.backoff;   // the step up was too much
      now++; slow = 0; fast = 0; sinceUp = Infinity;
      return now;
    }
    if (fast >= wait[now] && now > 0){
      now--; slow = 0; fast = 0; sinceUp = 0;
      return now;
    }
    return null;
  }

  function frame(gapMs){
    if (!(gapMs > 0) || gapMs > cfg.gapMaxMs){ startWindow(); return null; }
    sum += gapMs; n++;
    if (sum < cfg.windowMs) return null;
    const mean = sum / n;
    startWindow();
    return judge(mean);
  }

  return { frame, level: () => now };
}
