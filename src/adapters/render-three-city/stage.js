// render-three-city/stage.js — the WebGL drawing surface: renderer, scene, camera and the daylight.
// It follows the canvas's pixel size (the page sets canvas.width/height, view-mode/surface.js).
import * as THREE from "three";

export class Stage {
  constructor(canvas, cfg) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: cfg.gpu.antialias });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
    this.sun = sun; this.sunDir = new THREE.Vector3(...l.sunDir).normalize();
    this.scene.add(sun, sun.target);
    const fill = new THREE.DirectionalLight(l.fill.color, l.fill.power);   // no shadow: it only lifts the shade
    fill.position.set(...l.fill.dir);
    this.scene.add(fill);
  }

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
