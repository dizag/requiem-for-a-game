// render-three-city/glow-pool.js — a soft pool of neon light on the ground under a hero or a ghost
// (owner 2026-12-12: "a little glow on all of them"), in its own colour, fading out to its rim;
// added on (light only). One disc and one fade shared, a material each (each its own colour).
// o: CITY_3D.glowPool.
import * as THREE from "three";

function fadeTexture(px = 64) {
  const c = document.createElement("canvas"); c.width = c.height = px;
  const x = c.getContext("2d"), g = x.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.45, "rgba(255,255,255,0.7)"); g.addColorStop(0.7, "rgba(255,255,255,0.2)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, px, px);
  return new THREE.CanvasTexture(c);
}

/** The pool for this look: GlowPool, or NoGlow when CITY_3D.glowPool is null (the buildings look). */
export function glowPoolOf(cfg) { return cfg.glowPool ? new GlowPool(cfg) : new NoGlow(); }

/** No pools: empty holders, so the heroes and the ghosts need no ifs. */
class NoGlow {
  make() { return new THREE.Object3D(); }
  paint() {}
  place() {}
  drop(mesh) { mesh.removeFromParent(); }
  dispose() {}
}

export class GlowPool {
  /** @param {Object} cfg CITY_3D */
  constructor(cfg) {
    const o = cfg.glowPool, r = o.radiusCells * cfg.cellM;
    this.o = o; this.cellM = cfg.cellM;
    this.geo = new THREE.PlaneGeometry(2 * r, 2 * r).rotateX(-Math.PI / 2);
    this.tex = fadeTexture();
  }

  /** A new pool mesh in this colour, this strong (the caller adds it to the scene and removes it). */
  make(color, power = this.o.power) {
    const m = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending }));
    m.renderOrder = 1; m.userData.power = power; this.paint(m, color);
    return m;
  }

  /** Its colour (only when it changes). */
  paint(mesh, color) {
    if (mesh.userData.color === color) return;
    mesh.userData.color = color; mesh.material.color.set(color).multiplyScalar(mesh.userData.power);
  }

  /** At (x, z) cells. */
  place(mesh, x, z) { mesh.position.set(x * this.cellM, this.o.liftM, z * this.cellM); }

  /** Drops a pool's own material (the shared parts stay). */
  drop(mesh) { mesh.removeFromParent(); mesh.material.dispose(); }

  dispose() { this.geo.dispose(); this.tex.dispose(); }
}
