// render-three-city/maze-streets.js — the maze's streets glow (owner 2026-12-12: the night city's
// neon streets, in the maze): two neon lines side by side down every corridor's middle, where
// the heroes walk, laneShare of a cell apart from it (owner 2026-12-12: like the background's streets), one colour (owner 2026-12-12: the road one colour, the plinths' rims the other). No moving lights (owner 2026-12-12: too many). One plane over the maze, the maze in a small
// texture (a texel a cell: open or not), drawn by a shader, added on (light only, never dark).
// o: CITY_3D.mazeStreets.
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
uniform sampler2D uMaze; uniform vec2 uSize; uniform float uCell; uniform float uLane; uniform vec3 uCol;
uniform vec3 uLook;
varying vec2 vW;
float open(vec2 c) {
  if (c.x < 0.0 || c.y < 0.0 || c.x >= uSize.x || c.y >= uSize.y) return 0.0;
  return step(0.5, texelFetch(uMaze, ivec2(c), 0).r);
}
// one lane: the line at offset s (+-1) across the corridor's middle, run along 'along' (cells,
// -0.5..0.5); 'ahead' the neighbour that way open, 'back' the one behind: the half toward an open
// neighbour is drawn, the middle too when either way is open
vec3 lane(float across, float along, float ahead, float back, vec3 col) {
  float d = abs(abs(across) - uLane) * uCell, on = max(ahead, step(abs(along), uLane * 1.5) * back);
  float glow = (smoothstep(uLook.x, 0.0, d) + uLook.z * exp(-d / uLook.y)) * on;
  return col * glow;
}
void main() {
  vec2 g = vW / uCell + 0.5, c = floor(g), f = fract(g) - 0.5;
  vec3 col = vec3(0.0);
  if (open(c) > 0.5) {
    float sx = f.x < 0.0 ? -1.0 : 1.0, sz = f.y < 0.0 ? -1.0 : 1.0;
    col += lane(f.y, f.x, open(c + vec2(sx, 0.0)), open(c - vec2(sx, 0.0)), uCol);
    col += lane(f.x, f.y, open(c + vec2(0.0, sz)), open(c - vec2(0.0, sz)), uCol);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class MazeStreets {
  /** @param {THREE.Scene} scene  @param {Object} cfg CITY_3D */
  constructor(scene, cfg) { this.scene = scene; this.cfg = cfg; this.mesh = null; this.maze = null; }

  /** (Re)builds for this maze (nothing when it is the same one). */
  build(view) {
    if (view.maze === this.maze) return;
    this.dispose(); this.maze = view.maze;
    const { cols, rows, maze } = view, { cellM, mazeStreets: o } = this.cfg;
    const data = new Uint8Array(cols * rows);
    for (let i = 0; i < data.length; i++) data[i] = maze[i] === 1 ? 0 : 255;
    const tex = new THREE.DataTexture(data, cols, rows, THREE.RedFormat); tex.needsUpdate = true;
    const u = (v) => ({ value: v });
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, fog: true, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uSize: u(new THREE.Vector2(cols, rows)), uCell: u(cellM), uLane: u(o.laneShare),
        uCol: u(new THREE.Color(o.color).multiplyScalar(o.power)),
        uLook: u(new THREE.Vector3(o.lineM, o.glowM, o.glow)) }]) });
    mat.uniforms.uMaze = { value: tex };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(cols * cellM, rows * cellM).rotateX(-Math.PI / 2), mat);
    this.mesh.position.set((cols - 1) * cellM / 2, o.liftM, (rows - 1) * cellM / 2);
    this.mesh.renderOrder = 1;
    this.scene.add(this.mesh);
  }

  dispose() {
    if (!this.mesh) return;
    this.scene.remove(this.mesh); this.mesh.geometry.dispose();
    this.mesh.material.uniforms.uMaze.value.dispose(); this.mesh.material.dispose();
    this.mesh = null; this.maze = null;
  }
}
