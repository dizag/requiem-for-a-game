// src/config/city-guard-lights.js — the police lights on a guard that is
// after a ship (owner 2027-01-01), 3D city: every number of their look and
// rhythm. Metres on the model, times in seconds, colours 0xRRGGBB. Who is
// lit is the page's (app/guards/alarm.js).
export const CITY_GUARD_LIGHTS = Object.freeze({
  // the two lamps, one each side of the hull's middle line: sideM to its left
  // (+) or right (-), aheadM toward the nose; they sit on the hull wherever it is there
  lamps: Object.freeze([
    Object.freeze({ color: 0xff1530, sideM: 9, aheadM: 0 }),
    Object.freeze({ color: 0x1548ff, sideM: -9, aheadM: 0 }),
  ]),
  body: Object.freeze({ radiusM: 6.5, sinkM: 1, dark: 0.35, white: 0.15 }),   // a dome, sinkM into the hull; its colour times dark between flashes, white: how far to white at a flash's peak
  // the soft light round a flashing lamp: sizeM across, liftM over the lamp;
  // nearM: drawn as if so much nearer to the eye, so the guard's own hull does
  // not cut it (a building in front still hides it);
  // add: added on (a night city) or laid over (by day adding only whitens)
  glow: Object.freeze({ sizeM: 64, liftM: 3, nearM: 40, power: 0.95, add: true }),
  // each lamp flashes `blinks` times, then the next, all in periodS: at most
  // 3 flashes a second in all, whatever the numbers (photosensitive players);
  // onShare: the part of its time a flash is lit
  beat: Object.freeze({ periodS: 1.5, blinks: 2, onShare: 0.8 }),
  // on and off softly; they stay on holdS after the chase, so one that
  // comes and goes does not make them blink
  power: Object.freeze({ inS: 0.15, outS: 0.35, holdS: 0.7 }),
});

// what the day look changes (city-looks.js): its model (ghost5) has a tall grille
// on the roof, so the lamps sit behind it; the glow laid over, not added
export const CITY_GUARD_LIGHTS_DAY = Object.freeze({
  lamps: Object.freeze(CITY_GUARD_LIGHTS.lamps.map((l) => Object.freeze({ ...l, aheadM: -10 }))),
  glow: Object.freeze({ add: false }),
});
