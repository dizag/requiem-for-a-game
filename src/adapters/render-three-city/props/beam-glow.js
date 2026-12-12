// render-three-city/props/beam-glow.js — the beacon's column of light as a glow, not a tube (owner
// 2026-12-12: "light from the base, fading little by little, so it does not show as a cylinder"):
// strongest at the foot, gone by fadePow toward the top, and faint where the wall turns away from the
// eye (edgePow), so the column's outline melts and only a soft shaft stays. Added over what is behind.
//   beamGlow(color, cfg) -> THREE.ShaderMaterial; cfg: CITY_3D.props.beacon.beam {fadePow, edgePow}
//   .uniforms.color (THREE.Color), .uniforms.opacity (0..1)
import * as THREE from "three";

const VERT = `
varying float vUp; varying vec3 vN; varying vec3 vEye;
void main() {
  vUp = uv.y;                                   // 0 the foot .. 1 the top (CylinderGeometry's uv)
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal); vEye = normalize(-p.xyz);
  gl_Position = projectionMatrix * p;
}`;
const FRAG = `
uniform vec3 color; uniform float opacity; uniform float fadePow; uniform float edgePow;
varying float vUp; varying vec3 vN; varying vec3 vEye;
void main() {
  float up = pow(clamp(1.0 - vUp, 0.0, 1.0), fadePow);
  float face = pow(abs(dot(normalize(vN), normalize(vEye))), edgePow);
  gl_FragColor = vec4(color, opacity * up * face);
}`;

export function beamGlow(color, cfg) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, opacity: { value: 1 },
                fadePow: { value: cfg.fadePow }, edgePow: { value: cfg.edgePow } },
    vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}
