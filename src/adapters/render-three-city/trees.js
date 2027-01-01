// render-three-city/trees.js — simple trees (a trunk and a round crown), all in two instanced
// meshes; the parks and the courtyards ask for them by point. Reset with every new maze.
import * as THREE from "three";
import { gridSpots } from "./scatter-spots.js";

export class Trees {
  constructor(scene, cfg) {
    const t = cfg.trees, cap = t.capacity;
    const trunk = new THREE.CylinderGeometry(t.trunk.radiusM * 0.7, t.trunk.radiusM, t.trunk.heightM, 6).translate(0, t.trunk.heightM / 2, 0);
    const crown = new THREE.IcosahedronGeometry(t.crown.radiusM, 1).translate(0, t.trunk.heightM + t.crown.radiusM * 0.8, 0);
    this.trunks = new THREE.InstancedMesh(trunk, new THREE.MeshLambertMaterial({ color: t.trunkColor }), cap);
    this.crowns = new THREE.InstancedMesh(crown, new THREE.MeshLambertMaterial({ color: 0xffffff }), cap);
    for (const m of [this.trunks, this.crowns]) { m.castShadow = true; m.count = 0; scene.add(m); }
    this.cfg = t; this.m = new THREE.Matrix4(); this.c = new THREE.Color();
  }

  // a new maze: three.js culls them by their copies' sphere, so it is made again (not the old maze's)
  clear() { for (const m of [this.trunks, this.crowns]) { m.count = 0; m.boundingSphere = null; } }

  /** The trees leave the scene for good; their shapes and materials are freed. */
  dispose() { for (const m of [this.trunks, this.crowns]) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); m.dispose(); } }

  /**
   * Trees on a grid of spacingM inside {minX, maxX, minZ, maxZ} at height y, each nudged and
   * sized a little by a fixed hash of its spot (the same maze always grows the same trees);
   * none where taken(p) says the ground is (a portal).
   */
  fill(area, y, { taken = () => false } = {}) {
    for (const p of gridSpots(area, this.cfg.spacingM)) if (!taken(p)) this.#one(p.x, y, p.z, 0.8 + p.h * 0.4, p.h);
  }

  #one(x, y, z, size, h) {
    const n = this.trunks.count;
    if (n >= this.trunks.instanceMatrix.count) return;
    this.m.makeScale(size, size, size).setPosition(x, y, z);
    this.trunks.setMatrixAt(n, this.m); this.crowns.setMatrixAt(n, this.m);
    this.crowns.setColorAt(n, this.c.setHex(h > 0.5 ? this.cfg.crownColor : this.cfg.crownAltColor));
    this.trunks.count = this.crowns.count = n + 1;
    this.trunks.instanceMatrix.needsUpdate = this.crowns.instanceMatrix.needsUpdate = true;
    if (this.crowns.instanceColor) this.crowns.instanceColor.needsUpdate = true;
  }
}
