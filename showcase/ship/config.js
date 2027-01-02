// showcase/ship/config.js — the numbers of the ship's page. The ship itself (its file, engines, jets and which
// parts take the player's colour) is the game's: src/config/city-3d.js, hero.
export const SHIP_PAGE = Object.freeze({
  modelBase: "../../",
  lengthUnits: 4,
  camera: { fovDeg: 30, from: [-6.6, 3.3, 7.2], target: [0, -0.1, 0], minDist: 4.5, maxDist: 15, maxPolarDeg: 100 },
  light: { background: 0x070a14, exposure: 0.95, room: 0.5,
           key:  { color: 0xfff0dc, power: 1.5, at: [-4, 8, 3] },
           rims: [{ color: 0xff3048, power: 1.1, at: [5, 2, -6] }, { color: 0x3a7bff, power: 1.5, at: [-6, 1.5, -5] }] },
  floor: { y: -1.55, radius: 5, color: 0x1a2542, opacity: 0.9 },
  // the hull up close: the player's colour times value, under a clear lacquer; the game's own flat glow is for a boat seen from far
  hull: { value: 0.85, metalness: 0.35, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.03 },
  bob: { units: 0.06, periodS: 2.6 },
  spin: { degPerS: 24 },
  keys: { stepDeg: 8 },
  maxDpr: 2,
  tilt: 0.35,
});
