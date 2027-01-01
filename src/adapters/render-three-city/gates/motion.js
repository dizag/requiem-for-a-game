// src/adapters/render-three-city/gates/motion.js — how one portal moves:
// numbers only, no drawing. The rings gain speed, then the plasma opens with
// a burst; at rest the rings slow down and settle on a sign.
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => x * x * (3 - 2 * x);
const approach = (from, to, rate, dt) => to + (from - to) * Math.exp(-rate * dt);

// a burst leaps out and draws back slowly: 0 before it, 1 at surgeTime
export const surgeAt = (since, surgeTime) => {
  const t = since / surgeTime;
  return t > 0 && Number.isFinite(t) ? t * Math.exp(1 - t) : 0;
};

export function createMotion({ motion: M, rings }){
  let drive = 0, since = Infinity, bursting = false;
  const names = Object.keys(rings);
  const angles = Object.fromEntries(names.map((n) => [n, 0]));
  const openness = (d) => smooth(clamp01((d - M.openFrom) / (M.openTo - M.openFrom)));

  function turn(name, active, dt){
    const { speed, step } = rings[name];
    angles[name] += speed * drive * dt;
    if (active || drive >= M.settleBelow) return;
    const home = Math.round(angles[name] / step) * step;
    angles[name] = approach(angles[name], home, M.settleRate, dt);
  }

  return {
    // active: should it run; burst: someone is about to come out; ready: fully open at once, no slow start
    step(dt, { active, burst = false, ready = false }){
      const before = openness(drive);
      drive = ready ? 1 : approach(drive, active ? 1 : 0, active ? M.spinUp : M.spinDown, dt);
      for (const name of names) turn(name, active, dt);
      const open = openness(drive);
      since += dt;
      const opened = before < 0.5 && open >= 0.5;
      const called = burst && !bursting && open >= 0.5;
      bursting = burst;
      // the opening's own burst and the one for who comes out do not double
      if ((opened || called) && since > M.surgeTime) since = 0;
      return { drive, open, surge: surgeAt(since, M.surgeTime), angles };
    },
  };
}
