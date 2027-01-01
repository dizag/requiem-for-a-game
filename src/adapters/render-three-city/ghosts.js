// render-three-city/ghosts.js — the ghosts: a soft shadow on the water marks each ghost's own place
// (the 2D point, ghost-shadow.js; owner 2026-12-18: their only shadow, they cast none in the sun's
// map, which is drawn only when the city changes); over it a vehicle model (CITY_3D.ghost.model), whose orange parts
// take the ghost's own colour (ghost-paint.js), flies after it as the boat flies after its ring
// (boat-chase.js: the spring; flight.js: the smooth turn, the lean, the bob); a glowing ball with two
// eyes until the model has loaded (or when it does not).
// As the 2D canvas (draw.js ghostCol / drawGhost): its own colour; blue and blinking while a hero
// it fears is on power (frightFor); eaten, its model fades out where it was hit (ghost.eatenFadeS),
// then only its eyes fly home — or, in a maze with portals, nothing at all: it waits inside the
// centre one (in-gate.js). Only the ghosts the View lets
// this viewer see in the maze (see.maze) are drawn.
import * as THREE from "three";
import { DIRS, yawOf, yawOfWay } from "./coords.js";
import { startChase, stepChase, noseOnWay } from "./boat-chase.js";
import { startFlight, stepFlight, bobOf } from "./flight.js";
import { GhostShadow } from "./ghost-shadow.js";
import { freeMaterials, freeShapes } from "./free-own.js";
import { glowPoolOf } from "./glow-pool.js";
import { frightFor, ghostCol } from "../render-canvas2d/draw.js";
import { guardInGate } from "../render-canvas2d/in-gate.js";
import { GhostPaint } from "./ghost-paint.js";
import { buildNeonTrim, neonOf } from "./neon-trim.js";
import { guardLightsOf } from "./guard-lights.js";

export class Ghosts {
  /** @param {THREE.Scene} scene  @param {Object} cfg CITY_3D  @param {Object} T the 2D theme (draw.js themeOf) */
  constructor(scene, cfg, T, models, thin = () => 0) {
    this.scene = scene; this.cfg = cfg; this.T = T; this.list = []; this.drawn = [];
    this.thin = thin;   // thin(model, lengthM): the model as light as the quality level asks (model-thin.js)
    const r = cfg.ghost.radiusM, e = cfg.ghost.eyes;
    this.geo = { body: new THREE.SphereGeometry(r, 20, 14), eye: new THREE.SphereGeometry(r * e.eyeShare, 12, 8),
                 pupil: new THREE.SphereGeometry(r * e.pupilShare, 10, 6) };
    this.mat = { eye: new THREE.MeshBasicMaterial({ color: T.ghost.eye }), pupil: new THREE.MeshBasicMaterial({ color: T.ghost.pupil }) };
    this.model = null; this.paint = null; this.shadow = new GhostShadow(cfg); this.pool = glowPoolOf(cfg);
    this.lights = guardLightsOf(scene, cfg.ghost.lights);   // the police lights of one after a ship
    models.load(cfg.ghost.model.url, "load.ghost").then((g) => this.#take(g.scene),
      (e) => console.warn("city-3d: ghost model did not load", e?.message ?? e));
  }

  // the loaded model: sized to lengthM, centred on its origin; its colour map to repaint per ghost
  #take(model) {
    this.thin(model, this.cfg.ghost.model.lengthM);
    const m = this.cfg.ghost.model, box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3()), s = m.lengthM / Math.max(size.x, size.y, size.z);
    model.position.set(-c.x * s, -c.y * s, -c.z * s); model.scale.setScalar(s);
    model.traverse((o) => { if (o.isMesh) { this.paint ??= o.material.map ? new GhostPaint(o.material.map, m.accent) : null; } });
    this.lights.seat(model);
    this.model = model; this.trim = m.neon ? buildNeonTrim(model, m.neon) : null;   // neon bands round it (neon-trim.js)
    // every colour a ghost can take, painted now (in the menu), not the first time it shows in the game
    [...this.T.pal.ghost, this.T.ghost.frightA, this.T.ghost.frightB].forEach((c) => this.paint?.map(c));
    this.list.forEach((g) => this.#dress(g));
  }

  // a ghost gets its own copy of the model, with materials of its own (its own colour map)
  #dress(g) {
    if (!this.model || g.ship) return;
    const ship = this.model.clone(true), { glow, shade, metal = 1 } = this.cfg.ghost.model;
    ship.traverse((o) => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      o.material.emissive = new THREE.Color(0xffffff); o.material.emissiveIntensity = glow; o.material.color.multiplyScalar(shade);
      o.material.metalness *= metal;   // a metal model has nothing to mirror in the night city: it goes black
    });
    const holder = new THREE.Group();   // the model and its neon bands, shown, faded and tinted as one
    holder.add(ship); if (this.trim) holder.add(neonOf(this.trim));
    g.ship = holder; g.tilt.add(holder); g.body.visible = false; g.tint = null;
  }

  // the ghost's colour on its model's accent parts (the map remade only when it changes)
  #tint(g, color) {
    if (!g.ship || !this.paint || g.tint === color) return;
    const map = this.paint.map(color);
    const own = this.cfg.ghost.model.glowOwn;   // a model with no accent parts glows in the ghost's colour
    const bright = this.cfg.ghost.model.neon?.bright ?? 1;
    g.ship.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData.neon) { o.material.color.set(color).multiplyScalar(bright); return; }   // a band: the colour, brighter
      o.material.map = map; o.material.emissiveMap = map; if (own) o.material.emissive.set(color); o.material.needsUpdate = true;
    });
    g.tint = color;
  }

  // a ghost: its body and, in a group turned to its heading, two eyes with pupils looking ahead (+x)
  #make() {
    const r = this.cfg.ghost.radiusM, e = this.cfg.ghost.eyes, g = new THREE.Group(), look = new THREE.Group();
    const body = new THREE.Mesh(this.geo.body, new THREE.MeshStandardMaterial({ roughness: 0.5 }));
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(this.geo.eye, this.mat.eye), pupil = new THREE.Mesh(this.geo.pupil, this.mat.pupil);
      eye.position.set(r * e.aheadShare, r * e.upShare, side * r * e.apartShare);
      pupil.position.set(r * (e.aheadShare + e.eyeShare * 0.8), r * e.upShare, side * r * e.apartShare);
      look.add(eye, pupil);
    }
    const turn = new THREE.Group(), tilt = new THREE.Group(), shade = this.shadow.make(), halo = this.pool.make(this.cfg.ghost.colors[0]);
    turn.add(tilt); g.add(body, look, turn); this.scene.add(g, shade, halo);
    const made = { g, body, look, turn, tilt, shade, halo, ship: null, tint: null, chase: null, fly: null };
    this.#dress(made);
    return made;
  }

  /** @param {Object} view  @param {number} [dt] seconds since the last frame  @param {{calm?:boolean, alarms?:boolean[]}} [ex] the frame's extras */
  update(view, dt = 0, ex) {
    const { cellM, ghost } = this.cfg, off = ghost.model.offDeg * Math.PI / 180, shown = view.ghosts.map((g, n) => ({ g, inside: guardInGate(view, n), lit: !!ex?.alarms?.[n] })).filter(({ g }) => !g.see || g.see.maze);
    const scared = frightFor(view, view.me, !!(ex && ex.calm));
    this.drawn = shown.filter((s) => !s.inside).map(({ g }) => String(g.ci));
    while (this.list.length < shown.length) this.list.push(this.#make());
    this.list.forEach((m, i) => {
      const g = shown[i]?.g, inside = !!shown[i]?.inside;
      m.g.visible = m.shade.visible = m.halo.visible = !!g;
      m.ci = g ? g.ci : null;
      if (!g) { m.chase = m.fly = m.fade = null; m.wasEaten = undefined; return; }
      const color = scared ? ghostCol(this.T, view, g, true) : ghost.colors[g.ci % ghost.colors.length];
      const [dx, dz] = DIRS[((g.h % 4) + 4) % 4], yaw = -Math.atan2(dz, dx);
      // the model flies after the ghost's own place; its nose: its own way, else the ghost's heading.
      // Eaten (the game sends it home that same tick), it stays where it was hit while it fades out
      const justEaten = !!g.eaten && m.wasEaten === false; m.wasEaten = !!g.eaten;
      if (justEaten && m.ship && m.chase) m.fade = { t: 0 };
      if (m.fade && (!g.eaten || (m.fade.t += dt) >= ghost.eatenFadeS)) { m.fade = null; this.#alpha(m, 1); }
      if (!m.fade) m.chase = m.chase ? stepChase(m.chase, g.x, g.y, dt, ghost.chase) : startChase(g.x, g.y);
      const want = noseOnWay(m.chase, g.h, ghost.chase) ? yawOfWay(m.chase.vx, m.chase.vy, off) : yawOf(g.h, off);
      m.fly = m.fly ? stepFlight(m.fly, want, dt, ghost.flight) : startFlight(want);
      this.shadow.place(m.shade, g.x * cellM, g.y * cellM);
      m.shade.visible = m.halo.visible = !g.eaten && !inside;
      m.g.visible = !inside || !!m.fade;              // in a portal: only the hit one's fading model
      this.pool.place(m.halo, m.chase.x, m.chase.y); this.pool.paint(m.halo, color);
      if (m.ship) {                                  // the model; eaten: it fades, then only the eyes fly home
        m.ship.visible = !g.eaten || !!m.fade; m.look.visible = !!g.eaten && !m.fade;
        if (m.fade) this.#alpha(m, 1 - m.fade.t / ghost.eatenFadeS);
        this.#tint(m, color);
        // the model's nose is its +Z, its left +X: it leans and slides to the left on +bank / +slip
        m.turn.rotation.y = m.fly.yaw;
        m.tilt.rotation.set(0, 0, -m.fly.bank);
        m.tilt.position.set(m.fly.slip, bobOf(m.fly, ghost.flight), 0);
      } else {
        m.body.visible = !g.eaten;                   // eaten: only the eyes
        m.body.material.color.set(color); m.body.material.emissive.set(color); m.body.material.emissiveIntensity = ghost.glow;
      }
      m.look.rotation.y = yaw;
      m.g.position.set(m.chase.x * cellM, ghost.hoverM, m.chase.y * cellM);
    });
    this.lights.update(this.list.map((m, i) => Object.assign(m, { lit: !!shown[i]?.lit,
      shown: !!m.ship && !!shown[i] && !shown[i].g.eaten && !shown[i].inside })), dt);
  }

  // the model see-through by a (1: solid again)
  #alpha(m, a) {
    m.ship.traverse((o) => {
      if (!o.isMesh) return;
      o.material.opacity = a; o.material.transparent = a < 1; o.material.depthWrite = a === 1;
    });
  }

  /** The ghosts leave the scene; what was made here for them is freed (each ghost's own materials, the
   *  shared shapes and eyes, the colour maps, the shadow, the pools of light). */
  dispose() {
    for (const m of this.list) { this.scene.remove(m.g, m.shade); this.pool.drop(m.halo); freeMaterials(m.body); if (m.ship) freeMaterials(m.ship); }
    this.list = []; this.drawn = [];
    Object.values(this.geo).forEach((g) => g.dispose()); Object.values(this.mat).forEach((m) => m.dispose());
    if (this.trim) { freeShapes(this.trim); freeMaterials(this.trim); this.trim = null; }   // the bands' shared shape (each ghost's copy had its own material)
    this.paint?.dispose(); this.shadow.dispose(); this.pool.dispose(); this.lights.dispose();
  }

  /** The ghosts drawn last frame, by ci (as strings). */
  shown() { return this.drawn; }
}
