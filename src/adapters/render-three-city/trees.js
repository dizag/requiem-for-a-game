// render-three-city/trees.js — simple trees (a trunk and a round crown), all in two instanced
// meshes; the parks and the courtyards ask for them by point. Reset with every new maze.
import * as THREE from "three";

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

  clear() { this.trunks.count = 0; this.crowns.count = 0; }

  /**
   * Trees on a grid of spacingM inside {minX, maxX, minZ, maxZ} at height y, each nudged and
   * sized a little by a fixed hash of its spot (the same maze always grows the same trees).
   */
  fill(area, y) {
    const s = this.cfg.spacingM, nx = Math.max(1, Math.floor((area.maxX - area.minX) / s)), nz = Math.max(1, Math.floor((area.maxZ - area.minZ) / s));
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = area.minX + (i + 0.5) * (area.maxX - area.minX) / nx, z = area.minZ + (j + 0.5) * (area.maxZ - area.minZ) / nz;
      const h = hash(x, z);
      this.#one(x + (h - 0.5) * s * 0.4, y, z + (hash(z, x) - 0.5) * s * 0.4, 0.8 + h * 0.4, h);
    }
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

/** A fixed pseudo-random number in [0, 1) for a spot. */
const hash = (a, b) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };
