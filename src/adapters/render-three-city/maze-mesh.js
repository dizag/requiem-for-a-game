// render-three-city/maze-mesh.js — the maze as a city floor: open cells are streets with a canal
// down the middle, wall rectangles are low plinths — a block (houses stand on it, quarters.js),
// a park (the frame around the maze) or a quay (one cell thin).
// Rebuilt only when the maze itself changes; `rects` then holds the new wall rectangles.
import * as THREE from "three";
import { wallRects, kindOf, rectInMetres } from "./wall-rects.js";
import { plinthGlow } from "./plinth-glow.js";

export class MazeMesh {
  constructor(scene, cfg) { this.scene = scene; this.cfg = cfg; this.group = null; this.sig = ""; this.rects = []; }

  /** Builds the city floor for this View's maze; true when it was rebuilt. */
  update(view) {
    const sig = view.cols + "x" + view.rows + ":" + view.maze.join("");
    if (sig === this.sig) return false;
    this.sig = sig;
    this.#clear();
    this.group = new THREE.Group();
    this.rects = wallRects(view.maze, view.cols, view.rows);
    this.#ground(view);
    this.#streets(view);
    for (const [kind, spec] of Object.entries(this.cfg.plinths))
      this.#boxes(this.rects.filter((r) => kindOf(r, view.cols, view.rows) === kind), spec);
    this.scene.add(this.group);
    return true;
  }

  #ground({ cols, rows }) {
    const { cellM, ground } = this.cfg, m = ground.marginCells;
    const g = new THREE.Mesh(new THREE.PlaneGeometry((cols + 2 * m) * cellM, (rows + 2 * m) * cellM),
      new THREE.MeshLambertMaterial({ color: ground.color, transparent: ground.opacity < 1, opacity: ground.opacity, depthWrite: ground.opacity >= 1 }));
    g.rotation.x = -Math.PI / 2;
    g.position.set((cols - 1) * cellM / 2, 0, (rows - 1) * cellM / 2);
    g.receiveShadow = true;
    this.group.add(g);
  }

  /** A road tile per open cell (none when roadColor is null); the canal (none when canalColor is null): a pool in each cell's middle joined to open neighbours. */
  #streets(view) {
    const { cols, rows, maze } = view, open = (x, y) => x < cols && y < rows && maze[y * cols + x] !== 1;
    const c = this.cfg.cellM, { street } = this.cfg, cw = c * street.canalShare;
    const road = [], water = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (!open(x, y)) continue;
      road.push([x * c, y * c, c, c]);
      water.push([x * c, y * c, cw, cw]);
      if (open(x + 1, y)) water.push([(x + 0.5) * c, y * c, c, cw]);
      if (open(x, y + 1)) water.push([x * c, (y + 0.5) * c, cw, c]);
    }
    if (street.roadColor !== null) this.#tiles(road, street.roadColor, street.liftM);
    if (street.canalColor !== null) this.#tiles(water, street.canalColor, street.liftM + street.canalLiftM);
  }

  /** Flat tiles [cx, cz, w, d] in one colour, lying at height y. */
  #tiles(list, color, y) {
    if (!list.length) return;
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m = new THREE.Matrix4();
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color }), list.length);
    list.forEach(([x, z, w, d], i) => mesh.setMatrixAt(i, m.makeScale(w, 1, d).setPosition(x, y, z)));
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /** One box per rectangle, inset by spec.insetM, spec.heightM tall, its top in its own colour. */
  #boxes(rects, spec) {
    if (!rects.length) return;
    const mats = [spec.color, spec.color, spec.topColor, spec.color, spec.color, spec.color]
      .map((color) => new THREE.MeshLambertMaterial({ color }));
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mats, rects.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    rects.forEach((r, i) => {
      const b = rectInMetres(r, this.cfg.cellM), k = spec.insetM;
      p.set((b.minX + b.maxX) / 2, spec.heightM / 2, (b.minZ + b.maxZ) / 2);
      s.set(b.maxX - b.minX - 2 * k, spec.heightM, b.maxZ - b.minZ - 2 * k);
      mesh.setMatrixAt(i, m.compose(p, q, s));
    });
    mesh.receiveShadow = true; mesh.castShadow = true;
    this.group.add(mesh);
    if (spec.neon) this.#rims(rects, spec);
  }

  /** Each plinth's neon (spec.neon), drawn the way its `style` says (RIM_STYLES). */
  #rims(rects, spec) {
    const n = spec.neon, boxes = rects.flatMap((r) => RIM_STYLES[n.style](rectInMetres(r, this.cfg.cellM), spec, n));
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: n.color }), boxes.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    boxes.forEach(([x, y, z, w, h, d], i) => mesh.setMatrixAt(i, m.compose(p.set(x, y, z), q, s.set(w, h, d))));
    this.group.add(mesh);
    if (n.glow) this.group.add(plinthGlow(rects.map((r) => {
      const b = rectInMetres(r, this.cfg.cellM), k = spec.insetM - (n.outsetM ?? 0);
      return { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, hx: (b.maxX - b.minX) / 2 - k, hz: (b.maxZ - b.minZ) / 2 - k };
    }), n));
  }

  /** The maze leaves the scene; its shapes and materials are freed. */
  dispose() { this.#clear(); }

  #clear() {
    if (!this.group) return;
    this.scene.remove(this.group);
    this.group.traverse((o) => { o.geometry?.dispose(); [o.material ?? []].flat().forEach((m) => m.dispose()); });
    this.group = null;
  }
}

// how a plinth's neon is drawn, as boxes [x, y, z, w, h, d] for a rect b in metres:
//  band  - a band round its foot, outsetM wider, topShare of its height tall (the blocks: their
//          towers hide their tops anyway);
//  frame - a line round its top, frameM wide, liftM over it, so the whole outline shows from above
//          (the thin walls round the ghosts' house; owner 2026-12-12: "the whole outline doesn't show")
const RIM_STYLES = {
  band(b, spec, n) {
    const k = spec.insetM - n.outsetM, h = spec.heightM * n.topShare;
    return [[(b.minX + b.maxX) / 2, h / 2, (b.minZ + b.maxZ) / 2, b.maxX - b.minX - 2 * k, h, b.maxZ - b.minZ - 2 * k]];
  },
  frame(b, spec, n) {
    const x0 = b.minX + spec.insetM, x1 = b.maxX - spec.insetM, z0 = b.minZ + spec.insetM, z1 = b.maxZ - spec.insetM;
    const f = n.frameM, y = spec.heightM + n.liftM, t = n.liftM, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    return [[cx, y, z0 + f / 2, x1 - x0, t, f], [cx, y, z1 - f / 2, x1 - x0, t, f],
            [x0 + f / 2, y, cz, f, t, z1 - z0 - 2 * f], [x1 - f / 2, y, cz, f, t, z1 - z0 - 2 * f]];
  },
};
