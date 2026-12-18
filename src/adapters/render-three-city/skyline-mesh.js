// render-three-city/skyline-mesh.js — the night city's towers (skyline-layout.js; those in the maze too,
// quarter-towers.js, standing at their own y) in one draw call: a
// unit box per tower, drawn by a shader that needs no light: a dark glass body, a grid of windows
// (some lit: cool white, warm, or the tower's neon), neon lines up its corners, round its top and
// round its roof, and now and then a neon band across a floor. Fogged like the rest of the scene.
// o: CITY_3D.skyline.
import * as THREE from "three";

const VERT = `
#include <fog_pars_vertex>
attribute vec3 aSize; attribute vec3 aNeon; attribute float aSeed;
varying vec3 vL; varying vec3 vN; varying vec3 vSize; varying vec3 vNeon; varying float vSeed;
void main() {
  vL = position; vN = normal; vSize = aSize; vNeon = aNeon; vSeed = aSeed;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = `
#include <fog_pars_fragment>
uniform vec3 uBody; uniform float uTint; uniform vec3 uCool; uniform vec3 uWarm; uniform float uLit; uniform vec2 uWinM; uniform vec3 uPane; uniform vec2 uTone;
uniform float uEdgeM; uniform vec3 uRoof; uniform vec3 uRoofC; uniform vec3 uRoofG; uniform float uNeon; uniform float uBand;
varying vec3 vL; varying vec3 vN; varying vec3 vSize; varying vec3 vNeon; varying float vSeed;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float line(float d, float w) { return smoothstep(w, 0.0, d); }
void main() {
  vec3 m = vL * vSize, col = uBody + vNeon * uTint;
  if (vN.y > 0.5) {
    col = uRoofC;
    float rim = min(vSize.x * 0.5 - abs(m.x), vSize.z * 0.5 - abs(m.z));
    vec2 pc = floor(m.xz / uRoof.y);
    float panel = step(1.0 - uRoof.z, hash(pc + vSeed * 53.0)) * step(uRoof.x, rim) * step(0.25, fract(m.x / uRoof.y)) * step(0.25, fract(m.z / uRoof.y));
    col += vNeon * uNeon * max(uRoofG.z * line(rim, uEdgeM), uRoofG.x * line(abs(rim - uRoof.x), uEdgeM * 0.6)) + mix(uCool, vNeon, 0.5) * panel * uRoofG.y;
  } else {
    bool sx = abs(vN.x) > 0.5;
    float u = sx ? m.z : m.x, side = sx ? vSize.z : vSize.x;
    vec2 g = vec2(u / uWinM.x, m.y / uWinM.y), c = floor(g), f = fract(g);
    float win = step(uPane.x, f.x) * step(f.x, 1.0 - uPane.x) * step(uPane.y, f.y) * step(f.y, 1.0 - uPane.y * 0.6);
    float r = hash(c + vSeed * 91.0 + vN.xz * 13.0);
    // one tone a tower (cool or warm, toward its neon by uTone.x), each window off it by at most uTone.y
    vec3 wc = mix(fract(vSeed * 7.31) > 0.5 ? uCool : uWarm, vNeon, uTone.x);
    col += wc * win * step(1.0 - uLit, r) * uPane.z * (1.0 - uTone.y * hash(c * 1.7));
    float edge = max(line(side * 0.5 - abs(u), uEdgeM), line(vSize.y - m.y, uEdgeM * 1.6));
    float bandRow = floor(m.y / (uWinM.y * 5.0));
    float band = step(1.0 - uBand, hash(vec2(bandRow, vSeed * 37.0))) * line(abs(fract(m.y / (uWinM.y * 5.0)) - 0.02) * uWinM.y * 5.0, uEdgeM * 0.7);
    col += vNeon * uNeon * max(edge, band);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class SkylineTowers {
  /** @param {THREE.Scene} scene  @param {Object[]} towers skylineLayout's  @param {Object} o CITY_3D.skyline */
  constructor(scene, towers, o) {
    const n = Math.max(1, towers.length), g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const size = new Float32Array(n * 3), neon = new Float32Array(n * 3), seed = new Float32Array(n), c = new THREE.Color();
    const u = (v) => ({ value: v }), w = o.windows;
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uBody: u(new THREE.Color(o.body)), uTint: u(o.tint), uCool: u(new THREE.Color(w.cool)), uWarm: u(new THREE.Color(w.warm)),
        uLit: u(w.lit), uWinM: u(new THREE.Vector2(w.widthM, w.floorM)), uPane: u(new THREE.Vector3(...w.frame, w.power)), uTone: u(new THREE.Vector2(w.neonMix, w.spread)), uEdgeM: u(o.edgeM), uNeon: u(o.neonPower), uBand: u(o.bandShare), uRoof: u(new THREE.Vector3(o.roof.insetM, o.roof.panelM, o.roof.lit)), uRoofC: u(new THREE.Color(o.roof.color)), uRoofG: u(new THREE.Vector3(o.roof.innerGlow, o.roof.panelGlow, o.roof.rimGlow)) }]) });
    this.mesh = new THREE.InstancedMesh(g, this.mat, n);
    const M = new THREE.Matrix4();
    towers.forEach((t, i) => {
      this.mesh.setMatrixAt(i, M.makeScale(t.w, t.h, t.d).setPosition(t.x, t.y ?? o.baseM, t.z));
      size.set([t.w, t.h, t.d], i * 3); neon.set(c.set(t.neon).toArray(), i * 3); seed[i] = t.seed;
    });
    this.mesh.count = towers.length;
    g.setAttribute("aSize", new THREE.InstancedBufferAttribute(size, 3));
    g.setAttribute("aNeon", new THREE.InstancedBufferAttribute(neon, 3));
    g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 1));
    this.mesh.computeBoundingSphere();   // its towers' sphere (the shader only places the box): off camera, not drawn
    this.scene = scene; scene.add(this.mesh);
  }

  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}
