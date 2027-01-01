// src/adapters/render-three-city/gates/plasma.js — a portal's plasma: the glowing ring between
// the stone ones and the surface in the opening.
import * as THREE from "three";
import { NOISE } from "./noise.glsl.js";

const OUTPUT = "#include <tonemapping_fragment>\n#include <colorspace_fragment>";

export const createRingMaterial = (octaves) => new THREE.ShaderMaterial({
  name: "plasma_ring",
  defines: { OCTAVES: octaves },
  uniforms: { time: { value: 0 }, glow: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec3 vPos;
    void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float time, glow;
    varying vec3 vPos;
    ${NOISE}
    void main() {
      float flow = fbm(vPos * 3.0 + vec3(time * 0.4, time * 0.7, 0.0));
      float arcs = pow(1.0 - abs(2.0 * fbm(vPos * 5.0 - vec3(0.0, time * 1.1, time * 0.6)) - 1.0), 6.0);
      vec3 colour = mix(vec3(0.01, 0.07, 0.3), vec3(0.06, 0.5, 1.0), flow) + vec3(0.55, 0.85, 1.0) * arcs;
      gl_FragColor = vec4(colour * glow, 1.0);
      ${OUTPUT}
    }`,
});

// open: 0 an empty opening, 1 a full one. The plasma starts at the rim and closes in the middle.
export const createPoolMaterial = (octaves, radius) => new THREE.ShaderMaterial({
  name: "plasma_pool",
  defines: { OCTAVES: octaves },
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  uniforms: { time: { value: 0 }, open: { value: 0 }, surge: { value: 0 }, radius: { value: radius } },
  vertexShader: /* glsl */ `
    uniform float time, open, surge, radius;
    varying vec2 vDisc;
    varying float vPush;
    ${NOISE}
    void main() {
      vDisc = position.zy / radius;
      float r = length(vDisc);
      float calm = 1.0 - smoothstep(0.75, 1.0, r);
      float waves = (fbm(vec3(vDisc * 3.0, time * 0.7)) - 0.47) * 0.16;
      float jet = pow(max(0.0, 1.0 - r * r), 1.6) * (0.7 + 0.6 * fbm(vec3(vDisc * 4.0, time * 2.5)));
      vPush = surge * jet;
      vec3 p = position;
      p.x += waves * calm * open + vPush;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform float time, open;
    varying vec2 vDisc;
    varying float vPush;
    ${NOISE}
    void main() {
      float r = length(vDisc);
      float ragged = (fbm(vec3(vDisc * 5.0, time * 1.5)) - 0.47) * 0.35 * (1.0 - open);
      float front = 1.0 - open * 1.08;
      float mask = smoothstep(front - 0.03, front + 0.12, r + ragged) * smoothstep(0.0, 0.06, open);
      mask = mix(mask, 1.0, smoothstep(0.96, 1.0, open));
      vec2 drift = vec2(fbm(vec3(vDisc * 2.5, time * 0.35)), fbm(vec3(vDisc * 2.5 + 5.0, time * 0.35)));
      float web = pow(1.0 - abs(2.0 * fbm(vec3(vDisc * 3.2 + drift * 1.6, time * 0.5)) - 1.0), 7.0);
      float rings = 0.5 + 0.5 * sin(r * 26.0 - time * 3.0 + drift.x * 9.0);
      float edge = smoothstep(0.72, 1.0, r);
      float burning = (1.0 - smoothstep(0.0, 0.25, r + ragged - front)) * (1.0 - smoothstep(0.9, 1.0, open));
      vec3 colour = mix(vec3(0.004, 0.045, 0.24), vec3(0.015, 0.22, 0.62), drift.y + 0.14 * rings);
      colour += vec3(0.4, 0.75, 0.95) * web * 0.75;
      colour += vec3(0.12, 0.5, 1.0) * edge * 0.5;
      colour += vec3(0.7, 0.9, 1.0) * (burning + min(vPush, 1.0) * 0.7);
      gl_FragColor = vec4(colour, mask * 0.94);
      ${OUTPUT}
    }`,
});
