// render-three-city/hero-flames.js — a boat's jets as light (CITY_3D.hero.flames, by the model's material
// names): a flame adds its colour to what is behind it, bright at the nozzle (top) and gone at its tip
// (bottom). The fade is written into the shape itself (as hero-paint.js does), so it is an ordinary material:
// no shader of its own, and a shield's see-through works on it as on every other part.
//   lightFlames(model, flames)  once, on the loaded model, its points upright
import * as THREE from "three";
import { shareOf, lightAt } from "./hero-paint-math.js";
import { isFlame } from "./flame-parts.js";

function flame(o, { color, bright, fade }) {
  o.geometry.computeBoundingBox();
  const { min, max } = o.geometry.boundingBox, at = o.geometry.attributes.position, out = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) out.fill(lightAt(shareOf(at.getY(i), min.y, max.y), fade), i * 3, i * 3 + 3);
  o.geometry.setAttribute("color", new THREE.BufferAttribute(out, 3));
  o.material = new THREE.MeshBasicMaterial({ name: o.material.name, color: new THREE.Color(color).multiplyScalar(bright), vertexColors: true,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
}

export function lightFlames(model, flames) {
  model.traverse((o) => { if (isFlame(o, flames)) flame(o, flames[o.material.name]); });
}
