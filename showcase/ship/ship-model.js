// showcase/ship/ship-model.js — the game's ship, loaded and dressed for a close look.
//   loadShip(loader, hero, cfg) -> { root, paint(css), tilt(share) }   share: 0 hovering .. 1 full speed
import * as THREE from "three";
import { takeEngines, enginesOf } from "../../src/adapters/render-three-city/engine-rig.js";
import { lightFlames } from "../../src/adapters/render-three-city/hero-flames.js";
import { paintOf } from "../../src/adapters/render-three-city/hero-paint-math.js";

const painted = (model, parts) => {
  const found = [];
  model.traverse((o) => { if (o.isMesh && Object.hasOwn(parts, o.material.name)) found.push(o); });
  return found;
};

// each painted part gets its own lacquered material, named as before: the paint finds it by that name
function lacquer(model, parts, { value: _, ...look }) {
  for (const o of painted(model, parts)) o.material = new THREE.MeshPhysicalMaterial({ name: o.material.name, ...look });
}

// in the middle of the stage, lengthUnits long
function fit(model, lengthUnits) {
  const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
  const scale = lengthUnits / size.x;
  model.scale.multiplyScalar(scale);
  model.position.sub(box.getCenter(new THREE.Vector3()).multiplyScalar(scale));
}

export async function loadShip(loader, hero, cfg) {
  const model = (await loader.loadAsync(cfg.modelBase + hero.boatUrl)).scene, root = new THREE.Group();
  const rig = takeEngines(model, hero.engines);
  rig.attach();
  lacquer(model, hero.paint.parts, cfg.hull);
  lightFlames(model, hero.flames);
  fit(model, cfg.lengthUnits);
  root.add(model);
  const engines = enginesOf(model, hero.engines), { hoverDeg, flyDeg } = hero.engines;
  return {
    root,
    paint(css) {
      for (const o of painted(model, hero.paint.parts)) {
        const rule = hero.paint.parts[o.material.name];
        const { color, scale } = paintOf(rule.color === undefined ? { value: cfg.hull.value } : rule, css, 1);
        o.material.color.set(color).multiplyScalar(scale);
      }
    },
    tilt(share) {
      const rad = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(hoverDeg, flyDeg, share));
      for (const e of engines) e.turn(rad);
    },
  };
}
