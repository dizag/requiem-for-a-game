// showcase/ship/ship-page.js — puts the page together: the stage, the ship, the turning by hand and the controls.
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CITY_3D } from "../../src/config/city-3d.js";
import { PLAYER_PAL } from "../../src/core/sim/palette.js";
import { SHIP_PAGE } from "./config.js";
import { TEXT } from "./lang-en.js";
import { ShipStage } from "./ship-stage.js";
import { loadShip } from "./ship-model.js";
import { bindControls } from "./ship-controls.js";

const $ = (id) => document.getElementById(id);
const canvas = $("ship"), status = $("status");

for (const el of document.querySelectorAll("[data-text]")) el.textContent = TEXT[el.dataset.text];
canvas.ariaLabel = TEXT.view;

function orbit(camera, { target, minDist, maxDist, maxPolarDeg }) {
  const o = new OrbitControls(camera, canvas);
  o.target.set(...target);
  Object.assign(o, { enableDamping: true, enablePan: false, minDistance: minDist, maxDistance: maxDist,
                     maxPolarAngle: maxPolarDeg * Math.PI / 180, autoRotateSpeed: SHIP_PAGE.spin.degPerS / 6 });   // 1 = 6 degrees a second
  return o;
}

const TURNS = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

function turnByKeys(ship, { stepDeg }) {
  const step = stepDeg * Math.PI / 180;
  canvas.addEventListener("keydown", (e) => {
    const turn = TURNS[e.key];
    if (!turn) return;
    e.preventDefault();
    ship.rotation.y -= turn[0] * step;
    ship.rotation.x = Math.max(-0.6, Math.min(0.6, ship.rotation.x + turn[1] * step));
  });
}

async function open() {
  const stage = new ShipStage(canvas, SHIP_PAGE), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ship = await loadShip(new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), CITY_3D.hero, SHIP_PAGE);
  const turn = orbit(stage.camera, SHIP_PAGE.camera), { bob } = SHIP_PAGE;
  stage.scene.add(ship.root);
  turnByKeys(ship.root, SHIP_PAGE.keys);
  bindControls({ form: $("controls"), colours: $("colours"), swatch: $("swatch"), tilt: $("tilt"), spin: $("spin") },
    { palette: PLAYER_PAL, names: TEXT.colourNames, tilt: SHIP_PAGE.tilt, spinning: !calm },
    { paint: ship.paint, tilt: ship.tilt, spin: (on) => { turn.autoRotate = on; } });
  new ResizeObserver(() => stage.size(canvas.clientWidth, canvas.clientHeight, Math.min(devicePixelRatio, SHIP_PAGE.maxDpr))).observe(canvas);
  let last = performance.now();
  const frame = (now) => {   // a hidden tab gets no frames: nothing runs there
    if (!calm) ship.root.position.y = Math.sin(now / 1000 / bob.periodS * 2 * Math.PI) * bob.units;
    turn.update(Math.min(0.1, (now - last) / 1000));
    last = now;
    stage.draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  status.textContent = "";
}

open().catch((e) => { console.error(e); status.textContent = TEXT.failed; });
