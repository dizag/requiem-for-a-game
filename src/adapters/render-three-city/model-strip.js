// render-three-city/model-strip.js — the generated models come with a piece of their street:
// an asphalt slab, cars, lamp posts. This drops every triangle that lies wholly in the bottom
// cutShare of the model's height, and every triangle outside the footprint of the tall part
// (vertices above coreShare of the height, widened by marginShare), so only the buildings stay.
import * as THREE from "three";

/** Strips the model in place; returns the box of what is left (world units of the model). */
export function stripGround(model, { cutShare, coreShare, marginShare }) {
  model.updateMatrixWorld(true);
  const all = new THREE.Box3().setFromObject(model, true), h = all.max.y - all.min.y;
  const cutY = all.min.y + cutShare * h, coreY = all.min.y + coreShare * h;
  const core = new THREE.Box3(), v = new THREE.Vector3();
  eachVertex(model, (p) => { if (p.y > coreY) core.expandByPoint(p); });
  core.expandByScalar(marginShare * Math.max(core.max.x - core.min.x, core.max.z - core.min.z));
  const kept = new THREE.Box3();
  model.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : pos.count;
    const at = (i) => (idx ? idx.getX(i) : i), keep = [], tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < n; i += 3) {
      for (let k = 0; k < 3; k++) tri[k].fromBufferAttribute(pos, at(i + k)).applyMatrix4(o.matrixWorld);
      const low = tri.every((p) => p.y < cutY);
      v.copy(tri[0]).add(tri[1]).add(tri[2]).divideScalar(3);
      if (low || v.x < core.min.x || v.x > core.max.x || v.z < core.min.z || v.z > core.max.z) continue;
      keep.push(at(i), at(i + 1), at(i + 2));
      tri.forEach((p) => kept.expandByPoint(p));
    }
    o.geometry.setIndex(keep);
  });
  return kept;
}

function eachVertex(model, f) {
  const p = new THREE.Vector3();
  model.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) f(p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
  });
}
