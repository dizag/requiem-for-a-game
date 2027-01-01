// src/adapters/render-three-city/gates/clearing.js — the ground the portals need
// for themselves: no tree and no rock stands there (owner 2027-01-01: "a tree in
// the right portal"). Pure, in metres; the sizes are the config's (gates.clear).
import { placing } from "./placing.js";

/**
 * @param {Object} view  @param {number} cellM metres in a cell
 * @param {{kinds:Object, clear:{along:number, across:number, marginM:number}}} cfg CITY_3D.gates
 * @returns {(p:{x:number, z:number}) => boolean} whether nothing may stand at p
 */
export function gateClearing(view, cellM, cfg){
  const { along, across, marginM } = cfg.clear;
  const grounds = (view.plugins?.gates?.gates ?? []).map((g) => {
    const at = placing(view, g), { scale } = cfg.kinds[at.kind];
    return { x: at.x * cellM, z: at.y * cellM, c: Math.cos(at.turn), s: Math.sin(at.turn),
             along: along * scale + marginM, across: across * scale + marginM };
  });
  // turned with the portal: its opening looks along (c, -s)
  return (p) => grounds.some((g) => {
    const dx = p.x - g.x, dz = p.z - g.z;
    return Math.abs(dx * g.c - dz * g.s) < g.along && Math.abs(dx * g.s + dz * g.c) < g.across;
  });
}
