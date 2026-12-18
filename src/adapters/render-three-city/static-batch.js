// render-three-city/static-batch.js — draws the still meshes of a group as few (static-plan.js says which
// go together): each batch becomes one mesh with the points already moved to their places, and the meshes
// it stands for leave the group. Only for things that never move again; whoever builds the group calls it
// last, and calls the returned dispose() before building anew (a batch owns its geometry, the copies it
// replaced shared theirs).
//   batchStatic(group, {tileM, maxTriangles}) -> {calls: saved draw calls, dispose()}
import * as THREE from "three";
import { planBatches } from "./static-plan.js";

const plain = (o) => o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !Array.isArray(o.material)
  && o.geometry.attributes.position && !Object.keys(o.geometry.morphAttributes).length;
const names = (g) => Object.keys(g.attributes).filter((n) => ["position", "normal", "uv", "color"].includes(n)).sort();
const lookOf = (o) => `${o.material.uuid}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}|${names(o.geometry).join()}|${o.geometry.attributes.color?.itemSize ?? 0}`;

function merge(meshes) {
  const first = meshes[0], kinds = names(first.geometry), sizes = kinds.map((n) => first.geometry.attributes[n].itemSize);
  const count = (o) => (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count);
  const total = meshes.reduce((n, o) => n + count(o), 0), out = kinds.map((n, k) => new Float32Array(total * sizes[k]));
  const v = new THREE.Vector3(), nm = new THREE.Matrix3(), get = ["getX", "getY", "getZ", "getW"];
  let at = 0;
  for (const o of meshes) {
    const g = o.geometry, idx = g.index, n = count(o), flip = o.matrixWorld.determinant() < 0;
    nm.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < n; i++, at++) {
      const corner = flip ? i - (i % 3) + (2 - (i % 3)) : i, src = idx ? idx.getX(corner) : corner;   // a mirrored copy keeps its front
      kinds.forEach((name, k) => {
        const a = g.attributes[name], s = sizes[k];
        if (name === "position") { v.fromBufferAttribute(a, src).applyMatrix4(o.matrixWorld); out[k].set([v.x, v.y, v.z], at * 3); }
        else if (name === "normal") { v.fromBufferAttribute(a, src).applyMatrix3(nm).normalize(); out[k].set([v.x, v.y, v.z], at * 3); }
        else for (let c = 0; c < s; c++) out[k][at * s + c] = a[get[c]](src);
      });
    }
  }
  const geo = new THREE.BufferGeometry();
  kinds.forEach((name, k) => geo.setAttribute(name, new THREE.BufferAttribute(out[k], sizes[k])));
  const mesh = new THREE.Mesh(geo, first.material);
  mesh.castShadow = first.castShadow; mesh.receiveShadow = first.receiveShadow;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

export function batchStatic(group, { tileM, maxTriangles }) {
  group.updateMatrixWorld(true);
  const back = group.matrixWorld.clone().invert(), still = [], p = new THREE.Vector3();
  group.traverse((o) => { if (plain(o) && o.visible) still.push(o); });
  const items = still.map((o) => {
    p.setFromMatrixPosition(o.matrixWorld);
    return { look: lookOf(o), x: p.x, z: p.z, triangles: (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 };
  });
  const made = [];
  let calls = 0;
  for (const g of planBatches(items, { tileM, maxTriangles })) {
    const meshes = g.map((i) => still[i]), one = merge(meshes);
    one.matrix.copy(back); one.matrixWorldNeedsUpdate = true;   // its points are in world metres: undo the group's own place
    for (const o of meshes) o.removeFromParent();
    group.add(one); made.push(one); calls += meshes.length - 1;
  }
  return { calls, dispose() { for (const m of made) { m.removeFromParent(); m.geometry.dispose(); } made.length = 0; } };
}
