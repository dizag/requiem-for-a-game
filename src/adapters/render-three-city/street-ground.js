// render-three-city/street-ground.js — the night city's ground when o.streets is set (the buildings
// look): dark, its streets (the layout's grid,
// skyline-layout.js) glowing neon (each line pink or cyan), with car lights running along them. One
// big plane just under the city's water, fogged like the rest. o: CITY_3D.skyline.
import * as THREE from "three";

const VERT = `
#include <fog_pars_vertex>
varying vec2 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xz;
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = `
#include <fog_pars_fragment>
uniform vec3 uBody; uniform vec3 uA; uniform vec3 uB; uniform vec2 uO; uniform float uPitch; uniform float uHalf;
uniform float uGlowM; uniform float uPower; uniform float uTime; uniform float uCarM; uniform float uCarMps;
varying vec2 vW;
float hash(float p) { return fract(sin(p * 127.1) * 43758.5453); }
vec3 street(float along, float across, float id) {
  float d = abs(across) - uHalf, glow = exp(-max(d, 0.0) / uGlowM) * step(d, uGlowM * 4.0);
  float lane = step(abs(across), uHalf) * 0.35;
  float car = step(0.82, fract((along * sign(hash(id + 3.0) - 0.5) + uTime * uCarMps) / uCarM + hash(id)));
  return mix(uA, uB, step(0.5, hash(id))) * (glow * uPower * (0.4 + 0.6 * step(abs(d), uGlowM * 0.6)) + lane * car * 2.5);
}
void main() {
  vec2 p = (vW - uO) / uPitch + 0.5, c = floor(p), f = (fract(p) - 0.5) * uPitch;
  vec3 col = uBody + street(vW.y, (abs(f.x) - uPitch * 0.5), c.x * 7.0) + street(vW.x, (abs(f.y) - uPitch * 0.5), c.y * 13.0 + 1000.0);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class StreetGround {
  /** @param {THREE.Scene} scene  @param {{ox, oz, pitch}} grid  @param {number} sizeM  @param {Object} o CITY_3D.skyline */
  constructor(scene, grid, sizeM, o) {
    const u = (v) => ({ value: v }), s = o.streets;
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uBody: u(new THREE.Color(o.ground)), uA: u(new THREE.Color(s.colors[0])), uB: u(new THREE.Color(s.colors[1])),
        uO: u(new THREE.Vector2(grid.ox, grid.oz)), uPitch: u(grid.pitch), uHalf: u(o.streetM / 2 - s.edgeM),
        uGlowM: u(s.glowM), uPower: u(s.power), uTime: u(0), uCarM: u(s.carM), uCarMps: u(s.carMps) }]) });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(sizeM, sizeM).rotateX(-Math.PI / 2), this.mat);
    this.mesh.position.set(grid.ox, o.baseM, grid.oz);
    this.scene = scene; scene.add(this.mesh);
  }

  step(dt) { this.mat.uniforms.uTime.value += dt; }

  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}
