// render-three-city/props/bomb-mesh.js — a bomb on the street, standing up (owner 2026-12-12:
// "pulsing effects on the bombs ... a call to action"): a dark ball with a fuse and a spark on top,
// swelling and glowing red in beats that come faster as the fuse burns down, a red beacon under it.
//   cfg: CITY_3D.props.bomb — radiusM, color, glowColor, swell, glowAlpha, shellM, fuseM, sparkR,
//   sparkColor, hz [at a fresh fuse, at its end]
import * as THREE from "three";
import { Beacon } from "./beacon.js";

export class BombMesh {
  /** @param {Object} props CITY_3D.props  @param {number} fuse the bomb's fuse when it was first seen (its full) */
  constructor(props, fuse) {
    const b = props.bomb; this.b = b; this.full = Math.max(1, fuse); this.phase = 0;
    this.group = new THREE.Group();
    this.ball = new THREE.Group(); this.ball.position.y = b.radiusM;
    const body = new THREE.Mesh(new THREE.SphereGeometry(b.radiusM, 24, 16),
      new THREE.MeshStandardMaterial({ color: b.color, metalness: 0.5, roughness: 0.35, emissive: b.glowColor, emissiveIntensity: 0 }));
    this.body = body;
    this.shell = new THREE.Mesh(new THREE.SphereGeometry(b.radiusM + b.shellM, 24, 16),
      new THREE.MeshBasicMaterial({ color: b.glowColor, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    const fuseMesh = new THREE.Mesh(new THREE.CylinderGeometry(b.radiusM * 0.08, b.radiusM * 0.08, b.fuseM, 6),
      new THREE.MeshStandardMaterial({ color: 0x8a6a3a }));
    fuseMesh.position.set(b.radiusM * 0.35, b.radiusM + b.fuseM * 0.4, 0); fuseMesh.rotation.z = -0.5;
    this.spark = new THREE.Mesh(new THREE.SphereGeometry(b.sparkR, 10, 8),
      new THREE.MeshBasicMaterial({ color: b.sparkColor, transparent: true, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.spark.position.set(b.radiusM * 0.35 + b.fuseM * 0.45, b.radiusM + b.fuseM * 0.8, 0);
    this.ball.add(body, this.shell, fuseMesh, this.spark);
    this.beacon = new Beacon(props.beacon, b.glowColor);
    this.group.add(this.ball, this.beacon.group);
  }

  /** @param {number} dt seconds  @param {number} t seconds  @param {number} fuse what is left of the fuse */
  step(dt, t, fuse) {
    const b = this.b, burnt = 1 - Math.min(1, Math.max(0, fuse / this.full));
    const hz = b.hz[0] + (b.hz[1] - b.hz[0]) * burnt;
    this.phase += dt * hz;
    const beat = Math.pow(0.5 + 0.5 * Math.sin(this.phase * Math.PI * 2), 2);   // a sharp throb, 0..1
    this.ball.scale.setScalar(1 + b.swell * beat);
    this.body.material.emissiveIntensity = beat;
    this.shell.material.opacity = b.glowAlpha * beat;
    this.spark.scale.setScalar(0.7 + 0.6 * Math.random());
    this.beacon.step(t, hz / b.hz[0]);
  }
}
