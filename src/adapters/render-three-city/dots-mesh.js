// render-three-city/dots-mesh.js — the dots and energizers as glowing balls on the road; the
// energizers breathe as in the 2D canvas (draw.js pulseAt: a sine on the View's sim time).
// The View lists cell keys x*1000+y; each frame the instances follow that list.
import * as THREE from "three";

const KEY = 1000;

class Balls {
  constructor(scene, cellM, spec) {
    this.cellM = cellM; this.spec = spec; this.scene = scene; this.mesh = null; this.m = new THREE.Matrix4();
  }

  /** The balls leave the scene; their shape and material are freed. */
  dispose() {
    if (!this.mesh) return;
    this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); this.mesh = null;
  }

  #grow(n) {
    if (this.mesh && this.mesh.instanceMatrix.count >= n) return;
    this.dispose();
    const { radiusM, color, glow } = this.spec;
    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(radiusM, 16, 12), mat, Math.max(64, n * 2));
    this.scene.add(this.mesh);
  }

  /** @param {number[]} keys cell keys  @param {number} [grow] the size factor this frame */
  show(keys, grow = 1) {
    this.#grow(keys.length);
    const c = this.cellM, y = this.spec.heightM, s = new THREE.Matrix4().makeScale(grow, grow, grow);
    keys.forEach((k, i) => this.mesh.setMatrixAt(i, this.m.makeTranslation(Math.floor(k / KEY) * c, y, (k % KEY) * c).multiply(s)));
    this.mesh.count = keys.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class DotsMesh {
  constructor(scene, cfg) {
    this.dots = new Balls(scene, cfg.cellM, cfg.dot);
    this.energ = new Balls(scene, cfg.cellM, cfg.energizer);
  }

  update(view) {
    const p = this.energ.spec.pulse;
    this.dots.show(view.dots);
    this.energ.show(view.energ, 1 + p.share * Math.sin((view.simMs || 0) / p.periodMs));
  }

  dispose() { this.dots.dispose(); this.energ.dispose(); }
}
