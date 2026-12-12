// render-three-city/fx/fx-trail-ribbon.js — one mesh, one draw call: the two engine ribbons and the
// speed streaks, all camera-facing strips (fx-trail-strip.js) in buffers made once and rewritten
// every frame. o: CITY_3D.fx.trail.
import * as THREE from "three";
import { stripBuffers, stripIndex, writeRibbon, writeStreak } from "./fx-trail-strip.js";
import { GLOW_BLEND, rgb, RIBBON_VERT, RIBBON_FRAG } from "./fx-trail-shaders.js";

export class TrailRibbons {
  constructor(kit, o) {
    const cap = o.points, ns = o.streaks.count;
    this.o = o; this.kit = kit; this.cap = cap;
    this.b = stripBuffers(cap * 4 + ns * 6);
    this.tmp = new Float32Array(cap * 3); this.s = { x: 0, y: 0, z: 0, rx: 0, rz: 0, age: 0 };
    const g = new THREE.BufferGeometry(), dyn = (arr, w) => new THREE.BufferAttribute(arr, w).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("position", dyn(this.b.pos, 3));
    g.setAttribute("aT", dyn(this.b.t, 1)); g.setAttribute("aV", dyn(this.b.v, 1)); g.setAttribute("aA", dyn(this.b.a, 1));
    g.setIndex(stripIndex([cap, cap, ...Array(ns).fill(3)]));
    const c = o.colors;
    this.mat = new THREE.ShaderMaterial({ vertexShader: RIBBON_VERT, fragmentShader: RIBBON_FRAG, ...GLOW_BLEND,
      side: THREE.DoubleSide,
      uniforms: { uHot: { value: rgb(c.hot) }, uMid: { value: rgb(c.mid) }, uCold: { value: rgb(c.cold) },
                  uMidAt: { value: o.midAt }, uCore: { value: o.core }, uBody: { value: o.bodyAlpha },
                  uFall: { value: o.fall }, uOcclude: { value: o.occlude },
                  uTime: { value: 0 }, uPulse: { value: new THREE.Vector3(...o.pulse) } } });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2;
    kit.scene.add(this.mesh);
  }

  /** Rewrites the strips: the path's two engines (fade 0..1) and the live streaks; eye: the camera position. */
  draw(path, streaks, eye, fade) {
    this.mat.uniforms.uTime.value = path.now;
    const { b, cap, o } = this;
    writeRibbon(b, 0, cap, path, -o.engineM, eye, o, fade, this.tmp, this.s);
    writeRibbon(b, cap * 2, cap, path, o.engineM, eye, o, fade, this.tmp, this.s);
    let v = cap * 4;
    for (const k of streaks.list) { writeStreak(b, v, k, eye, o.streaks.widthM, o.streaks.t); v += 6; }
    const A = this.mesh.geometry.attributes;
    for (const k of ["position", "aT", "aV", "aA"]) A[k].needsUpdate = true;
  }

  dispose() { this.kit.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}
