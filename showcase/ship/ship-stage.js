// showcase/ship/ship-stage.js — the studio round the ship: renderer, camera, lights and the glow on the floor.
//   new ShipStage(canvas, cfg) -> { scene, camera, size(w, h, dpr), draw() }
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const lamp = ({ color, power, at }) => {
  const l = new THREE.DirectionalLight(color, power);
  l.position.set(...at);
  return l;
};

// a soft round light that fades out to the background
function floorGlow({ y, radius, color, opacity }) {
  const c = document.createElement("canvas"), g = c.getContext("2d");
  c.width = c.height = 512;
  const fade = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  for (let i = 0; i <= 16; i++) fade.addColorStop(i / 16, `rgb(255 255 255 / ${(Math.cos(Math.PI * i / 16) + 1) / 2})`);
  g.fillStyle = fade;
  g.fillRect(0, 0, 512, 512);
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(c), color, opacity, transparent: true, depthWrite: false, toneMapped: false }));
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = y;
  return disc;
}

export class ShipStage {
  #renderer;

  constructor(canvas, { camera, light, floor }) {
    this.#renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.#renderer.toneMapping = THREE.NeutralToneMapping;   // keeps the paint's own colour
    this.#renderer.toneMappingExposure = light.exposure;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(light.background);
    const room = new THREE.PMREMGenerator(this.#renderer);
    this.scene.environment = room.fromScene(new RoomEnvironment(), 0.03).texture;
    this.scene.environmentIntensity = light.room;
    room.dispose();
    this.scene.add(lamp(light.key), ...light.rims.map(lamp), floorGlow(floor));
    this.camera = new THREE.PerspectiveCamera(camera.fovDeg, 1, 0.1, 100);
    this.camera.position.set(...camera.from);
    this.camera.lookAt(...camera.target);
  }

  size(w, h, dpr) {
    this.#renderer.setPixelRatio(dpr);
    this.#renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // a tall window: step back in angle so the whole ship stays in
    this.camera.zoom = Math.min(1, this.camera.aspect / 1.25);
    this.camera.updateProjectionMatrix();
  }

  draw() { this.#renderer.render(this.scene, this.camera); }
}
