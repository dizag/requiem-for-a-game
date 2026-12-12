// render-three-city/plinth-glow.js — a soft neon glow on the ground round plinths (owner
// 2026-12-12: "some glow if there's a way"): one flat square a plinth, glowM wider each side, its
// light fading away from the plinth's edge; added on (light only), never written to depth.
// g: a plinth spec's neon.glow { m, power }.
import * as THREE from "three";

const VERT = `
#include <fog_pars_vertex>
attribute vec2 aHalf;
varying vec2 vP; varying vec2 vHalf;
uniform float uGlow;
void main() {
  vHalf = aHalf; vP = position.xz * (aHalf + 3.0 * uGlow);
  vec4 w = modelMatrix * instanceMatrix * vec4(vP.x, 0.0, vP.y, 1.0);
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = `
#include <fog_pars_fragment>
uniform vec3 uCol; uniform float uGlow;
varying vec2 vP; varying vec2 vHalf;
void main() {
  vec2 q = abs(vP) - vHalf;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  gl_FragColor = vec4(uCol * exp(-max(d, 0.0) / uGlow) * step(0.0, d), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** @param {{x, z, hx, hz}[]} items plinth centres and half sizes (with the rim)  @param {{color, glow:{m, power, liftM}}} n */
export function plinthGlow(items, n) {
  const g = n.glow, geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  geo.setAttribute("aHalf", new THREE.InstancedBufferAttribute(new Float32Array(items.flatMap((i) => [i.hx, i.hz])), 2));
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, fog: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uCol: { value: new THREE.Color(n.color).multiplyScalar(g.power) }, uGlow: { value: g.m } }]) });
  const mesh = new THREE.InstancedMesh(geo, mat, items.length), m = new THREE.Matrix4();
  items.forEach((i, k) => mesh.setMatrixAt(k, m.makeTranslation(i.x, g.liftM, i.z)));
  mesh.renderOrder = 1; mesh.frustumCulled = false;
  return mesh;
}
