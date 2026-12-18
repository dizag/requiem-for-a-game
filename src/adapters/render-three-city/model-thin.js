// render-three-city/model-thin.js — lays mesh-thin.js on a loaded model: each heavy mesh gets the lighter
// shape, with the same material and picture. Asked for by the quality level (QualitySettings.detailM,
// src/config/quality.js): level 0 asks for none, so the model is drawn as it was made. It is done once,
// as the model comes in (the start screen is still waiting on the models), before the shape ever reaches
// the video card, so the card holds only the lighter one. A mesh that would lose little is left alone, and so is one
// with a colour on every point (mesh-thin.js keptWhole: its colours would be lost).
//   modelThinner({detailM, minTriangles, keepShare}) -> thin(model, lengthM) -> triangles saved
//     lengthM: how long the model's longest side is drawn, in metres (detailM is measured on that)
import * as THREE from "three";
import { thinMesh, cellFor, keptWhole } from "./mesh-thin.js";

const numbers = (attr, size) => {   // a packed attribute (whole numbers, scaled, interleaved) as plain floats
  const out = new Float32Array(attr.count * size), get = ["getX", "getY", "getZ"];
  for (let i = 0; i < attr.count; i++) for (let a = 0; a < size; a++) out[size * i + a] = attr[get[a]](i);
  return out;
};

export function modelThinner({ detailM = null, minTriangles = Infinity, keepShare = 0.8 } = {}) {
  /** @param {THREE.Object3D} model  @param {number} lengthM  @returns {number} triangles saved */
  return function thin(model, lengthM) {
    if (!(detailM > 0)) return 0;
    model.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    const cell = cellFor(detailM, lengthM, Math.max(size.x, size.y, size.z));
    if (cell === null) return 0;
    let saved = 0;
    model.traverse((o) => {
      const g = o.isMesh && !o.isSkinnedMesh && o.geometry, pos = g && g.attributes.position;
      if (!pos || !keptWhole(Object.keys(g.attributes)) || Object.keys(g.morphAttributes).length) return;
      const before = (g.index ? g.index.count : pos.count) / 3;
      if (before < minTriangles) return;
      const t = thinMesh({ pos: numbers(pos, 3), uv: g.attributes.uv ? numbers(g.attributes.uv, 2) : null, index: g.index ? g.index.array : null },
                         cell / o.matrixWorld.getMaxScaleOnAxis());
      if (!t.triangles || t.triangles > before * keepShare) return;
      const lite = new THREE.BufferGeometry();
      lite.setAttribute("position", new THREE.BufferAttribute(t.pos, 3));
      lite.setAttribute("normal", new THREE.BufferAttribute(t.normal, 3));
      if (t.uv) lite.setAttribute("uv", new THREE.BufferAttribute(t.uv, 2));
      g.dispose(); o.geometry = lite; saved += before - t.triangles;
    });
    return saved;
  };
}
