// render-three-city/fx/fx-blast-streaks.js — hot sparks drawn as short glowing lines along their
// speed (a point cannot stretch): each flies out from a spot, arcs down under gravity, slows with
// drag, cools from white to red and fades. Additive, so the colour is the brightness (black = gone).
// o: count, life [min,max] s, speed [min,max] m/s, up (extra up share), drag /s, gravity m/s²,
// tailSec (the line is the last tailSec of flight), colors [0xRRGGBB, ...] over life, floorY, order (three's renderOrder).
import * as THREE from "three";

const pick = ([a, b], r) => a + (b - a) * r;

export class Streaks {
  constructor(kit, o, spots) {
    const n = o.count, r = o.rnd ?? Math.random;
    this.kit = kit; this.o = o; this.n = n; this.age = 0;
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3);
    this.life = new Float32Array(n); this.delay = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = spots[i % spots.length], u = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - u * u), sp = pick(o.speed, r());
      this.p.set([s.x, s.y, s.z], i * 3);
      this.v.set([q * Math.cos(a) * sp, (Math.abs(u) + (o.up ?? 0)) * sp, q * Math.sin(a) * sp], i * 3);
      this.life[i] = pick(o.life, r()); this.delay[i] = s.delay + (o.delay ? pick(o.delay, r()) : 0);
    }
    this.cols = o.colors.map((c) => new THREE.Color(c)); this.c = new THREE.Color();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 6), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 6), 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.lines = new THREE.LineSegments(g, this.mat); this.lines.frustumCulled = false; this.lines.renderOrder = o.order ?? 0;
    kit.scene.add(this.lines); this.update(0);
  }

  // the colour at share t of the life into this.c
  #ramp(t) {
    const cs = this.cols, m = cs.length - 1, f = Math.min(m, t * m), i = Math.min(m - 1, Math.floor(f));
    return this.c.lerpColors(cs[i], cs[i + 1], f - i);
  }

  /** @returns {boolean} still alive */
  update(dt) {
    const o = this.o, A = this.lines.geometry.attributes, pos = A.position.array, col = A.color.array;
    const k = Math.exp(-(o.drag ?? 0) * dt), floor = o.floorY ?? -Infinity;
    this.age += dt;
    let alive = false;
    for (let i = 0; i < this.n; i++) {
      const t = (this.age - this.delay[i]) / this.life[i], j = i * 3, w = i * 6;
      if (t < 0 || t >= 1) { col.fill(0, w, w + 6); alive ||= t < 0; continue; }
      alive = true;
      const v = this.v, p = this.p;
      v[j] *= k; v[j + 1] = v[j + 1] * k - o.gravity * dt; v[j + 2] *= k;
      p[j] += v[j] * dt; p[j + 1] = Math.max(floor, p[j + 1] + v[j + 1] * dt); p[j + 2] += v[j + 2] * dt;
      for (let a = 0; a < 3; a++) { pos[w + a] = p[j + a]; pos[w + 3 + a] = p[j + a] - v[j + a] * o.tailSec; }
      const c = this.#ramp(t), f = 1 - t * t;
      col[w] = c.r * f; col[w + 1] = c.g * f; col[w + 2] = c.b * f;
      col[w + 3] = c.r * f * 0.25; col[w + 4] = c.g * f * 0.25; col[w + 5] = c.b * f * 0.25;
    }
    A.position.needsUpdate = A.color.needsUpdate = true;
    return alive;
  }

  dispose() { this.kit.scene.remove(this.lines); this.lines.geometry.dispose(); this.mat.dispose(); }
}
