// render-three-city/ghost-paint.js — the ghost model's colour map in each ghost's colour: its accent
// parts (palette-math.js accentShare) repainted, the rest kept. One map per colour, made once and kept
// (four ghosts, the frightened blue and its blink: a handful).
import * as THREE from "three";
import { accentShare, retint } from "./palette-math.js";

export class GhostPaint {
  /** @param {THREE.Texture} base the model's colour map  @param {Object} accent CITY_3D.ghost.model.accent */
  constructor(base, accent) {
    this.base = base; this.accent = accent; this.made = new Map(); this.px = null;
  }

  /** The map in colour c (0xRRGGBB or a CSS colour). */
  map(c) {
    const tint = new THREE.Color(c).getHex();
    if (!this.made.has(tint)) this.made.set(tint, this.#paint(tint));
    return this.made.get(tint);
  }

  // the base's pixels read once; the accent ones repainted into a canvas of their own
  #paint(tint) {
    const img = this.base.image, w = img.width, h = img.height;
    if (!this.px) {
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
      const g = cv.getContext("2d"); g.drawImage(img, 0, 0);
      this.px = g.getImageData(0, 0, w, h).data;
      this.mask = new Float32Array(w * h);
      for (let i = 0, d = this.px; i < this.mask.length; i++) this.mask[i] = accentShare(d[4 * i], d[4 * i + 1], d[4 * i + 2], this.accent);
    }
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const g = cv.getContext("2d"), out = g.createImageData(w, h), d = out.data;
    d.set(this.px);
    for (let i = 0; i < this.mask.length; i++) if (this.mask[i] > 0) [d[4 * i], d[4 * i + 1], d[4 * i + 2]] = retint(d[4 * i], d[4 * i + 1], d[4 * i + 2], tint, this.mask[i]);
    g.putImageData(out, 0, 0);
    const t = new THREE.CanvasTexture(cv);
    t.flipY = this.base.flipY; t.colorSpace = this.base.colorSpace; t.wrapS = this.base.wrapS; t.wrapT = this.base.wrapT;
    t.anisotropy = this.base.anisotropy;
    return t;
  }

  dispose() { for (const t of this.made.values()) t.dispose(); this.made.clear(); }
}
