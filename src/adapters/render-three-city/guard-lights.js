// render-three-city/guard-lights.js — the police lights on the guards: two
// domes on the hull, red and blue, each with a soft light round it. No lights
// of the scene, and all guards together are two draw calls: the domes one
// instanced mesh, the glows one cloud of points. They belong to the ghosts'
// layer but not to a ghost's model, whose colour and fading never touch them.
// Who is lit comes from the page (ghosts.js hands it on), when a lamp flashes
// from guard-beat.js; o: config/city-guard-lights.js (null: none).
import * as THREE from "three";
import { flashesAt, startPower, stepPower } from "./guard-beat.js";

const WHITE = new THREE.Color(0xffffff);
const RGBA = 4, XYZ = 3;

/** The lights for this look, or nothing at all where it has none. */
export function guardLightsOf(scene, o) { return o ? new GuardLights(scene, o) : new NoLights(); }

class NoLights {
  seat() {}
  update() {}
  dispose() {}
}

function glowTexture(px = 64) {
  const c = document.createElement("canvas"); c.width = c.height = px;
  const x = c.getContext("2d"), g = x.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.2, "rgba(255,255,255,0.6)");
  g.addColorStop(0.5, "rgba(255,255,255,0.2)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, px, px);
  return new THREE.CanvasTexture(c);
}

// the points' shader with two changes: a point has the depth of one nearM closer to the eye (its
// place stays), and its size is true metres (three leaves the lens's angle out of a point's size)
const PLACED = "#include <project_vertex>", SIZED = "#include <fog_vertex>";
const nearer = (shader, m) => shader.replace(PLACED, PLACED + `
  vec4 front = projectionMatrix * (mvPosition + vec4(0.0, 0.0, ${m.toFixed(1)}, 0.0));
  gl_Position.z = front.z / front.w * gl_Position.w;`).replace(SIZED, SIZED + `
  gl_PointSize *= projectionMatrix[1][1];`);

// where each lamp sits: on the topmost point of the hull under it (or beside
// it, where the model is narrower); the model as it hangs in its holder
function seatsOn(model, { lamps, body }) {
  model.updateMatrixWorld(true);
  const top = new THREE.Box3().setFromObject(model).max.y + 1, down = new THREE.Vector3(0, -1, 0);
  const hullAt = (x, z) => new THREE.Raycaster(new THREE.Vector3(x, top, z), down).intersectObject(model, true)[0]?.point;
  const middle = hullAt(0, 0) ?? new THREE.Vector3(0, top - 1, 0);
  return lamps.map(({ sideM, aheadM }) => {
    const p = hullAt(sideM, aheadM) ?? new THREE.Vector3(sideM, middle.y, aheadM);
    p.y -= body.sinkM;
    return p;
  });
}

export class GuardLights {
  /** @param {THREE.Scene} scene  @param {Object} o CITY_GUARD_LIGHTS */
  constructor(scene, o) {
    this.scene = scene; this.o = o; this.t = 0; this.seats = null; this.room = 0;
    this.colors = o.lamps.map((l) => new THREE.Color(l.color));
    this.domeGeo = new THREE.SphereGeometry(o.body.radiusM, 12, 6, 0, 2 * Math.PI, 0, Math.PI / 2);
    this.domeMat = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.tex = glowTexture();
    this.glowMat = new THREE.PointsMaterial({ map: this.tex, size: o.glow.sizeM, vertexColors: true, transparent: true,
      depthWrite: false, toneMapped: false, blending: o.glow.add ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.glowMat.onBeforeCompile = (s) => { s.vertexShader = nearer(s.vertexShader, o.glow.nearM); };
    this.at = new THREE.Matrix4(); this.small = new THREE.Matrix4(); this.p = new THREE.Vector3(); this.c = new THREE.Color();
    this.#grow(1);
  }

  // room for so many guards; the old buffers go
  #grow(guards) {
    this.#drop();
    const n = guards * this.colors.length;
    this.room = guards;
    this.domes = new THREE.InstancedMesh(this.domeGeo, this.domeMat, n);
    this.domes.setColorAt(0, WHITE);           // makes the colours' buffer, so the shader is built with it
    this.glowGeo = new THREE.BufferGeometry();
    this.glowGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * XYZ), XYZ));
    this.glowGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * RGBA), RGBA));
    this.glows = new THREE.Points(this.glowGeo, this.glowMat);
    this.glows.renderOrder = 2;                // over the water's pools of light
    for (const m of [this.domes, this.glows]) { m.frustumCulled = false; m.visible = false; this.scene.add(m); }
  }

  #drop() {
    if (!this.domes) return;
    this.scene.remove(this.domes, this.glows);
    this.domes.dispose(); this.glowGeo.dispose();
  }

  /** The guards' model, as it hangs in each one's holder: the lamps' places on it. */
  seat(model) { this.seats = seatsOn(model, this.o); }

  /** @param {Array<{tilt:THREE.Object3D, shown:boolean, lit:boolean, lights?:Object}>} guards  each
   *    keeps its own `lights` (how far on they are)  @param {number} dt seconds */
  update(guards, dt) {
    const { beat, power } = this.o;
    this.t += dt;
    for (const g of guards) g.lights = g.shown ? stepPower(g.lights ?? startPower(), g.lit, dt, power) : startPower();
    const on = this.seats ? guards.filter((g) => g.lights.v > 0) : [];
    this.domes.visible = this.glows.visible = on.length > 0;
    if (!on.length) return;
    if (on.length > this.room) { this.#grow(guards.length); this.domes.visible = this.glows.visible = true; }
    const flashes = flashesAt(this.t, this.colors.length, beat);
    on.forEach((g, i) => {
      g.tilt.updateWorldMatrix(true, false);
      flashes.forEach((light, k) => this.#lamp(i * flashes.length + k, g, k, light));
    });
    const n = on.length * flashes.length;
    this.domes.count = n; this.glowGeo.setDrawRange(0, n);
    for (const a of [this.domes.instanceMatrix, this.domes.instanceColor, ...Object.values(this.glowGeo.attributes)]) a.needsUpdate = true;
  }

  // lamp k of a guard, as the n-th of all: the dome rises out of the hull as the lights come on
  #lamp(n, g, k, light) {
    const { body, glow } = this.o, seat = this.seats[k], v = g.lights.v;
    this.small.makeScale(v, v, v).setPosition(seat);
    this.domes.setMatrixAt(n, this.at.multiplyMatrices(g.tilt.matrixWorld, this.small));
    this.c.copy(this.colors[k]).multiplyScalar(body.dark + (1 - body.dark) * light).lerp(WHITE, body.white * light);
    this.domes.setColorAt(n, this.c);
    this.p.copy(seat).setY(seat.y + glow.liftM).applyMatrix4(g.tilt.matrixWorld);
    const { position, color } = this.glowGeo.attributes, c = this.colors[k];
    position.setXYZ(n, this.p.x, this.p.y, this.p.z);
    color.setXYZW(n, c.r, c.g, c.b, glow.power * light * v);
  }

  dispose() { this.#drop(); this.domeGeo.dispose(); this.domeMat.dispose(); this.glowMat.dispose(); this.tex.dispose(); }
}
