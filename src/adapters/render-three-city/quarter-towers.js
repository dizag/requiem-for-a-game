// render-three-city/quarter-towers.js — the neon towers of one maze block (pure: no Three.js). The
// block's free ground split into square lots along its edges (house-layout.js terraceSlots), a
// tower on each lot, fill of it wide (a little less on one side now and then), as tall as the
// block's zone says (the middle of the maze tall, its edges low); the inner lots left bare.
// Towers in the shape skyline-mesh.js draws. o: CITY_3D.quarter.
import { terraceSlots } from "./house-layout.js";
import { zoneOf } from "./palette-math.js";

/**
 * @param {() => number} rnd  @param {{x0, z0, w, d}} free the block's free ground (metres)
 * @param {{cx, cy, cols, rows}} at the block's middle in cells and the board size (for its zone)
 * @param {number} y the plinth's top  @param {Object} o CITY_3D.quarter  @param {number[]} neon the colours
 * @returns {{towers: Object[], yard: null|{minX, maxX, minZ, maxZ}}}
 */
export function quarterTowers(rnd, free, at, y, o, neon) {
  const zone = zoneOf(o.zones, at.cx, at.cy, at.cols, at.rows), { lot, slots, yard } = terraceSlots(free, o.lotM);
  const towers = slots.map((s) => {
    const side = lot * o.fill, thin = () => side * (1 - o.thinShare * rnd());
    return { x: free.x0 + s.u, z: free.z0 + s.v, y, w: thin(), d: thin(),
             h: zone.h[0] + (zone.h[1] - zone.h[0]) * rnd(), neon: neon[Math.floor(rnd() * neon.length)], seed: rnd() };
  });
  return { towers, yard: yard && { minX: free.x0 + yard.u0, maxX: free.x0 + yard.u1, minZ: free.z0 + yard.v0, maxZ: free.z0 + yard.v1 } };
}
