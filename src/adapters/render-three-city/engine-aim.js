// render-three-city/engine-aim.js — where a boat's tilting engines point (pure numbers, no Three.js; the
// parts themselves: engine-rig.js). At rest the jets blow down and hold the boat up; the faster it flies
// the more they tilt back; in a turn the outer engines push back more than the inner ones.
// cfg: CITY_3D.hero.engines. All angles in degrees, angleOf() in radians.

const clamp = (v, m) => Math.max(-m, Math.min(m, v));
const DEG = Math.PI / 180;

/** The engines of a boat that stands still. */
export const startAim = (cfg) => ({ tilt: cfg.hoverDeg, steer: 0 });

/**
 * One frame. speed: cells/s; rate: how fast the boat turns, rad/s (+: to the left, flight.js); dt in
 * seconds (long frames are cut to cfg.maxStepS).
 * @returns {{tilt:number, steer:number}} tilt: back from straight down; steer: + turns the boat right
 */
export function stepAim(s, speed, rate, dt, cfg) {
  const k = 1 - Math.exp(-Math.min(Math.max(dt, 0), cfg.maxStepS) * cfg.settle);
  const tilt = cfg.hoverDeg + (cfg.flyDeg - cfg.hoverDeg) * Math.min(1, speed / cfg.fullSpeed);
  const steer = clamp(-rate * cfg.steerDegPerRate, cfg.maxSteerDeg);
  return { tilt: s.tilt + (tilt - s.tilt) * k, steer: s.steer + (steer - s.steer) * k };
}

/** One engine's angle in radians; side: +1 on the boat's left, -1 on its right. */
export const angleOf = (s, side) => (s.tilt + side * s.steer) * DEG;
