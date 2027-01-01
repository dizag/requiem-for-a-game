// render-three-city/engine-rig.js — a boat's tilting engines as things on the scene: it takes each
// engine's moving parts out of the loaded model (before static-batch.js melts the still ones together) and
// hangs them on their axle, so they can be turned. It knows the model's part names (cfg: CITY_3D.hero.engines:
// pivot + corner is the axle, which stays; parts + corner move; sides: corner -> +1 left, -1 right) and
// nothing of the game: the angles come from engine-aim.js.
//   takeEngines(model, cfg) -> { attach(): hangs them back on the model, dispose() }
//   enginesOf(body, cfg)    -> [{ side, turn(rad) }] of one boat (a copy of the model, or a marker: none)
import * as THREE from "three";
import { freeShapes } from "./free-own.js";

const NAME = "engine:";

// one engine: its parts' points measured from the middle of its axle, in the model's own axes
function hang(model, back, corner, { pivot, parts }) {
  const axle = model.getObjectByName(pivot + corner), engine = new THREE.Group();
  new THREE.Box3().setFromObject(axle, true).applyMatrix4(back).getCenter(engine.position);
  engine.name = NAME + corner;
  for (const o of parts.map((p) => model.getObjectByName(p + corner))) {
    o.geometry = o.geometry.clone().applyMatrix4(back.clone().multiply(o.matrixWorld)).translate(...engine.position.clone().negate());
    o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1);
    engine.add(o);
  }
  return engine;
}

export function takeEngines(model, cfg) {
  model.updateMatrixWorld(true);
  const back = model.matrixWorld.clone().invert();
  const engines = Object.keys(cfg?.sides ?? {}).map((corner) => hang(model, back, corner, cfg));
  return {
    attach() { if (engines.length) model.add(...engines); },
    dispose() { engines.forEach(freeShapes); },
  };
}

export function enginesOf(body, cfg) {
  return Object.entries(cfg?.sides ?? {}).flatMap(([corner, side]) => {
    const engine = body.getObjectByName(NAME + corner);
    return engine ? [{ side, turn: (rad) => { engine.rotation.z = rad; } }] : [];   // the bow is -X: a turn about +Z blows the jet back
  });
}
