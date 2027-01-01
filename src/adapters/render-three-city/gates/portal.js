// src/adapters/render-three-city/gates/portal.js — one portal on the scene:
// its own rings and plasma over the shapes and the stone all portals share.
import * as THREE from "three";
import { createPoolMaterial, createRingMaterial } from "./plasma.js";

// the model's parts by the ring they turn with (maya_signs -> maya); the
// base and the opening stand still
function splitRings(model, names){
  const rings = Object.fromEntries(names.map((n) => [n, new THREE.Group()])), still = new THREE.Group();
  const parts = [];
  model.traverse((o) => { if (o.isMesh) parts.push(o); });
  parts.forEach((p) => (rings[p.name.split("_")[0]] ?? still).add(p));
  const pool = parts.find((p) => p.name === "plasma_pool"), ring = parts.find((p) => p.name === "plasma_ring");
  still.add(pool);
  return { rings, still, pool, ring, signs: parts.filter((p) => p.name.endsWith("_signs")) };
}

export class Portal {
  /** @param {THREE.Object3D} model the loaded one (copied here)  @param {Object} cfg CITY_3D.gates */
  constructor(model, cfg){
    this.cfg = cfg; this.time = 0;
    const { rings, still, pool, ring, signs } = splitRings(model.clone(true), Object.keys(cfg.rings));
    this.rings = rings; this.pool = pool;
    this.glow = ring.material = createRingMaterial(cfg.octaves);
    this.surface = pool.material = createPoolMaterial(cfg.octaves, cfg.poolRadius);
    this.signs = signs.map((p) => (p.material = p.material.clone()));   // its own: each portal lights its signs itself
    if (cfg.signs.glow !== null) for (const m of this.signs) m.emissive.setHex(cfg.signs.glow);
    pool.frustumCulled = false;      // the burst leaves the flat shape's own bounds
    this.object = new THREE.Group().add(...Object.values(rings), still);
  }

  /** @param {{drive:number,open:number,surge:number,angles:Object}} move motion.js  @param {number} dt seconds */
  show({ drive, open, surge, angles }, dt){
    const { glow, signs, surgeReach } = this.cfg, ring = this.glow.uniforms, pool = this.surface.uniforms;
    this.time += dt;
    for (const name of Object.keys(this.rings)) this.rings[name].rotation.x = -angles[name];
    const rest = glow.rest * (1 + glow.breath * Math.sin(this.time * glow.breathRate));
    ring.time.value = pool.time.value = this.time;
    ring.glow.value = THREE.MathUtils.lerp(rest, glow.active, drive);
    for (const m of this.signs) m.emissiveIntensity = THREE.MathUtils.lerp(signs.rest, signs.active, drive);
    pool.open.value = open; pool.surge.value = surge * surgeReach;
    this.pool.visible = open > 0.001;
  }

  // the shapes and the stone are the loaded model's: gates.js frees them
  dispose(){ this.glow.dispose(); this.surface.dispose(); for (const m of this.signs) m.dispose(); }
}
