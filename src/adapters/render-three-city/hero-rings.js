// render-three-city/hero-rings.js — under every boat its player's colour ring and, on power, the
// 2D power ring just outside it (draw.js heroCol / powerRing — shared, not copied). Each ring is
// its own small flat sheet that moves with its boat every frame (owner 2026-12-12: painted on the
// street sheet, ground-decal.js, it lagged behind the boat in steps and flickered). A sheet is
// repainted only when its colour, power or tag changes. The player's three characters stand in the
// ring, upright for the viewer (ring-tag.js; owner 2027-01-02): the sheet turns with the camera.
import * as THREE from "three";
import { shipInGate } from "../render-canvas2d/in-gate.js";
import { drawRingTag } from "../render-canvas2d/ring-tag.js";
import { CELL, heroCol, powerRing } from "../render-canvas2d/draw.js";

const PAD = 10;                                  // 2D units round the ring: the power ring and its width

export class HeroRings {
  /** @param {THREE.Scene} scene  @param {Object} cfg CITY_3D (cellM, decal)  @param {Object} T the 2D theme  @param {(i:number)=>any} tint
   *  @param {(i:number)=>(string|null)} tagOf a seat's player's three characters */
  constructor(scene, cfg, T, tint, tagOf) {
    this.scene = scene; this.cfg = cfg; this.T = T; this.tint = tint; this.tagOf = tagOf; this.bySeat = [];
  }

  #make() {
    const d = this.cfg.decal, half = d.ringCells * CELL + PAD, px = Math.ceil(2 * half * d.ringPxPerUnit);
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = px;
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = d.anisotropy;
    const sideM = 2 * half / CELL * this.cfg.cellM;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sideM, sideM),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));   // see-through edges: cut hard, the small letters crumble
    mesh.renderOrder = 2;   // over the pool of light (glow-pool.js), or it washes the characters out
    mesh.rotation.x = -Math.PI / 2; this.scene.add(mesh);
    return { mesh, canvas, tex, half, key: null };
  }

  // the ring's own picture: the 2D ring at its centre, in 2D units
  #paint(r, col, pow, tag) {
    const key = `${col}|${pow > 0}|${tag}`;
    if (r.key === key) return;
    r.key = key;
    const ctx = r.canvas.getContext("2d"), k = r.canvas.width / (2 * r.half), R = this.cfg.decal.ringCells * CELL;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, r.canvas.width, r.canvas.height);
    ctx.setTransform(k, 0, 0, k, r.canvas.width / 2, r.canvas.height / 2);
    ctx.strokeStyle = col; ctx.lineWidth = this.cfg.decal.ringW;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
    powerRing(ctx, this.T, pow, 0, 0, R);
    drawRingTag(ctx, this.cfg.decal.tag, tag);
    r.tex.needsUpdate = true;
  }

  /** @param {Object} v the View  @param {(i:number)=>({x:number,y:number}|null)} at where a hero is drawn (cells)
   *  @param {THREE.Camera} camera */
  update(v, at, camera) {
    camera.updateMatrixWorld();
    const { cellM, decal } = this.cfg, e = camera.matrixWorld.elements;
    const turn = Math.atan2(-e[4], -e[6]);   // the screen's down, on the ground
    v.heroes.forEach((h, i) => {
      const r = this.bySeat[i] ?? (this.bySeat[i] = this.#make()), p = at(i);
      r.mesh.visible = !!p && h.alive && !h.done && !shipInGate(v, h.id);
      if (!r.mesh.visible) return;
      this.#paint(r, heroCol(this.T, v, i, this.tint), h.pow, this.tagOf(i));
      r.mesh.rotation.z = turn;
      r.mesh.position.set(p.x * cellM, decal.liftM + decal.ringLiftM, p.y * cellM);
    });
    for (let i = v.heroes.length; i < this.bySeat.length; i++) this.bySeat[i].mesh.visible = false;
  }

  dispose() {
    for (const r of this.bySeat) { this.scene.remove(r.mesh); r.mesh.geometry.dispose(); r.mesh.material.dispose(); r.tex.dispose(); }
    this.bySeat = [];
  }
}
