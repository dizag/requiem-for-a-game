// render-three-city/hero-paint.js — the boat in its player's colour (owner 2026-12-22): the parts named
// in CITY_3D.hero.paint.parts (the model's material names) are painted, the rest stay as made.
//   shadeHull(model, paint)            once, on the loaded model: light on top, dark at the bottom,
//                                      (a part with its own fade: over its own height), written into the shape itself (every boat shares it: no picture, no extra draw)
//   paintBoat(body, css, paint, shade) one boat's own materials in the colour css
import * as THREE from "three";
import { paintOf, shareOf, lightAt } from "./hero-paint-math.js";

const painted = (root, parts, f) => root.traverse((o) => {
  if (o.isMesh && !Array.isArray(o.material) && Object.hasOwn(parts, o.material.name)) f(o, parts[o.material.name]);
});

// the heights the parts reach together: a part with its own fade is measured alone, the others as one hull
const spanOf = (shapes) => shapes.reduce(([lo, hi], g) => {
  g.computeBoundingBox();
  return [Math.min(lo, g.boundingBox.min.y), Math.max(hi, g.boundingBox.max.y)];
}, [Infinity, -Infinity]);

function shadeOver(o, [lo, hi], fade) {
  const at = o.geometry.attributes.position, out = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) out.fill(lightAt(shareOf(at.getY(i), lo, hi), fade), i * 3, i * 3 + 3);
  o.geometry.setAttribute("color", new THREE.BufferAttribute(out, 3));
  o.material.vertexColors = true;
}

/** @param {THREE.Object3D} model a batched boat, its points upright (static-batch.js)  @param {Object} paint CITY_3D.hero.paint */
export function shadeHull(model, { parts, fade }) {
  const hull = [];
  painted(model, parts, (o, rule) => (rule.fade ? shadeOver(o, spanOf([o.geometry]), rule.fade) : hull.push(o)));
  const span = spanOf(hull.map((o) => o.geometry));
  for (const o of hull) shadeOver(o, span, fade);
}

/** @param {THREE.Object3D} body a boat with its own materials  @param {string} css  @param {Object} paint  @param {number} shade hero.look.shade */
export function paintBoat(body, css, { parts }, shade) {
  painted(body, parts, (o, rule) => {
    const { color, scale } = paintOf(rule, css, shade);
    o.material.color.set(color).multiplyScalar(scale);
    o.material.emissive.copy(o.material.color);
  });
}
