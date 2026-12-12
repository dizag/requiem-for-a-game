// render-three-city/props/beacon.js — a call to action on the street (owner 2026-12-12: "pulsing
// effects ... call to action"): rings running out from a spot and fading, one after another, and a
// beam of light standing over it, breathing. Its colour can change (a flag's owner).
//   cfg: CITY_3D.props.beacon — rings (how many at a time), fromM / toM (the ring's radius from / to),
//   widthM, periodS (one ring's life), ringAlpha, beam {radiusM, heightM, alpha, breatheS}, liftM
import * as THREE from "three";

let fade = null;      // the beam's see-through gradient, bottom solid .. top gone (shared)
function fadeTex() {
  if (fade) return fade;
  const c = document.createElement("canvas"); c.width = 1; c.height = 64;
  const g = c.getContext("2d"), grad = g.createLinearGradient(0, 64, 0, 0);
  grad.addColorStop(0, "#fff"); grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 1, 64);
  fade = new THREE.CanvasTexture(c);
  return fade;
}
const glow = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false,
  blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });

export class Beacon {
  /** @param {Object} cfg CITY_3D.props.beacon  @param {number} color 0xRRGGBB  @param {number} [speed] 1: cfg.periodS */
  constructor(cfg, color) {
    this.cfg = cfg; this.group = new THREE.Group(); this.color = new THREE.Color(color);
    const r = cfg.toM, w = cfg.widthM / r;
    this.rings = Array.from({ length: cfg.rings }, () => {
      const m = new THREE.Mesh(new THREE.RingGeometry(1 - w, 1, 48), glow(this.color));
      m.rotation.x = -Math.PI / 2; m.position.y = cfg.liftM; m.renderOrder = 2;
      this.group.add(m);
      return m;
    });
    const b = cfg.beam;
    const beamMat = glow(this.color); beamMat.alphaMap = fadeTex();
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(b.radiusM, b.radiusM * b.foot, b.heightM, 20, 1, true), beamMat);
    this.beam.position.y = b.heightM / 2; this.beam.renderOrder = 2;
    this.group.add(this.beam);
  }

  /** colour: 0xRRGGBB or a CSS colour */
  paint(color) {
    this.color.set(color);
    for (const r of this.rings) r.material.color.copy(this.color);
    this.beam.material.color.copy(this.color);
  }

  /** @param {number} t seconds  @param {number} [rate] 1: the config's pace; 2: twice as fast */
  step(t, rate = 1) {
    const c = this.cfg, n = this.rings.length, T = c.periodS / rate;
    this.rings.forEach((m, i) => {
      const k = (((t / T) + i / n) % 1 + 1) % 1;              // 0 just born .. 1 gone
      const s = c.fromM + (c.toM - c.fromM) * k;
      m.scale.setScalar(s);
      m.material.opacity = c.ringAlpha * (1 - k) * (1 - k);
    });
    const b = c.beam;
    this.beam.material.opacity = b.alpha * (0.55 + 0.45 * Math.sin(t * Math.PI * 2 * rate / b.breatheS));
  }
}
