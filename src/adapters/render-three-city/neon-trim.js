// render-three-city/neon-trim.js — neon bands round a model (owner 2026-12-13: "neon lights on the
// ghost, so it fits the night city"): at each share of its length (+Z) a thin glowing tube follows the
// outline of the hull's cut there, a little off it. The tubes ignore the light and the tone mapping, so
// they shine in the colour they are given (Ghosts paints them in the ghost's own colour).
import * as THREE from "three";
import { cutOutline } from "./neon-outline.js";

// the model's points in its own fitted frame (the root's parent space), x y z after one another
function hullPoints(model) {
  model.updateMatrixWorld(true);
  const inv = model.parent ? model.parent.matrixWorld.clone().invert() : new THREE.Matrix4(), v = new THREE.Vector3(), out = [];
  model.traverse((o) => {
    const pos = o.isMesh && o.geometry.attributes.position;
    if (!pos) return;
    const m = inv.clone().multiply(o.matrixWorld);
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m); out.push(v.x, v.y, v.z); }
  });
  return out;
}

/**
 * The bands for a fitted model, as one group to clone per ghost (each clone needs its own material:
 * neonOf gives it). cfg: {rings: shares of the length 0..1 from the back, tubeM, liftM off the hull,
 * sliceShare of the length a cut takes, sides, smooth (neon-outline.js), tubeSides}.
 * @returns {THREE.Group}
 */
export function buildNeonTrim(model, cfg) {
  const xyz = hullPoints(model), group = new THREE.Group();
  let z0 = Infinity, z1 = -Infinity;
  for (let i = 2; i < xyz.length; i += 3) { z0 = Math.min(z0, xyz[i]); z1 = Math.max(z1, xyz[i]); }
  const len = z1 - z0, mat = new THREE.MeshBasicMaterial({ toneMapped: false });
  for (const share of cfg.rings) {
    const z = z0 + len * share, cut = cutOutline(xyz, z, len * cfg.sliceShare, cfg.sides, cfg.smooth);
    const pts = cut.r.map((d, k) => {
      const a = ((k + 0.5) / cfg.sides) * 2 * Math.PI, rr = d + cfg.liftM;
      return new THREE.Vector3(cut.cx + Math.cos(a) * rr, cut.cy + Math.sin(a) * rr, z);
    });
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), cfg.sides * 2, cfg.tubeM, cfg.tubeSides, true);
    const band = new THREE.Mesh(tube, mat);
    band.userData.neon = true;
    group.add(band);
  }
  return group;
}

/** A clone of the bands with a material of its own. */
export function neonOf(trim) {
  const copy = trim.clone(true), mat = trim.children[0]?.material.clone();
  copy.traverse((o) => { if (o.isMesh) o.material = mat; });
  return copy;
}
