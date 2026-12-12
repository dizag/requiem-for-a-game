// render-three-city/props/beacon.js — a call to action on the street (owner 2026-12-12: "pulsing
// effects ... call to action"): rings running out from a spot and fading, one after another, and a
// beam of light standing over it, breathing. Its colour can change (a flag's owner).
//   cfg: CITY_3D.props.beacon — rings (how many at a time), fromM / toM (the ring's radius from / to),
//   widthM, periodS (one ring's life), ringAlpha, beam {radiusM, foot, heightM, alpha, low (its dimmest share of alpha), breatheS, fadePow, edgePow}, liftM
import * as THREE from "three";

import { beamGlow } from "./beam-glow.js";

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
    const b = cfg.beam;   // its light: beam-glow.js
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(b.radiusM, b.radiusM * b.foot, b.heightM, 20, 1, true),
      beamGlow(this.color, b));
    this.beam.position.y = b.heightM / 2; this.beam.renderOrder = 2;
    this.group.add(this.beam);
  }

  /** colour: 0xRRGGBB or a CSS colour */
  paint(color) {
    this.color.set(color);
    for (const r of this.rings) r.material.color.copy(this.color);
    this.beam.material.uniforms.color.value.copy(this.color);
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
    const beat = (1 + Math.sin(t * Math.PI * 2 * rate / b.breatheS)) / 2;            // 0 .. 1
    this.beam.material.uniforms.opacity.value = b.alpha * (b.low + (1 - b.low) * beat);
  }
}
