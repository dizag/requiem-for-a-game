// render-three-city/flight.js — how a flying boat turns (pure numbers, no Three.js): the heading
// swings toward the wanted one on a spring (a light overshoot at the end of a turn, then it settles),
// the hull leans into the turn (bank) and slides out of it (slip: the drift), and it bobs in the air.
// cfg: CITY_3D.hero.flight. step() returns the new state; the caller turns it into a pose.

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, m) => Math.max(-m, Math.min(m, v));
const DEG = Math.PI / 180;

/** A new flight state, already pointing at yaw. */
export const startFlight = (yaw) => ({ yaw, rate: 0, bank: 0, slip: 0, t: 0 });

/**
 * One frame. dt in seconds (long frames are cut to cfg.maxStepS, so a stall does not fling the boat).
 * @returns {{yaw:number, rate:number, bank:number, slip:number, t:number}}
 *          rate: rad/s (+: turning to the left); bank: rad (+: leaning left); slip: m (+: to the left)
 */
export function stepFlight(s, wantYaw, dt, cfg) {
  const h = Math.min(Math.max(dt, 0), cfg.maxStepS), k = 1 - Math.exp(-h * cfg.settle);
  const rate = s.rate + (cfg.stiffness * wrap(wantYaw - s.yaw) - cfg.damping * s.rate) * h;
  const bank = s.bank + (clamp(rate * cfg.bankPerRate, cfg.maxBankDeg * DEG) - s.bank) * k;
  const slip = s.slip + (clamp(-rate * cfg.slipPerRate, cfg.maxSlipM) - s.slip) * k;
  return { yaw: s.yaw + rate * h, rate, bank, slip, t: s.t + h };
}

/** The bob: metres up or down at the state's time. */
export const bobOf = (s, cfg) => cfg.bobM * Math.sin(s.t * 2 * Math.PI / cfg.bobPeriodS);
