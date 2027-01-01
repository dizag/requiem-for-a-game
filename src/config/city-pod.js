// src/config/city-pod.js — the heroes' boat in the 3D city, on every look (owner 2027-01-01): egg-shaped,
// with four engines that tilt; hull and engines in the player's colour (city-3d.js, hero.paint).
// engines (engine-aim.js, engine-rig.js): the model's part names — pivot + corner the axle, parts + corner what
// turns on it, sides +1 left, -1 right; the jets blow hoverDeg back from straight down when it stands, flyDeg at
// fullSpeed cells/s; in a turn steerDegPerRate more on the outer side and less on the inner per rad/s (at most
// maxSteerDeg), easing in at settle per second. flames (hero-flames.js): colour times bright, fading to the tip
export const CITY_POD = Object.freeze({
  boatUrl: "media/city/models/vehicles/own-hero-pod.glb",   // nose to -X
  engines: { pivot: "gimbal_", parts: ["nacelle_", "nozzle_", "plume_"], sides: { fl: 1, rl: 1, fr: -1, rr: -1 },
             hoverDeg: 0, flyDeg: 50, fullSpeed: 6, steerDegPerRate: 6, maxSteerDeg: 30, settle: 9, maxStepS: 0.05 },
  flames: { plume: { color: 0x3f9dff, bright: 1.2, fade: { bottom: 0, top: 1, from: 0, to: 1 } } },
});
// its speed trail starts at its two back nozzles in flight (metres, CITY_3D.fx.trail): behind the boat's
// middle, lower, out to each side
export const CITY_POD_NOZZLES = Object.freeze({ sternM: 28, dropM: 5, engineM: 19.5 });
