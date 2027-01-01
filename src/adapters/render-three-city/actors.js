// render-three-city/actors.js — the heroes: the flying boat, placed from the View (the ghosts:
// ghosts.js). The boat model loads once; each hero gets a copy, or a plain marker until it has loaded.
// As the 2D canvas: a shielded hero is see-through and blinks (every 64 ms); my hero, down, lies
// low and dim on the water (hero-pose.js); a jump (artifacts) carries the boat from its start to its
// end over a few frames, up and bigger on the way (render-canvas2d/jump.js createFlights).
// The hero itself is the ring under the boat (hero-rings.js); the boat chases it (boat-chase.js).
// Its shadow is a soft disc on the water under it (ghost-shadow.js; owner 2026-12-18): a moving boat
// casts none in the sun's map, which is drawn only when the city changes (stage.js).
// A spare boat waits hidden on a shelf (gpu-warm.js warmShelf), so a hero who joins late shows at once.
import * as THREE from "three";
import { batchStatic } from "./static-batch.js";
import { yawOf, yawOfWay } from "./coords.js";
import { startChase, stepChase, noseOnWay } from "./boat-chase.js";
import { startFlight, stepFlight, bobOf } from "./flight.js";
import { startAim, stepAim, angleOf } from "./engine-aim.js";
import { takeEngines, enginesOf } from "./engine-rig.js";
import { lightFlames } from "./hero-flames.js";
import { flamesOf } from "./flame-parts.js";
import { createFlights } from "../render-canvas2d/jump.js";
import { heroPose } from "./hero-pose.js";
import { shipInGate } from "../render-canvas2d/in-gate.js";

import { glowPoolOf } from "./glow-pool.js";
import { GhostShadow } from "./ghost-shadow.js";
import { warmShelf } from "./gpu-warm.js";
import { freeMaterials, freeShapes } from "./free-own.js";
import { shadeHull, paintBoat } from "./hero-paint.js";
import { heroCol } from "../render-canvas2d/draw.js";

export class Heroes {
  /** @param {THREE.Scene} scene  @param {Object} cfg CITY_3D  @param {Object} T the 2D theme (draw.js themeOf)
   *  @param {(i:number)=>any} tint a seat's own colour (hero-rings.js: the same) */
  constructor(scene, cfg, T, models, tint) {
    this.tint = tint;
    this.scene = scene; this.cfg = cfg; this.T = T; this.byId = new Map(); this.boat = null; this.batch = null; this.rig = null;
    this.jumps = createFlights(T); this.spots = []; this.pool = glowPoolOf(cfg); this.spare = null;
    this.shadow = new GhostShadow(cfg, cfg.hero.shadow);
    this.shelf = warmShelf(scene);   // one spare boat, hidden: its shaders are built before a hero first shows (gpu-warm.js)
    models.load(cfg.hero.boatUrl, "load.hero").then((g) => { this.boat = this.#fit(g.scene); this.spare = this.#body(); this.shelf.add(this.spare); this.#reskin(); },
      (e) => console.warn("city-3d: boat did not load", e?.message ?? e));
  }

  /** Scales a loaded boat to the hero length and centres it on its own origin. */
  #fit(model) {
    this.batch?.dispose(); this.rig?.dispose();
    this.rig = takeEngines(model, this.cfg.hero.engines);   // the parts that tilt (engine-rig.js) stay out of the batch
    this.batch = batchStatic(model, this.cfg.hero.batch);   // its other parts never move against each other: one mesh per material (static-batch.js); the batch owns its shape: dispose()
    this.rig.attach();
    const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3()), s = this.cfg.hero.lengthM / Math.max(size.x, size.z);
    model.position.set(-c.x * s, -c.y * s, -c.z * s); model.scale.setScalar(s);
    const { glow, metalnessScale, shade } = this.cfg.hero.look;
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.material = [o.material].flat().map((m0) => {           // its own light (no lamp on the street; a part that glows already keeps its glow), less metal
        const m = m0.clone();
        if ("metalness" in m) m.metalness *= metalnessScale;
        m.color?.multiplyScalar(shade);                         // darker (owner 2026-12-12)
        if (m.emissive && m.emissive.getHex() === 0) { m.emissiveMap = m.map ?? null; m.emissive.copy(m.map ? new THREE.Color(0xffffff) : m.color); m.emissiveIntensity = glow; }
        return m;
      });
      if (o.material.length === 1) o.material = o.material[0];
    });
    shadeHull(model, this.cfg.hero.paint); lightFlames(model, this.cfg.hero.flames);
    return model;
  }

  // each boat its own materials (its own see-through for the shield)
  #body() {
    if (this.boat) {
      const b = this.boat.clone(true);
      b.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone(); });
      return b;
    }
    const L = this.cfg.hero.lengthM;
    const m = new THREE.Mesh(new THREE.ConeGeometry(L / 4, L, 12), new THREE.MeshLambertMaterial({ color: this.cfg.hero.markerColor }));
    m.rotation.z = -Math.PI / 2;                    // the tip points to +x, like the boat's bow after its offset
    return m;
  }

  // pivot: where the hero is and its heading; tilt (inside it): the lean, the slide and the bob
  #make() {
    const pivot = new THREE.Group(), tilt = new THREE.Group(), body = this.#body();
    const halo = this.pool.make(this.cfg.glowPool?.hero, this.cfg.glowPool?.heroPower), shade = this.shadow.make();
    tilt.add(body); pivot.add(tilt); this.scene.add(pivot, halo, shade);
    return { pivot, halo, shade, tilt, body, engines: enginesOf(body, this.cfg.hero.engines), flames: flamesOf(body, this.cfg.hero.flames), fly: null, chase: null, aim: null, boat: !!this.boat, alpha: 1, css: null };
  }

  /** The boat arrived after some heroes got markers: swap their bodies. */
  #reskin() {
    for (const h of this.byId.values()) { h.tilt.remove(h.body); this.#free(h); h.body = this.#body(); h.tilt.add(h.body); h.engines = enginesOf(h.body, this.cfg.hero.engines); h.flames = flamesOf(h.body, this.cfg.hero.flames); h.boat = true; h.fly = h.aim = null; h.alpha = 1; h.css = null; }
  }

  // a body that leaves: its materials are its own copies; its shape too when it is a marker (a boat's
  // shape is the loaded model's, shared by every boat: the batch frees it, #fit / dispose)
  #free(h) { freeMaterials(h.body); if (!h.boat) freeShapes(h.body); }

  // a hero leaves the scene: its boat, its shadow and its pool of light
  #leave(h) { this.scene.remove(h.pivot, h.shade); this.pool.drop(h.halo); this.#free(h); }

  /** @param {Object} view  @param {number} dt seconds  @param {Object} [ex] the frame's extras ({away}: parked, not down) */
  update(view, dt, ex) {
    const { cellM, hero } = this.cfg, seen = new Set(), off = hero.yawOffsetDeg * Math.PI / 180;
    this.jumps.step((view.plugins && view.plugins.artifacts) || null);
    this.spots = [];
    view.heroes.forEach((v, i) => {
      seen.add(v.id);
      const h = this.byId.get(v.id) ?? this.#make();
      this.byId.set(v.id, h);
      const jump = this.jumps.at(i), o = h.boat ? off : 0;
      const p = heroPose(v, { mine: i === view.me, simMs: view.simMs, ex, jump, jumpGrow: this.T.art.jumpGrow,
                              inside: shipInGate(view, v.id) }, hero);
      this.spots[i] = { x: p.x, y: p.y };                    // the ring: the hero's own place (hero-rings.js)
      // the boat flies after it (boat-chase.js); a jump carries it exactly; its nose: its own way
      h.chase = !h.chase || jump || p.down ? startChase(p.x, p.y) : stepChase(h.chase, p.x, p.y, dt, hero.chase);
      const want = noseOnWay(h.chase, v.h, hero.chase) ? yawOfWay(h.chase.vx, h.chase.vy, o) : yawOf(v.h, o);
      h.fly = h.fly ? stepFlight(h.fly, want, dt, hero.flight) : startFlight(want);
      // the boat's bow is its -X (left: +Z), the marker's tip its +X (left: -Z)
      const left = h.boat ? 1 : -1;
      h.pivot.position.set(h.chase.x * cellM, p.liftM, h.chase.y * cellM);
      h.pivot.rotation.set(0, h.fly.yaw, 0);
      h.pivot.scale.setScalar(p.grow);
      h.tilt.rotation.set(p.down ? hero.down.rollDeg * Math.PI / 180 : left * h.fly.bank, 0, 0);
      h.tilt.position.set(0, p.down ? 0 : bobOf(h.fly, hero.flight), p.down ? 0 : left * h.fly.slip);
      this.#steer(h, dt, hero.engines); h.flames.burn(!p.down);   // down: its jets are out
      h.pivot.visible = h.halo.visible = h.shade.visible = p.visible;
      this.pool.place(h.halo, h.chase.x, h.chase.y);
      this.shadow.place(h.shade, h.chase.x * cellM, h.chase.y * cellM);
      this.#paint(h, heroCol(this.T, view, i, this.tint));
      this.#see(h, p.alpha);
    });
    for (const [id, h] of this.byId) if (!seen.has(id)) { this.#leave(h); this.byId.delete(id); }
  }

  // the engines that tilt (none on a boat without them): by its speed and how fast it turns (engine-aim.js)
  #steer(h, dt, cfg) {
    if (!h.engines.length) return;
    h.aim = stepAim(h.aim ?? startAim(cfg), Math.hypot(h.chase.vx, h.chase.vy), h.fly.rate, dt, cfg);
    for (const e of h.engines) e.turn(angleOf(h.aim, e.side));
  }

  // the boat in its player's colour (hero-paint.js); its materials change only when the colour does
  #paint(h, css) {
    if (h.css === css || !h.boat) return;
    h.css = css; paintBoat(h.body, css, this.cfg.hero.paint, this.cfg.hero.look.shade);
  }

  // how see-through a boat is (1: as made); its materials change only when it does. A part that is
  // see-through by itself (the glass dome) keeps that: a is multiplied into its own opacity
  #see(h, a) {
    if (h.alpha === a) return;
    h.alpha = a;
    h.body.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [o.material].flat()) {
        const own = (m.userData.own ??= { opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite });
        m.opacity = own.opacity * a; m.transparent = own.transparent || a < 1; m.depthWrite = a === 1 && own.depthWrite;
      }
    });
  }

  /** The heroes leave the scene; what was made here for them is freed (each boat's own materials, the
   *  boat's batched shape, the shadow, the pools of light and their shared disc, the shelf and its spare). */
  dispose() {
    for (const h of this.byId.values()) this.#leave(h);
    this.byId.clear(); this.spots = [];
    if (this.spare) { freeMaterials(this.spare); this.spare = null; }
    this.shelf.dispose(); this.shadow.dispose(); this.pool.dispose();
    this.batch?.dispose(); this.batch = null; this.rig?.dispose(); this.rig = null; this.boat = null;
  }

  /** Where hero seat i is drawn this frame (cells; a jump in flight too), or null. */
  spot(i) { return this.spots[i] ?? null; }

  /**
   * How a boat flies this frame, by seat, or null: { x, y, z } metres, { vx, vz } m/s, yaw rad (its
   * heading as drawn: the bow is yaw minus the model's yawOffsetDeg). For the effects (fx/fx.js).
   */
  motion(id) {
    const h = this.byId.get(id);
    if (!h || !h.chase || !h.fly) return null;
    const p = h.pivot.position, m = this.cfg.cellM;
    return { x: p.x, y: p.y, z: p.z, vx: h.chase.vx * m, vz: h.chase.vy * m, yaw: h.fly.yaw - (h.boat ? this.cfg.hero.yawOffsetDeg * Math.PI / 180 : 0) };
  }

  /** The world point of a hero by seat, or null. */
  at(id) { return this.byId.get(id)?.pivot.position ?? null; }
}
