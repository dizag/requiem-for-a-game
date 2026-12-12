// render-three-city/skyline-ground.js — the night city's ground: one dark plane just under the city's
// glass, fogged like the rest (the glowing streets run in the maze now, maze-streets.js; owner
// 2026-12-12: "take the streets off the background, use them in the maze"). o: CITY_3D.skyline.
import * as THREE from "three";

export class SkylineGround {
  /** @param {THREE.Scene} scene  @param {{ox, oz}} grid  @param {number} sizeM  @param {Object} o CITY_3D.skyline */
  constructor(scene, grid, sizeM, o) {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(sizeM, sizeM).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: o.ground }));
    this.mesh.position.set(grid.ox, o.baseM, grid.oz);
    this.scene = scene; scene.add(this.mesh);
  }

  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
