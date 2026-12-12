// render-three-city/props/props-3d.js — what stands up on the streets of the 3D city (owner
// 2026-12-12: "the flags standing up like 3D; pulsing effects on the bombs and the other artifacts,
// a call to action"):
//   every tower's flag (the towers plugin and the siege towers): flag-mesh.js, a beacon under it
//   while it is still to take;
//   every bomb: bomb-mesh.js, throbbing faster as its fuse burns;
//   every pile on the floor (an artifact to pick up): a beacon (beacon.js);
//   every mission package waiting to be picked up (the mission plugin's View entry parcels; owner
//   2026-12-12): a beacon in P.parcel's colour;
//   the mission's goal while I carry a package (owner 2026-12-12): a beacon in the guide's colour on
//   the cell the 2D guide lights (render-canvas2d/guide.js guideCell: my delivery's spot, else the door).
// The flat pictures under them stay on the street sheet (ground-decal.js): the plinths, the piles'
// icons, the flames; the flat flag and bomb are left out there (theme.standing).
// It reads only the View; colours as the 2D draws them (the towers view's flagColour, draw.js heroCol).
import * as THREE from "three";
import { heroCol } from "../../render-canvas2d/draw.js";
import { guideCell } from "../../render-canvas2d/guide.js";
import { KeyedSet } from "./keyed-set.js";
import { FlagMesh } from "./flag-mesh.js";
import { BombMesh } from "./bomb-mesh.js";
import { Beacon } from "./beacon.js";

const at = (it) => `${it.x},${it.y}`;
const NONE = [];

export class Props3D {
  /**
   * @param {THREE.Scene} scene  @param {Object} cfg CITY_3D (cellM, props)
   * @param {Object} o the renderer's options (views, seatTint, goal, portal, assets)  @param {Object} T the 2D theme  @param {Object} theme the plugins' theme
   */
  constructor(scene, cfg, o, T, theme) {
    this.cfg = cfg; this.o = o; this.T = T; this.theme = theme; this.t = 0;
    this.root = new THREE.Group(); scene.add(this.root);
    const P = cfg.props;
    this.flags = new KeyedSet(this.root, () => new FlagMesh(P), at);
    this.bombs = new KeyedSet(this.root, (b) => new BombMesh(P, b.fuse), (b) => `${b.x},${b.y}`);
    this.piles = new KeyedSet(this.root, () => {
      const b = new Beacon(P.beacon, P.pile.color); b.group.scale.setScalar(P.pile.scale); return b;
    }, at);
    this.parcels = new KeyedSet(this.root, () => {
      const b = new Beacon(P.beacon, P.parcel.color); b.group.scale.setScalar(P.parcel.scale); return b;
    }, at);
    const guide = o.goal ? o.assets.get("guide") : null;
    this.goals = new KeyedSet(this.root, () => {
      const b = new Beacon(P.beacon, guide.door); b.group.scale.setScalar(P.goal.scale); return b;
    }, at);
  }

  // the goal's cell as a list of none or one (no guide, nothing to deliver: none)
  #goalsOf(v) {
    const c = this.o.goal && guideCell(v, this.o.goal(), this.o.portal);
    return c ? [c] : NONE;
  }

  // every flag {x, y, css, todo}: the towers plugin's and the siege's
  #flagsOf(v) {
    const tw = v.plugins && v.plugins.towers, view = this.o.views && this.o.views.towers;
    const plain = tw && tw.towers && view && view.flagColour
      ? tw.towers.map((t) => ({ x: t.x, y: t.y, css: view.flagColour(tw, this.theme, t), todo: !t.taken })) : NONE;
    const tint = (i) => (this.o.seatTint ? this.o.seatTint(i) : null);
    const siege = v.siege ? v.siege.towers.map((t) => ({ x: t.x, y: t.y, todo: t.holder < 0,
      css: t.holder >= 0 ? heroCol(this.T, v, t.holder, tint) : (this.T.tower.neutral || this.T.hero.dead) })) : NONE;
    return plain.concat(siege);
  }

  /** @param {Object} v the View  @param {number} dt seconds  @param {THREE.Camera} camera */
  update(v, dt, camera) {
    this.t += dt;
    const t = this.t, M = this.cfg.cellM, art = (v.plugins && v.plugins.artifacts) || null;
    const put = (g, it) => g.position.set(it.x * M, 0, it.y * M);
    this.flags.sync(this.#flagsOf(v), (f, it) => {
      put(f.group, it); f.paint(it.css, it.todo);
      f.step(t, Math.atan2(camera.position.x - f.group.position.x, camera.position.z - f.group.position.z));   // its face (+z) to the camera
    });
    this.bombs.sync((art && art.bombs) || NONE, (b, it) => { put(b.group, it); b.step(dt, t, it.fuse); });
    this.piles.sync((art && art.floor) || NONE, (p, it) => { put(p.group, it); p.step(t + (it.x * 7 + it.y * 3) * 0.13); });
    this.parcels.sync((v.plugins && v.plugins.mission && v.plugins.mission.parcels) || NONE, (p, it) => { put(p.group, it); p.step(t); });
    this.goals.sync(this.#goalsOf(v), (g, it) => { put(g.group, it); g.step(t); });
  }

  dispose() { this.flags.dispose(); this.bombs.dispose(); this.piles.dispose(); this.parcels.dispose(); this.goals.dispose(); this.root.removeFromParent(); }
}
