// render-three-city/render.js — the Render port (src/ports/render.js) as a 3D city: the maze's
// walls are city blocks, the corridors streets over a canal, my hero the flying boat.
// World, quarters of houses, dots, heroes (actors.js), ghosts (ghosts.js), the portals (gates/), the 2D game's flat drawings
// on the streets (ground-decal.js: towers, items, the door, rings), what stands up on them (props/: the flags,
// the bombs, the beacons over the items), the cameras (camera-rig.js)
// and the interface layer (hud-layer.js). It reads only the View, its config and the 2D theme.
/** @typedef {import("../../core/view.js").View} View */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { Stage } from "./stage.js";
import { MazeMesh } from "./maze-mesh.js";
import { Quarters } from "./quarters.js";
import { KitQuarters } from "./kit-quarters.js";
import { flagCells } from "./landmark-places.js";
import { DotsMesh } from "./dots-mesh.js";
import { Heroes } from "./actors.js";
import { Ghosts } from "./ghosts.js";
import { Gates } from "./gates/gates.js";
import { gateClearing } from "./gates/clearing.js";
import { gatePlaces } from "./gates/placing.js";
import { GroundDecal } from "./ground-decal.js";
import { themeOf } from "../render-canvas2d/draw.js";
import { CameraRig } from "./camera-rig.js";
import { LookInput } from "./look-input.js";
import { HeroRings } from "./hero-rings.js";
import { HudLayer } from "./hud-layer.js";
import { Skyline } from "./skyline.js";
import { MazeStreets } from "./maze-streets.js";
import { Fx } from "./fx/fx.js";
import { Props3D } from "./props/props-3d.js";
import { watchContextLoss } from "./gpu-loss.js";
import { warmScene } from "./gpu-warm.js";
import { createModelLoads } from "./model-loads.js";
import { pageStamp } from "./stamped-url.js";
import { modelThinner } from "./model-thin.js";

// the models' own files too (a building's Textures/colormap.png) under their stamped names; a model
// whose shape is packed (EXT_meshopt_compression, owner 2026-12-13: the ghost 14 -> 5 MB) is unpacked here
function stampedLoader() {
  const files = new THREE.LoadingManager();
  files.setURLModifier(pageStamp);
  return new GLTFLoader(files).setMeshoptDecoder(MeshoptDecoder);
}

// what stands on the blocks, by CITY_3D.quarter.kind (the look, src/config/city-looks.js)
const QUARTERS = { towers: Quarters, kits: KitQuarters };

/**
 * @param {Object} opts  config: src/config/city-3d.js CITY_3D; the rest as the 2D canvas's options
 *        (assets, t, desktop, seatTint, seatTag, goal, portal) for the interface layer (hud-layer.js);
 *        onFocus([fx, fy] | null): owner 2026-12-13, each frame, where the followed boat is drawn, as
 *        fractions of the surface (the map lens centres on it, lens-layers.js); null: no boat
 */
export function createThreeCity(opts) {
  const cfg = opts.config, hud = new HudLayer(opts, cfg.hud), T = themeOf(opts.assets), models = createModelLoads(stampedLoader(), { ...cfg.load, urlOf: pageStamp });
  let stage = null, parts = null, last = 0, mode = "follow-rotate", unwatch = null, warm = false, cleared = "";   // cleared: the portals and flags the city was built around
  let qualityNow = opts.quality ?? null;   // the quality level's settings (quality())
  models.watch((p) => { stage?.reshade(); if (p.all && p.done === p.all) warm = true; });   // a model in: its shadow; all in: to the video card next frame

  /** layer: the see-through canvas over the surface, for the interface (the 2D canvas's top layer). */
  function mount(surface, layer) {
    stage = new Stage(surface, cfg); hud.mount(layer);
    if (qualityNow) stage.quality(qualityNow);
    unwatch = watchContextLoss(surface, cfg.gpu.lostReloadS, opts.reload ?? (() => {}));
    // the heavy models (landmarks, ghosts) as light as the quality level asks, once, as they come in (model-thin.js)
    const thin = modelThinner({ ...cfg.thin, detailM: qualityNow?.detailM ?? null });
    const tint = (i) => (opts.seatTint ? opts.seatTint(i) : null);   // a seat's own colour: its boat and its ring
    parts = { maze: new MazeMesh(stage.scene, cfg), quarters: new QUARTERS[cfg.quarter.kind](stage.scene, cfg, models, thin), dots: new DotsMesh(stage.scene, cfg),
              heroes: new Heroes(stage.scene, cfg, T, models, tint), ghosts: new Ghosts(stage.scene, cfg, T, models, thin),
              gates: new Gates(stage.scene, cfg, models),
              decal: new GroundDecal(stage.scene, cfg, opts, T),
              rings: new HeroRings(stage.scene, cfg, T, tint, (i) => opts.seatTag?.(i) ?? null),
              cam: new CameraRig(stage.camera, cfg.camera), fx: new Fx(stage.scene, cfg), skyline: cfg.skyline ? new Skyline(stage.scene, cfg) : null, streets: cfg.mazeStreets ? new MazeStreets(stage.scene, cfg) : null };
    parts.props = new Props3D(stage.scene, cfg, opts, T, parts.decal.theme);   // the flags, bombs and beacons standing up
    parts.cam.set(mode);
    const cam = parts.cam;
    parts.look = new LookInput(surface, { active: () => mode === "fixed-north", zoom: (n) => cam.zoom(n),
                                          drag: (dx, dy) => cam.drag(dx, dy, surface.height), reset: () => cam.resetLook() });
  }

  // what the effects ask of the actors (fx/fx.js)
  const fxAt = { hero: (id) => parts.heroes.motion(id), ghostColor: (ci) => cfg.ghost.colors[ci % cfg.ghost.colors.length] };

  /** The boat to follow, on the ground: my hero or the hero I watch (null: none). */
  function target(view) {
    const h = parts.heroes.at(view.watching ?? view.me);
    return h ? new THREE.Vector3(h.x, 0, h.z) : null;
  }

  /** The maze in metres, cell edges included. */
  function areaOf(view) {
    const c = cfg.cellM / 2;
    return { minX: -c, maxX: (view.cols - 1) * cfg.cellM + c, minZ: -c, maxZ: (view.rows - 1) * cfg.cellM + c };
  }

  /** Cells -> surface pixels of a point upM metres above the ground, by the last frame's camera. */
  function project(wx, wy, upM = 0) {
    if (!stage) return null;
    const p = new THREE.Vector3(wx * cfg.cellM, upM, wy * cfg.cellM).project(stage.camera);
    return p.z > 1 ? null : [(p.x + 1) / 2 * stage.canvas.width, (1 - p.y) / 2 * stage.canvas.height];
  }

  /** Surface pixels upM metres over seat i's boat as drawn (it flies after the hero: the camera follows
   *  it, so what hangs over it must too, or it shakes against it); null: no boat. */
  function overBoat(i, upM = 0) {
    const b = stage && parts.heroes.at(i);
    if (!b) return null;
    const p = new THREE.Vector3(b.x, upM, b.z).project(stage.camera);
    return p.z > 1 ? null : [(p.x + 1) / 2 * stage.canvas.width, (1 - p.y) / 2 * stage.canvas.height];
  }

  /** Where the followed boat is drawn, as fractions of the surface; null: none or behind the camera. */
  function boatFocus(view) {
    const at = overBoat(view.watching ?? view.me);
    return at ? [at[0] / stage.canvas.width, at[1] / stage.canvas.height] : null;
  }

  /** @param {View} view  @param {number} alpha  @param {{away?:boolean, calm?:boolean, at?:number}} [extras] at: the frame's ms (the loop's clock) */
  function frame(view, alpha, extras) {
    if (!stage || !view || !view.maze) return;
    const now = extras?.at ?? performance.now(), dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
    const anew = parts.maze.update(view), flags = flagCells(view), places = gatePlaces(view) + "|" + JSON.stringify(flags);
    if (anew || places !== cleared) {   // a maze can be drawn before its portals and flags are known: then the city is set again
      cleared = places;
      parts.quarters.build(parts.maze.rects, view.cols, view.rows, gateClearing(view, cfg.cellM, cfg.gates), flags);
      stage.reshade(); warm = true;
    }
    if (anew) {
      parts.skyline?.build(view.cols, view.rows); parts.streets?.build(view);
      stage.shadeArea({ minX: -cfg.cellM, maxX: view.cols * cfg.cellM, minZ: -cfg.cellM, maxZ: view.rows * cfg.cellM });
    }
    parts.dots.update(view); parts.skyline?.step(dt);
    parts.heroes.update(view, dt, extras); parts.ghosts.update(view, dt, extras);
    if (parts.gates.update(view, dt, extras)) { stage.reshade(); warm = true; }   // portals just built
    parts.decal.update(view, dt, (i) => parts.heroes.spot(i));
    parts.props.update(view, dt, stage.camera);
    parts.cam.update({ hero: target(view), view, area: areaOf(view), dt });
    parts.rings.update(view, (i) => parts.heroes.spot(i), stage.camera);   // after the camera: their letters face it
    parts.fx.update(view, dt, stage.camera, stage.canvas.height, fxAt);
    stage.fogFor(cfg.light.fog, parts.cam.dist - cfg.camera.follow.distanceM);
    stage.draw();
    opts.onFocus?.(boatFocus(view));
    if (warm) { warm = false; warmScene(stage.renderer, stage.scene, stage.camera); }
    if (stage.canvas.dataset) stage.canvas.dataset.ghosts = parts.ghosts.shown().join(",");   // the ghosts drawn (gates)
    hud.draw(view, extras, { surface: stage.canvas, mode, whole: parts.cam.whole, project, overBoat });
  }

  function dispose() { unwatch?.(); unwatch = null; parts?.look.dispose(); parts?.maze.dispose(); parts?.dots.dispose(); parts?.decal.dispose(); parts?.props.dispose(); parts?.rings.dispose(); parts?.heroes.dispose(); parts?.ghosts.dispose(); parts?.gates.dispose(); parts?.fx.dispose(); parts?.skyline?.dispose(); parts?.streets?.dispose(); parts?.quarters.dispose(); stage?.dispose(); stage = null; parts = null; }

  /** Cells -> surface pixels, as the last frame's camera sees them (the ground). */
  function toScreen(view, wx, wy) { return project(wx, wy, 0); }

  /** "follow-rotate" or "fixed-north" (camera-rig.js); an unknown mode keeps the current one. */
  function setCamera(m) { if (m === "follow-rotate" || m === "fixed-north") { mode = m; parts?.cam.set(m); } }

  /** f({done, all, mb}) as the 3D models come in (the menu's PLAY waits for them); returns stop */
  const watchModels = (f) => models.watch(f);
  /** owner 2026-12-18: the quality level's settings (src/ports/quality.js); kept for a later mount */
  function quality(s) { qualityNow = s; if (stage && s) stage.quality(s); }

  return { mount, frame, dispose, toScreen, setCamera, camera: () => mode, watchModels, quality };
}
