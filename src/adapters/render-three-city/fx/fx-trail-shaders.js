// render-three-city/fx/fx-trail-shaders.js — the trail's shaders and its blend. Colours are written
// as they should show (no tone mapping: ACES would wash a white-hot glow out to grey). The blend is
// "premultiplied": colour adds light, and alpha × occlude hides what is behind, so a ribbon is a
// saturated body over the bright pastel city (it does not vanish into it) with a glowing white core.
import * as THREE from "three";

/** Blend settings for every trail material: colour + background × (1 − alpha). */
export const GLOW_BLEND = { transparent: true, depthWrite: false, blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };

/** 0xRRGGBB -> Vector3 of 0..1 as written (not converted to linear). */
export const rgb = (hex) => new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);

export const RIBBON_VERT = `
attribute float aT; attribute float aV; attribute float aA;
varying float vT; varying float vV; varying float vA;
void main() { vT = aT; vV = aV; vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// hot -> mid by midAt, then -> cold at the tail; across: a soft body and a thin bright core;
// uPulse (amount, bands, speed): bright bands running down the plasma
export const RIBBON_FRAG = `
uniform vec3 uHot; uniform vec3 uMid; uniform vec3 uCold;
uniform float uMidAt; uniform float uCore; uniform float uBody; uniform float uFall; uniform float uOcclude;
uniform float uTime; uniform vec3 uPulse;
varying float vT; varying float vV; varying float vA;
void main() {
  float t = vT, v = abs(vV);
  vec3 c = t < uMidAt ? mix(uHot, uMid, t / uMidAt) : mix(uMid, uCold, (t - uMidAt) / (1.0 - uMidAt));
  c = mix(c, uCold, v * v * 0.6);   // a deeper colour toward the edges
  float body = 1.0 - smoothstep(0.35, 1.0, v);
  float core = exp(-v * v / (uCore * uCore)) * (1.0 - 0.6 * t);
  float pulse = 1.0 - uPulse.x * (0.5 + 0.5 * sin(t * uPulse.y - uTime * uPulse.z));
  float a = clamp((body * uBody * pulse + core) * pow(1.0 - t, uFall) * vA, 0.0, 1.0);
  vec3 col = mix(c, vec3(1.0), clamp(core * 0.85, 0.0, 1.0));
  if (a < 0.004) discard;
  gl_FragColor = vec4(col * a, a * uOcclude);
}`;

export const POINT_VERT = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
uniform float uScale; varying float vAlpha; varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(1.0, -mv.z);
  vAlpha = aAlpha; vColor = aColor;
}`;

// a soft dot in its colour, white in the very middle
export const POINT_FRAG = `
uniform sampler2D uMap; uniform float uOcclude; varying float vAlpha; varying vec3 vColor;
void main() {
  float m = texture2D(uMap, gl_PointCoord).a, a = m * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(mix(vColor, vec3(1.0), m * m * m) * a, a * uOcclude);
}`;
