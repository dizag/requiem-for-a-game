// render-three-city/guard-beat.js — the rhythm of the guards' police lights
// (config/city-guard-lights.js: beat, power). Pure: no three.js, no clock of its own.
//   flashesAt(t, lamps, beat) -> the light of each lamp, 0..1, t seconds in:
//     lamp 0 flashes `blinks` times, then lamp 1 and so on, then again. Every
//     guard keeps the same time, so many of them never flash faster than one.
//   startPower() / stepPower(p, lit, dt, power) -> p, p.v 0..1: how far on the
//     lights are; softly in and out, held holdS after the last lit frame.
const MAX_FLASHES_PER_S = 3;   // the safe limit for photosensitive people (WCAG 2.3.1), all lamps together

const slotOf = (lamps, { periodS, blinks }) => Math.max(periodS / (lamps * blinks), 1 / MAX_FLASHES_PER_S);

export function flashesAt(t, lamps, beat) {
  const slot = slotOf(lamps, beat), n = Math.floor(t / slot), part = t / slot - n;
  const lamp = Math.floor(n / beat.blinks) % lamps;
  const light = part < beat.onShare ? Math.sin(Math.PI * part / beat.onShare) : 0;
  return Array.from({ length: lamps }, (_, i) => (i === lamp ? light : 0));
}

export const startPower = () => ({ v: 0, hold: 0 });

export function stepPower(p, lit, dt, { inS, outS, holdS }) {
  const hold = lit ? holdS : Math.max(0, p.hold - dt);
  const v = lit || hold > 0 ? p.v + dt / inS : p.v - dt / outS;
  return { v: Math.min(1, Math.max(0, v)), hold };
}
