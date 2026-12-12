// render-three-city/fx/fx-trail-sparks.js — one Points draw call: the hot glow at the two nozzles
// (points 0 and 1, flickering) and a pool of plasma sparks shed from them into the trail: each keeps
// a share of the boat's speed, slows (drag) and cools hot -> mid -> cold as it dies.
// o: CITY_3D.fx.trail (o.glow, o.sparks, o.colors).
import * as THREE from "three";
import { GLOW_BLEND, rgb, POINT_VERT, POINT_FRAG } from "./fx-trail-shaders.js";

const GLOWS = 2;
const pick = (r2, u) => r2[0] + (r2[1] - r2[0]) * u;

export class TrailSparks {
  constructor(kit, o) {
    const n = GLOWS + o.sparks.count;
    this.o = o; this.kit = kit; this.n = n; this.due = 0; this.next = 0; this.clock = 0;
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3);
    this.age = new Float32Array(n).fill(1); this.life = new Float32Array(n).fill(1);
    this.size = new Float32Array(n); this.alpha = new Float32Array(n); this.col = new Float32Array(n * 3);
    this.ramp = [rgb(o.colors.hot), rgb(o.colors.mid), rgb(o.colors.cold)];
    const g = new THREE.BufferGeometry(), dyn = (arr, w) => new THREE.BufferAttribute(arr, w).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("position", dyn(this.p, 3)); g.setAttribute("aSize", dyn(this.size, 1));
    g.setAttribute("aAlpha", dyn(this.alpha, 1)); g.setAttribute("aColor", dyn(this.col, 3));
    this.mat = new THREE.ShaderMaterial({ vertexShader: POINT_VERT, fragmentShader: POINT_FRAG, ...GLOW_BLEND,
      uniforms: { uMap: { value: kit.tex.soft }, uScale: kit.scale, uOcclude: { value: o.occlude } } });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 3;
    kit.scene.add(this.points);
  }

  /**
   * One frame. noz: [lx, ly, lz, rx, ry, rz] the nozzles; m: the boat (null: no new sparks);
   * fade: 0..1 the glows; rnd: () => 0..1.
   */
  step(dt, m, noz, fade, rnd) {
    const o = this.o, s = o.sparks;
    this.clock += dt;
    for (let i = 0; i < GLOWS; i++) {
      for (let k = 0; k < 3; k++) this.p[i * 3 + k] = noz[i * 3 + k];
      const flick = 1 - o.glow.flicker * (0.5 + 0.5 * Math.sin(this.clock * 53 + i * 2.1) * Math.sin(this.clock * 31 + i));
      this.size[i] = o.glow.sizeM * flick; this.alpha[i] = o.glow.alpha * fade * flick;
      this.#color(i, 0);
    }
    this.due = m ? this.due + dt * s.perS : 0;
    const keep = Math.exp(-s.drag * dt);
    for (let i = GLOWS; i < this.n; i++) {
      if (this.age[i] >= this.life[i] && this.due >= 1) { this.due--; this.#spawn(i, m, noz, rnd); }
      const t = (this.age[i] += dt) / this.life[i], j = i * 3;
      if (t >= 1) { this.alpha[i] = 0; continue; }
      for (let k = 0; k < 3; k++) { this.v[j + k] *= keep; this.p[j + k] += this.v[j + k] * dt; }
      this.size[i] = pick(s.sizeM, t); this.alpha[i] = s.alpha * (1 - t);
      this.#color(i, t);
    }
    this.due = Math.min(this.due, 2);
    for (const k of ["position", "aSize", "aAlpha", "aColor"]) this.points.geometry.attributes[k].needsUpdate = true;
  }

  // a spark at one nozzle (taking turns), keeping a share of the boat's speed plus a random kick
  #spawn(i, m, noz, rnd) {
    const s = this.o.sparks, j = i * 3, at = (this.next ^= 1) * 3, kick = pick(s.speed, rnd());
    for (let k = 0; k < 3; k++) this.p[j + k] = noz[at + k] + (rnd() - 0.5) * s.jitterM;
    const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    this.v[j] = m.vx * s.keep + r * Math.cos(a) * kick;
    this.v[j + 1] = u * kick * 0.5;
    this.v[j + 2] = m.vz * s.keep + r * Math.sin(a) * kick;
    this.age[i] = 0; this.life[i] = pick(s.lifeS, rnd());
  }

  // the colour at t (0..1): hot -> mid -> cold
  #color(i, t) {
    const lo = t < 0.5 ? 0 : 1, a = this.ramp[lo], b = this.ramp[lo + 1], k = t * 2 - lo;
    this.col[i * 3] = a.x + (b.x - a.x) * k; this.col[i * 3 + 1] = a.y + (b.y - a.y) * k; this.col[i * 3 + 2] = a.z + (b.z - a.z) * k;
  }

  /** @returns {boolean} a spark still showing */
  busy() { for (let i = GLOWS; i < this.n; i++) if (this.age[i] < this.life[i]) return true; return false; }

  dispose() { this.kit.scene.remove(this.points); this.points.geometry.dispose(); this.mat.dispose(); }
}
