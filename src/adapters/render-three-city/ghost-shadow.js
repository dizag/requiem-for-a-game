// render-three-city/ghost-shadow.js — the soft round shadow on the water under a ghost: it marks the
// ghost's own place (the 2D point), while its model flies after it (ghosts.js). One disc geometry and
// one material shared by all ghosts; cfg: CITY_3D.ghost.shadow. owner 2026-12-18: the boats get one
// too (actors.js, CITY_3D.hero.shadow): what moves casts no sun shadow (the sun's map is drawn only
// when the city changes, stage.js), a disc each is nearly free.
import * as THREE from "three";

// a white disc fading out to its rim (the material's colour and opacity make it a shadow)
function fadeTexture(px = 64) {
  const c = document.createElement("canvas"); c.width = c.height = px;
  const x = c.getContext("2d"), g = x.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.6, "rgba(255,255,255,0.8)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, px, px);
  return new THREE.CanvasTexture(c);
}

export class GhostShadow {
  /** @param {Object} cfg CITY_3D  @param {Object} [s] its numbers {radiusCells, liftM, opacity, color}: the ghosts' by default */
  constructor(cfg, s = cfg.ghost.shadow) {
    const r = s.radiusCells * cfg.cellM;
    this.y = cfg.decal.liftM + s.liftM;
    this.geo = new THREE.PlaneGeometry(2 * r, 2 * r).rotateX(-Math.PI / 2);
    this.tex = fadeTexture();
    this.mat = new THREE.MeshBasicMaterial({ map: this.tex, color: s.color, transparent: true, opacity: s.opacity,
                                             depthWrite: false, toneMapped: false });
  }

  /** A new shadow mesh (the caller adds it to the scene). */
  make() { return new THREE.Mesh(this.geo, this.mat); }

  /** Puts a shadow at (x, z) metres, just over the 2D sheet. */
  place(mesh, x, z) { mesh.position.set(x, this.y, z); }

  dispose() { this.geo.dispose(); this.mat.dispose(); this.tex.dispose(); }
}
