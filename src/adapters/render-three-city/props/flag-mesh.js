// render-three-city/props/flag-mesh.js — a tower's flag standing up in the city (owner 2026-12-12:
// "the flags stand like 3D in the 3D"): a metal pole with a knob and a pennant in its owner's
// colour (grey while nobody holds it) waving in the wind, turned to face the camera so it never
// shows its edge. A flag still to take has a beacon pulsing under it (beacon.js).
//   cfg: CITY_3D.props.flag — poleM, poleR, poleColor, knobR, wM, hM, segments, wave {ampM, hz, waves}
import * as THREE from "three";
import { Beacon } from "./beacon.js";

// a pennant along +x from the pole, its tip at wM: a strip of triangles, segments long
function pennantGeo(f) {
  const n = f.segments, pos = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const x = i / n * f.wM, h = f.hM / 2 * (1 - i / n);
    pos.push(x, h, 0, x, -h, 0);
  }
  for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export class FlagMesh {
  /** @param {Object} props CITY_3D.props */
  constructor(props) {
    const f = props.flag; this.f = f; this.group = new THREE.Group(); this.css = null;
    const metal = new THREE.MeshStandardMaterial({ color: f.poleColor, metalness: 0.7, roughness: 0.3 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(f.poleR, f.poleR * 1.3, f.poleM, 10), metal);
    pole.position.y = f.poleM / 2;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(f.knobR, 12, 8), metal.clone());
    knob.position.y = f.poleM + f.knobR * 0.6;
    // unlit, not tone-mapped: the exact colour of the world map's square (owner 2026-12-12: the map and
    // the flags differed — the city's coloured lights tinted a lit cloth)
    this.cloth = new THREE.Mesh(pennantGeo(f), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }));
    this.cloth.position.set(f.poleR, f.poleM - f.hM / 2 - f.knobR, 0);
    this.mast = new THREE.Group(); this.mast.add(pole, knob, this.cloth);
    this.beacon = new Beacon(props.beacon, 0xffffff);
    this.group.add(this.mast, this.beacon.group);
  }

  /** css: the flag's colour as the 2D draws it; todo: still to take (the beacon pulses) */
  paint(css, todo) {
    if (this.css !== css) {
      this.css = css;
      const m = this.cloth.material; m.color.setStyle(css);
      this.beacon.paint(m.color);
    }
    this.beacon.group.visible = todo;
  }

  /** @param {number} t seconds  @param {number} yaw the turn that faces the camera */
  step(t, yaw) {
    this.mast.rotation.y = yaw;
    const w = this.f.wave, p = this.cloth.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), k = x / this.f.wM;
      p.setZ(i, w.ampM * k * Math.sin(t * Math.PI * 2 * w.hz - k * Math.PI * 2 * w.waves));
    }
    p.needsUpdate = true;
    if (this.beacon.group.visible) this.beacon.step(t);
  }
}
