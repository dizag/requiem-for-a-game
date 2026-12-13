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
 * neonOf gives it). cfg: {rings: shares of the length 0..1 from the back, each a band round the hull;
 * strips: {degs: directions round the hull (0: +x side, 90: top), from, to: shares of the length, steps},
 * each a line along it (owner 2026-12-13: rings looked like wire wound on it); tubeM, liftM off the hull,
 * sliceShare of the length a cut takes, sides, smooth (neon-outline.js), tubeSides}.
 * @returns {THREE.Group}
 */
export function buildNeonTrim(model, cfg) {
  const xyz = hullPoints(model), group = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ toneMapped: false });
  let z0 = Infinity, z1 = -Infinity;
  for (let i = 2; i < xyz.length; i += 3) { z0 = Math.min(z0, xyz[i]); z1 = Math.max(z1, xyz[i]); }
  const len = z1 - z0, cutAt = (share) => cutOutline(xyz, z0 + len * share, len * cfg.sliceShare, cfg.sides, cfg.smooth);
  const at = (cut, k, z) => {   // the point of a cut's outline in direction k, liftM off it
    const a = ((k + 0.5) / cfg.sides) * 2 * Math.PI, rr = cut.r[k] + cfg.liftM;
    return new THREE.Vector3(cut.cx + Math.cos(a) * rr, cut.cy + Math.sin(a) * rr, z);
  };
  const band = (pts, closed) => {
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), pts.length * 2, cfg.tubeM, cfg.tubeSides, closed);
    const mesh = new THREE.Mesh(tube, mat);
    mesh.userData.neon = true; group.add(mesh);
  };
  for (const share of cfg.rings ?? []) {
    const cut = cutAt(share), z = z0 + len * share;
    band(cut.r.map((_, k) => at(cut, k, z)), true);
  }
  const st = cfg.strips;
  if (st) {
    const shares = Array.from({ length: st.steps + 1 }, (_, n) => st.from + ((st.to - st.from) * n) / st.steps), cuts = shares.map(cutAt);
    for (const deg of st.degs) {
      const k = Math.floor(((((deg % 360) + 360) % 360) / 360) * cfg.sides);
      band(smoothLine(cuts.map((cut, n) => at(cut, k, z0 + len * shares[n]))), false);
    }
  }
  return group;
}

// each point's x and y the middle of its 5 neighbours' along the line, so a leg does not kink it
function smoothLine(pts) {
  const mid = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
  return pts.map((p, n) => {
    const near = pts.slice(Math.max(0, n - 2), n + 3);
    return new THREE.Vector3(mid(near.map((q) => q.x)), mid(near.map((q) => q.y)), p.z);
  });
}

/** A clone of the bands with a material of its own. */
export function neonOf(trim) {
  const copy = trim.clone(true), mat = trim.children[0]?.material.clone();
  copy.traverse((o) => { if (o.isMesh) o.material = mat; });
  return copy;
}
