// render-three-city/fx/fx-shock-ring.js — the shockwave ring: one square drawn by a shader, not a
// flat disc. A thin bright leading edge that wobbles (noise along the circle), a darker band just
// behind it (like air bending light), then a streaky glow trailing back to the middle and fading.
// Lies flat on the ground, or (face: true) turns to the camera every frame (a sphere pulse in the air).
import * as THREE from "three";

const VERT = `
uniform float uSize; varying vec2 vP;
void main() { vP = (uv - 0.5) * uSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `
uniform float uR; uniform float uEdge; uniform float uTrail; uniform float uNoise; uniform float uTime;
uniform float uSeed; uniform float uAlpha; uniform float uGlowA; uniform vec3 uEdgeCol; uniform vec3 uGlowCol;
varying vec2 vP;
void main() {
  float d = length(vP), ang = atan(vP.y, vP.x);
  float n = sin(ang * 7.0 + uTime * 9.0 + uSeed) * 0.5 + sin(ang * 13.0 - uTime * 14.0 + uSeed * 2.1) * 0.3
          + sin(ang * 31.0 + uTime * 23.0 + uSeed * 3.7) * 0.2;
  float e = d - (uR + n * uNoise);
  float edge = exp(-e * e / (uEdge * uEdge));
  float bend = exp(-pow((e + uEdge * 2.6) / (uEdge * 1.2), 2.0));
  float streak = 0.55 + 0.45 * sin(ang * 47.0 + uSeed * 5.0 + n * 4.0);
  float trail = e < 0.0 ? exp(e / uTrail) * smoothstep(0.0, uR * 0.5 + 1.0, d) : 0.0;
  vec3 col = mix(uGlowCol, uEdgeCol, edge);
  col = mix(col, uGlowCol * 0.45, bend * (1.0 - edge));
  float a = edge + bend * 0.3 + trail * uGlowA * streak;
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0) * uAlpha);
  if (gl_FragColor.a < 0.004) discard;
  #include <colorspace_fragment>
}`;

export class ShockRing {
  /**
   * @param {FxKit} kit  @param {number[]} at [x, y, z]
   * @param {Object} o { maxM (widest radius), edgeM, trailM, noiseM, glowA, edge, glow (0xRRGGBB), face }
   */
  constructor(kit, at, o) {
    const size = (o.maxM + o.trailM * 0.2 + o.noiseM * 2 + o.edgeM * 4) * 2, g = new THREE.PlaneGeometry(size, size);
    if (!o.face) g.rotateX(-Math.PI / 2);
    const u = (v) => ({ value: v });
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uSize: u(size), uR: u(0), uEdge: u(o.edgeM), uTrail: u(o.trailM), uNoise: u(o.noiseM), uTime: u(0),
                  uSeed: u(Math.random() * 100), uAlpha: u(0), uGlowA: u(o.glowA),
                  uEdgeCol: u(new THREE.Color(o.edge)), uGlowCol: u(new THREE.Color(o.glow)) } });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.position.set(...at); this.mesh.renderOrder = 2;
    this.face = !!o.face; this.kit = kit; kit.scene.add(this.mesh);
  }

  /** This frame: radius (m), strength 0..1, time (s, moves the wobble). */
  set(radiusM, alpha, timeS) {
    const U = this.mat.uniforms;
    U.uR.value = radiusM; U.uAlpha.value = alpha; U.uTime.value = timeS;
    this.mesh.visible = alpha > 0.002;
    if (this.face && this.kit.camera) this.mesh.quaternion.copy(this.kit.camera.quaternion);
  }

  dispose() { this.kit.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}
