// render-three-city/ground-decal.js — the 2D game's flat drawings on the city's streets: one
// see-through sheet laid just over the canal, painted each few frames by the very same 2D code
// (render-canvas2d/draw.js and every plugin's draw2d — shared, not copied), in the same cell units
// (a cell centre at cell * CELL). What lies on it, bottom to top:
//   the floor piles (artifacts) · each plugin's draw2d (towers and flags, bombs and flames, the
//   parcel) · the siege towers (owned) · the delivery door · the shield halos · the jump arcs
// (the rings under the boats move with them every frame: hero-rings.js)
// The buildings stand on the walls, so they hide whatever the sheet has there.
import * as THREE from "three";
import { CELL, pluginTheme as themeForPlugins, drawPlugins, drawTowers, drawPiles,
         drawHalos, createArcs } from "../render-canvas2d/draw.js";
import { guideCell, drawDoor } from "../render-canvas2d/guide.js";

export class GroundDecal {
  /**
   * @param {THREE.Scene} scene  @param {Object} cfg  CITY_3D (cellM, decal)
   * @param {Object} o  the renderer's options (views, sprites, seatTint, ownerTint, goal, portal, assets)
   * @param {Object} T  the 2D theme (draw.js themeOf)
   */
  constructor(scene, cfg, o, T) {
    this.scene = scene; this.cfg = cfg; this.o = o; this.T = T;
    this.tint = (i) => (o.seatTint ? o.seatTint(i) : null);
    // standing: the flags and the bombs are not painted flat here, they stand up (props/props-3d.js)
    this.theme = Object.freeze({ ...themeForPlugins(T, { seat: this.tint, owner: () => (o.ownerTint ? o.ownerTint() : null) }), standing: true });
    this.G = o.goal ? o.assets.get("guide") : null;
    this.arcs = createArcs(T);
    this.size = null; this.mesh = null; this.since = Infinity;
  }

  /** A sheet for a maze of cols x rows (a new size: a new sheet). */
  #sheet(cols, rows) {
    if (this.size === `${cols}x${rows}`) return;
    this.#drop();
    const { cellM, decal } = this.cfg, px = decal.pxPerCell;
    this.canvas = document.createElement("canvas");
    this.canvas.width = cols * px; this.canvas.height = rows * px;
    this.ctx = this.canvas.getContext("2d");
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = decal.anisotropy;
    const mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, toneMapped: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(cols * cellM, rows * cellM), mat);
    this.mesh.rotation.x = -Math.PI / 2;           // the canvas's top (row 0) to the north (-z)
    this.mesh.position.set((cols - 1) * cellM / 2, decal.liftM, (rows - 1) * cellM / 2);
    this.mesh.renderOrder = 1;
    this.scene.add(this.mesh);
    this.size = `${cols}x${rows}`;
  }

  #drop() {
    if (!this.mesh) return;
    this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.tex.dispose();
    this.mesh = null; this.size = null;
  }

  /**
   * @param {Object} v the View  @param {number} dt seconds since the last frame
   * @param {(i:number)=>({x:number,y:number}|null)} at  where a hero is drawn (cells; a jump in flight too)
   */
  update(v, dt, at) {
    this.#sheet(v.cols, v.rows);
    this.since += dt * 1000;
    if (this.since < this.cfg.decal.everyMs) return;
    this.since = 0;
    const ctx = this.ctx, k = this.cfg.decal.pxPerCell / CELL;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(k, 0, 0, k, CELL * k / 2, CELL * k / 2);     // cell centres at (x + ½) cells
    LAYERS.forEach((layer) => layer(this, ctx, v, at));
    this.tex.needsUpdate = true;
  }

  dispose() { this.#drop(); }
}

const all = () => true;
const artOf = (v) => (v.plugins && v.plugins.artifacts) || null;

// the sheet's layers, bottom to top (the 2D canvas's world-space order)
const LAYERS = [
  (d, ctx, v) => drawPiles(ctx, d.T, artOf(v), d.o.sprites, all),
  (d, ctx, v) => drawPlugins(ctx, d.o.views || {}, d.theme, v),
  (d, ctx, v) => { if (v.siege) drawTowers(ctx, d.T, v, v.siege.towers, all, d.tint, false); },
  (d, ctx, v) => {
    const dc = d.G && guideCell(v, d.o.goal(), d.o.portal);
    if (dc) drawDoor(ctx, d.G, dc, v.simMs, CELL);
  },
  (d, ctx, v, at) => drawHalos(ctx, d.T, artOf(v), (i) => { const p = at(i); return p ? [p.x * CELL, p.y * CELL] : null; }),
  (d, ctx, v) => d.arcs(ctx, artOf(v)),
];
