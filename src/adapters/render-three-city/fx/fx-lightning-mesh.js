// render-three-city/fx/fx-lightning-mesh.js — lightning on screen: every segment of every bolt is a
// thin strip that turns to face the camera (in the vertex shader), all in one mesh (one draw call).
// Across the strip: a thin white-hot core inside a saturated coloured halo, so the bolt reads on
// the bright pastel city. The buffers are made once (maxSeg strips); draw() refills them when the
// bolts re-fork, fade sets how strong they all are this frame.
import * as THREE from "three";

const VERT = `
attribute vec3 aOther; attribute float aSide; attribute float aEnd; attribute float aWidth;
attribute vec3 aColor; attribute float aAlpha;
varying float vSide; varying vec3 vColor; varying float vAlpha;
void main() {
  vec4 p = modelViewMatrix * vec4(position, 1.0), o = modelViewMatrix * vec4(aOther, 1.0);
  vec3 n = cross(o.xyz - p.xyz, p.xyz);
  n /= max(length(n), 1e-5);
  p.xyz += n * aSide * (1.0 - 2.0 * aEnd) * aWidth * 0.5;
  gl_Position = projectionMatrix * p;
  vSide = aSide; vColor = aColor; vAlpha = aAlpha;
}`;
const FRAG = `
uniform float uFade; uniform float uCore; uniform float uHalo; uniform float uDeep;
varying float vSide; varying vec3 vColor; varying float vAlpha;
void main() {
  float a = abs(vSide), core = 1.0 - smoothstep(uCore * 0.5, uCore, a), halo = pow(1.0 - a, 1.1);
  gl_FragColor = vec4(mix(vColor * uDeep, vec3(1.0), core), clamp(core + halo * uHalo, 0.0, 1.0) * vAlpha * uFade);
  if (gl_FragColor.a < 0.004) discard;
  #include <colorspace_fragment>
}`;

// the four corners of one strip: [side, end]
const CORNERS = [[1, 0], [-1, 0], [1, 1], [-1, 1]];

export class LightningMesh {
  /** @param {FxKit} kit  @param {number} maxSeg most segments at once  @param {{core, halo, deep}} look (deep: the halo colour × this, <1 richer) */
  constructor(kit, maxSeg, look) {
    const v = maxSeg * 4, g = new THREE.BufferGeometry(), idx = new Uint32Array(maxSeg * 6);
    for (let s = 0; s < maxSeg; s++) idx.set([0, 1, 2, 2, 1, 3].map((k) => s * 4 + k), s * 6);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    for (const [k, w] of [["position", 3], ["aOther", 3], ["aSide", 1], ["aEnd", 1], ["aWidth", 1], ["aColor", 3], ["aAlpha", 1]])
      g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(v * w), w).setUsage(THREE.DynamicDrawUsage));
    for (let s = 0; s < maxSeg; s++) CORNERS.forEach(([side, end], c) => {
      g.attributes.aSide.array[s * 4 + c] = side; g.attributes.aEnd.array[s * 4 + c] = end;
    });
    g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      uniforms: { uFade: { value: 1 }, uCore: { value: look.core }, uHalo: { value: look.halo }, uDeep: { value: look.deep } } });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 3;
    this.max = maxSeg; this.kit = kit; this.col = new THREE.Color(); kit.scene.add(this.mesh);
  }

  /** How strong all the bolts are now (0..1). */
  set fade(a) { this.mat.uniforms.uFade.value = a; }

  /**
   * Refill with new bolts: [{ pts, w, k, color }] (forkTree's lines, color 0xRRGGBB). widthM: the
   * main line's width; each line tapers to taper × its width at its far end.
   */
  draw(lines, widthM, taper) {
    const A = this.mesh.geometry.attributes;
    let s = 0;
    for (const l of lines) {
      this.col.set(l.color);
      const n = l.pts.length - 1;
      for (let i = 0; i < n && s < this.max; i++, s++) {
        const p = l.pts[i], q = l.pts[i + 1], w0 = widthM * l.w * (1 - (1 - taper) * (i / n)), w1 = widthM * l.w * (1 - (1 - taper) * ((i + 1) / n));
        for (let c = 0; c < 4; c++) {
          const v = s * 4 + c, end = CORNERS[c][1], me = end ? q : p, other = end ? p : q;
          A.position.array.set(me, v * 3); A.aOther.array.set(other, v * 3);
          A.aWidth.array[v] = end ? w1 : w0; A.aAlpha.array[v] = l.k;
          A.aColor.array.set([this.col.r, this.col.g, this.col.b], v * 3);
        }
      }
    }
    for (const k of ["position", "aOther", "aWidth", "aAlpha", "aColor"]) A[k].needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, s * 6);
  }

  dispose() { this.kit.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}
