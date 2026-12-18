// render-three-city/stage.js — the WebGL drawing surface: renderer, scene, camera and the daylight.
// It follows the canvas's pixel size (the page sets canvas.width/height, view-mode/surface.js).
// The sun's shadow map is drawn only when the city changes (owner 2026-12-18: heavy on older machines):
// only the city casts shadows (the boats and ghosts have soft discs, ghost-shadow.js), so redrawing it
// every frame drew the whole city twice for nothing. Whoever changes the city calls reshade().
import * as THREE from "three";
import { shadowOf } from "./shadow-quality.js";

export class Stage {
  constructor(canvas, cfg) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: cfg.gpu.antialias });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;   // the city stands still: its shadows are drawn when it changes (reshade)
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = cfg.light.exposure;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(cfg.light.background);
    this.scene.fog = new THREE.Fog(cfg.light.background, cfg.light.fog.nearM, cfg.light.fog.farM);
    const c = cfg.camera;
    this.camera = new THREE.PerspectiveCamera(c.fovDeg, 1, c.nearM, c.farM);
    this.#light(cfg.light);
  }

  #light(l) {
    this.scene.add(new THREE.HemisphereLight(l.sky, l.groundBounce, l.hemi));
    const sun = new THREE.DirectionalLight(l.sunColor, l.sun);
    sun.castShadow = true;
    sun.shadow.mapSize.set(l.shadowMapPx, l.shadowMapPx);
    sun.shadow.bias = l.shadowBias;
    this.sun = sun; this.shadowPx = l.shadowMapPx; this.sunDir = new THREE.Vector3(...l.sunDir).normalize();
    this.scene.add(sun, sun.target);
    const fill = new THREE.DirectionalLight(l.fill.color, l.fill.power);   // no shadow: it only lifts the shade
    fill.position.set(...l.fill.dir);
    this.scene.add(fill);
  }

  /** owner 2026-12-18: the quality level's shadows (src/ports/quality.js QualitySettings): on / off,
   *  the map's side (never above the look's own), soft or plain. A change rebuilds the shadow map, and
   *  a new filter rebuilds the materials' programs: a short hitch, once, on a level step. */
  quality(s) {
    const r = this.renderer, sun = this.sun, { on, px, soft } = shadowOf(s, this.shadowPx);
    const type = soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    if (sun.castShadow === on && r.shadowMap.enabled === on && r.shadowMap.type === type && sun.shadow.mapSize.x === px) return;
    const refilter = r.shadowMap.type !== type;
    r.shadowMap.enabled = on; sun.castShadow = on; r.shadowMap.type = type;   // castShadow: the lights' state, the programs follow
    if (sun.shadow.mapSize.x !== px) { sun.shadow.mapSize.set(px, px); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    r.shadowMap.needsUpdate = true;
    if (refilter) this.scene.traverse((o) => { for (const m of [].concat(o.material ?? [])) m.needsUpdate = true; });
  }

  /** The city changed (built, a model came in): its shadows are drawn again on the next frame. */
  reshade() { this.renderer.shadowMap.needsUpdate = true; }

  /** Matches the canvas's own pixel size; the renderer never restyles the canvas. */
  fit() {
    const w = this.canvas.width, h = this.canvas.height, size = this.renderer.getSize(new THREE.Vector2());
    if (size.x === w && size.y === h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  /** The sun's shadows cover this world box {minX, maxX, minZ, maxZ} (the whole city). */
  shadeArea(a) {
    const cx = (a.minX + a.maxX) / 2, cz = (a.minZ + a.maxZ) / 2, r = Math.hypot(a.maxX - a.minX, a.maxZ - a.minZ) / 2;
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position.set(cx, 0, cz).addScaledVector(this.sunDir, 2 * r);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 1; cam.far = 4 * r;
    cam.updateProjectionMatrix();
  }

  /** The fog for a camera `farther` metres beyond its usual distance (0: as the config). */
  fogFor(fog, farther) {
    const f = this.scene.fog, k = Math.max(0, farther);
    f.near = fog.nearM + k; f.far = fog.farM + k;
  }

  draw() { this.fit(); this.renderer.render(this.scene, this.camera); }

  dispose() { this.renderer.dispose(); }
}
