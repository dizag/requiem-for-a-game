// render-three-city/camera-rig.js — the city's cameras, one table by mode name (the same names as
// the 2D canvas, src/adapters/render-canvas2d/camera-modes.js):
//   "follow-rotate" (the default, mobile): behind my hero, turned by view.camera.angle (the app
//     smooths it), so the way ahead is up the screen; it looks aheadM past the hero, who sits low.
//     It swings round slower than the boat (follow.turnLerp), so the boat's own turn shows first
//   "fixed-north" (desktop): north up, following the hero at the player's own distance (the
//     wheel; look-around.js) and drag (the view held off the boat); zoomed out to the whole maze
//     it shows it all, centred. With no hero: the whole maze
// The camera glides after its target (followLerp); a mode switch glides too.
import * as THREE from "three";
import { startLook, zoomLook, dragLook, settleLook, resetLook, metresPerPx } from "./look-around.js";

export class CameraRig {
  /** @param {THREE.PerspectiveCamera} camera  @param {Object} cfg  CITY_3D.camera */
  constructor(camera, cfg) {
    this.camera = camera; this.cfg = cfg; this.mode = "follow-rotate";
    this.focus = new THREE.Vector3(); this.dist = cfg.follow.distanceM; this.started = false; this.whole = false;
    this.ang = null;                             // follow-rotate: my own, slower copy of view.camera.angle
    this.fits = new Map();                       // "cols x rows @ aspect" -> the fitting distance
    this.look = startLook(cfg.look); this.maxM = cfg.look.startM;   // fixed-north: zoom and drag
  }

  /** The wheel: notches (+ out). */
  zoom(n) { this.look = zoomLook(this.look, n, this.maxM, this.cfg.look); }
  /** A drag of (dx, dy) surface pixels on a surface hPx high. */
  drag(dx, dy, hPx) { this.look = dragLook(this.look, dx, dy, metresPerPx(this.look.distM, this.cfg.fovDeg, hPx)); }
  /** The double click. */
  resetLook() { this.look = resetLook(this.cfg.look); }

  /** An unknown mode keeps the current one. */
  set(mode) { if (Object.hasOwn(MODES, mode)) this.mode = mode; }

  /**
   * @param {{hero:(THREE.Vector3|null), view:Object, area:{minX:number, maxX:number, minZ:number, maxZ:number}, dt:number}} s
   *        hero: the boat to follow (null: none); area: the maze in metres
   */
  update(s) {
    this.look = settleLook(this.look, (s.dt || 0) * 1000, this.cfg.look);
    const shot = MODES[this.mode](this, s);
    this.whole = !!shot.whole;                   // the whole maze shows (no minimap needed)
    const k = this.started ? 1 - Math.exp(-s.dt * this.cfg.followLerp) : 1;
    this.focus.lerp(shot.focus, k); this.dist += (shot.dist - this.dist) * k; this.started = true;
    pose(this.camera, this.focus, shot.forward, shot.tiltDeg, this.dist, shot.aheadM);
  }

  /** How far a north-up camera stands to hold the whole area (cached per maze size and aspect). */
  fitDistance(area) {
    const key = `${area.maxX - area.minX}x${area.maxZ - area.minZ}@${this.camera.aspect.toFixed(3)}`;
    if (!this.fits.has(key)) this.fits.set(key, fitArea(this.camera, area, this.cfg.north));
    return this.fits.get(key);
  }
}

const NORTH = new THREE.Vector3(0, 0, -1);
// a narrow (upright) screen: the follow camera stands this many times farther, to keep the width
const narrowScale = (aspect, f) => Math.min(f.maxScale, Math.max(1, f.wideAspect / Math.max(0.01, aspect)));
const centreOf = (a) => new THREE.Vector3((a.minX + a.maxX) / 2, 0, (a.minZ + a.maxZ) / 2);
const clampTo = (p, a) => new THREE.Vector3(THREE.MathUtils.clamp(p.x, a.minX, a.maxX), 0, THREE.MathUtils.clamp(p.z, a.minZ, a.maxZ));

const MODES = Object.freeze({
  "follow-rotate"(rig, { hero, view, area, dt }) {
    const goal = view.camera?.angle ?? 0, f = rig.cfg.follow, k = 1 - Math.exp(-(dt || 0) * f.turnLerp);
    rig.ang = rig.ang === null ? goal : rig.ang + Math.atan2(Math.sin(goal - rig.ang), Math.cos(goal - rig.ang)) * k;
    const a = rig.ang;
    return { focus: hero ?? centreOf(area), forward: new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a)),
             tiltDeg: f.tiltDeg, dist: f.distanceM * narrowScale(rig.camera.aspect, f), aheadM: f.aheadM };
  },
  "fixed-north"(rig, { hero, area }) {
    const n = rig.cfg.north, fit = rig.fitDistance(area), L = rig.look;
    rig.maxM = fit;
    const whole = !hero || L.distM >= fit;
    if (whole) return { focus: centreOf(area), forward: NORTH, tiltDeg: n.tiltDeg, dist: fit, aheadM: 0, whole: true };
    const at = new THREE.Vector3(hero.x + L.panX, 0, hero.z + L.panZ);
    return { focus: clampTo(at, area), forward: NORTH, tiltDeg: n.tiltDeg, dist: L.distM, aheadM: 0 };
  },
});

// the camera looks at focus + forward * ahead, from dist away, tilted tiltDeg above the ground, behind it
function pose(camera, focus, forward, tiltDeg, dist, ahead) {
  const t = THREE.MathUtils.degToRad(tiltDeg), look = focus.clone().addScaledVector(forward, ahead);
  camera.position.copy(look).addScaledVector(forward, -dist * Math.cos(t));
  camera.position.y += dist * Math.sin(t);
  camera.lookAt(look);
  camera.updateMatrixWorld();
}

// the nearest distance at which every corner of the area (on the ground and topM above it) is on
// the screen inside marginShare of its edge — a halving search on a copy of the camera
function fitArea(camera, area, { tiltDeg, marginShare, topM }) {
  const cam = camera.clone(), c = centreOf(area), edge = 1 - 2 * marginShare, p = new THREE.Vector3();
  const corners = [];
  for (const x of [area.minX, area.maxX]) for (const z of [area.minZ, area.maxZ]) for (const y of [0, topM]) corners.push([x, y, z]);
  const fits = (d) => {
    pose(cam, c, NORTH, tiltDeg, d, 0);
    return corners.every(([x, y, z]) => { p.set(x, y, z).project(cam); return Math.abs(p.x) <= edge && Math.abs(p.y) <= edge && p.z < 1; });
  };
  let lo = 10, hi = 10;
  while (!fits(hi) && hi < 1e6) hi *= 2;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
  return hi;
}
