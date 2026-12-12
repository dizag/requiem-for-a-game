// render-three-city/fx/fx-kit.js — what every effect shares: soft textures drawn once, one flash
// light that is always in the scene (adding lights later would rebuild every material: a stutter),
// the size of a metre on screen for point particles, and Burst: a cloud of point particles moved on
// the CPU (a few hundred at most), each with its own life, speed, size and colour over its life.
// Units: metres and seconds; colours 0xRRGGBB.
import * as THREE from "three";

// a square canvas texture painted once by paint(ctx, px)
function canvasTex(px, paint) {
  const c = document.createElement("canvas"); c.width = c.height = px;
  paint(c.getContext("2d"), px);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// a round fade: stops [[at, alpha], ...] from the middle out
const radial = (stops) => (x, px) => {
  const g = x.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
  for (const [at, a] of stops) g.addColorStop(at, `rgba(255,255,255,${a})`);
  x.fillStyle = g; x.fillRect(0, 0, px, px);
};
// a puff: a few soft blobs, so smoke is not a perfect disc
function puff(x, px) {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 14; i++) {
    const r = px * (0.12 + rnd() * 0.16), a = rnd() * Math.PI * 2, d = rnd() * px * 0.22;
    const cx = px / 2 + Math.cos(a) * d, cy = px / 2 + Math.sin(a) * d, g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, "rgba(255,255,255,0.35)"); g.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = g; x.fillRect(0, 0, px, px);
  }
}

export class FxKit {
  /** @param {THREE.Scene} scene  @param {Object} cfg CITY_3D */
  constructor(scene, cfg) {
    this.scene = scene; this.cfg = cfg;
    /** soft: a glow dot; spark: a hot tight dot; smoke: a lumpy puff; ring: a thin bright circle */
    this.tex = { soft: canvasTex(64, radial([[0, 1], [0.35, 0.6], [1, 0]])),
                 spark: canvasTex(32, radial([[0, 1], [0.2, 0.9], [0.5, 0.2], [1, 0]])),
                 smoke: canvasTex(128, puff),
                 ring: canvasTex(128, radial([[0, 0], [0.78, 0], [0.88, 1], [0.95, 0.4], [1, 0]])) };
    /** pixels per metre at 1 m from the camera (Burst's point sizes); set by frame() */
    this.scale = { value: 600 };
    this.light = new THREE.PointLight(0xffffff, 0, 1, 2); scene.add(this.light);
    this.lit = null; this.kept = new Map();
  }

  /** Something costly made once and shared (e.g. a model baked to break): make() on first ask. */
  keep(key, make) {
    if (!this.kept.has(key)) this.kept.set(key, make());
    return this.kept.get(key);
  }

  /** Each frame: the camera and the surface height in pixels. */
  frame(camera, heightPx) {
    this.camera = camera;
    this.scale.value = heightPx / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }

  /** A short light at (x, y, z): it fades out over seconds; a newer, brighter flash takes the light. */
  flash(x, y, z, color, intensity, rangeM, seconds) {
    if (this.lit && this.lit.left > 0 && this.lit.peak > intensity) return;
    this.light.position.set(x, y, z); this.light.color.set(color); this.light.distance = rangeM;
    this.lit = { peak: intensity, left: seconds, full: seconds };
  }

  /** Moves the flash on (the engine calls it once a frame). */
  step(dt) {
    const l = this.lit;
    if (!l) return;
    l.left = Math.max(0, l.left - dt);
    const t = l.left / l.full;
    this.light.intensity = l.peak * t * t;
    if (l.left === 0) this.lit = null;
  }

  dispose() {
    for (const t of Object.values(this.tex)) t.dispose();
    for (const k of this.kept.values()) k.dispose?.();
    this.kept.clear();
    this.scene.remove(this.light); this.light.dispose?.();
  }
}

const VERT = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor; attribute float aSpin;
uniform float uScale; varying float vAlpha; varying vec3 vColor; varying float vSpin;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(1.0, -mv.z);
  vAlpha = aAlpha; vColor = aColor; vSpin = aSpin;
}`;
const FRAG = `
uniform sampler2D uMap; varying float vAlpha; varying vec3 vColor; varying float vSpin;
void main() {
  vec2 p = gl_PointCoord - 0.5; float c = cos(vSpin), s = sin(vSpin);
  vec2 uv = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5;
  vec4 t = texture2D(uMap, uv);
  gl_FragColor = vec4(vColor * t.rgb, t.a * vAlpha);
  if (gl_FragColor.a < 0.003) discard;
}`;

const lerp = (a, b, t) => a + (b - a) * t;
const pick = ([a, b], r) => lerp(a, b, r);
// a colour over life: [c0, c1, ...] spread evenly over 0..1
function ramp(cols, t, out) {
  const n = cols.length - 1, f = Math.min(n, Math.max(0, t * n)), i = Math.min(n - 1, Math.floor(f)), k = f - i;
  out.lerpColors(cols[i], cols[Math.min(n, i + 1)], n === 0 ? 0 : k);
  return out;
}
// where a particle starts heading: the way each "dir" spreads
const DIRS = {
  sphere: (r, v) => { const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u); return v.set(s * Math.cos(a), u, s * Math.sin(a)); },
  up: (r, v) => { const a = r() * Math.PI * 2, s = r() * 0.5; return v.set(Math.cos(a) * s, 1, Math.sin(a) * s).normalize(); },
  flat: (r, v) => { const a = r() * Math.PI * 2; return v.set(Math.cos(a), (r() - 0.5) * 0.1, Math.sin(a)); },
};

/**
 * A cloud of point particles from one spot. o (metres, seconds):
 *   count; at [x,y,z]; tex "soft"|"spark"|"smoke"|"ring"; additive (glowing) or not (smoke);
 *   life [min,max]; speed [min,max]; dir "sphere"|"up"|"flat"; up: added to the up speed share;
 *   radius: start spread; gravity (m/s², down +); drag (per second: speed × e^-drag·t);
 *   size [start,end]; colors [0xRRGGBB, ...] over life; alpha [start,end]; spin rad/s at most;
 *   delay [min,max] seconds before a particle shows; rnd: () => 0..1 (default Math.random)
 */
export class Burst {
  constructor(kit, o) {
    const n = o.count, r = o.rnd ?? Math.random, v = new THREE.Vector3(), at = o.at;
    this.o = o; this.n = n; this.age = 0;
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3);
    this.life = new Float32Array(n); this.delay = new Float32Array(n); this.spin = new Float32Array(n); this.rot = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      DIRS[o.dir ?? "sphere"](r, v);
      const sp = pick(o.speed, r()), rad = (o.radius ?? 0) * r();
      this.p.set([at[0] + v.x * rad, at[1] + v.y * rad, at[2] + v.z * rad], i * 3);
      this.v.set([v.x * sp, v.y * sp + (o.up ?? 0) * sp, v.z * sp], i * 3);
      this.life[i] = pick(o.life, r()); this.delay[i] = o.delay ? pick(o.delay, r()) : 0;
      this.spin[i] = ((r() * 2 - 1) * (o.spin ?? 0)); this.rot[i] = r() * Math.PI * 2;
    }
    this.cols = o.colors.map((c) => new THREE.Color(c));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    for (const [k, w] of [["aSize", 1], ["aAlpha", 1], ["aColor", 3], ["aSpin", 1]])
      g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * w), w).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uMap: { value: kit.tex[o.tex ?? "soft"] }, uScale: kit.scale } });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false;
    this.kit = kit; kit.scene.add(this.points);
    this.update(0);
  }

  /** @returns {boolean} still alive */
  update(dt) {
    const o = this.o, g = this.points.geometry, A = g.attributes, c = new THREE.Color(), k = Math.exp(-(o.drag ?? 0) * dt);
    this.age += dt;
    let alive = false;
    for (let i = 0; i < this.n; i++) {
      const t = (this.age - this.delay[i]) / this.life[i], j = i * 3;
      if (t < 0 || t >= 1) { A.aAlpha.array[i] = 0; alive ||= t < 0; continue; }
      alive = true;
      this.v[j] *= k; this.v[j + 1] = this.v[j + 1] * k - (o.gravity ?? 0) * dt; this.v[j + 2] *= k;
      this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
      this.rot[i] += this.spin[i] * dt;
      A.aSize.array[i] = lerp(o.size[0], o.size[1], t);
      A.aAlpha.array[i] = lerp(o.alpha?.[0] ?? 1, o.alpha?.[1] ?? 0, t);
      A.aSpin.array[i] = this.rot[i];
      ramp(this.cols, t, c); A.aColor.array.set([c.r, c.g, c.b], j);
    }
    for (const k2 of ["position", "aSize", "aAlpha", "aColor", "aSpin"]) A[k2].needsUpdate = true;
    return alive;
  }

  dispose() { this.kit.scene.remove(this.points); this.points.geometry.dispose(); this.mat.dispose(); }
}
