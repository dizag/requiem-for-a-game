// render-three-city/fx/fx.js — the effects: watches the View for what just happened (fx-watch.js)
// and starts the matching effects from a table (event kind -> makers); keeps the speed trails of
// the heroes as they move and the electric aura of the heroes on power. Every effect is { update(dt) -> alive, dispose() } (one-shot, in metres),
// a trail { follow(motion|null, dt) -> alive, dispose() }. cfg: CITY_3D (its fx block).
// On the first frame one of each is made ahead, hidden, so its shaders are built early (fx-warm.js).
import { FxKit } from "./fx-kit.js";
import { FxWatch } from "./fx-watch.js";
import { MAKERS, makeTrail, makeAura } from "./fx-table.js";
import { warmFx } from "./fx-warm.js";

export class Fx {
  /** @param {THREE.Scene} scene  @param {Object} cfg CITY_3D */
  constructor(scene, cfg) {
    this.cfg = cfg; this.kit = new FxKit(scene, cfg); this.watch = new FxWatch(cfg.fx.gapTicks); this.live = []; this.trails = new Map(); this.auras = new Map();
  }

  /**
   * One frame. at: { hero(id) -> motion|null, ghostColor(ci) -> 0xRRGGBB }; motion: the boat as drawn, { x, y, z, vx, vz, yaw } (metres, m/s, rad).
   */
  update(view, dt, camera, heightPx, at) {
    this.kit.frame(camera, heightPx); this.kit.step(dt);
    this.warm ??= warmFx(this.kit, this.cfg.fx, { makers: MAKERS, lasting: [makeTrail, makeAura] });   // first frame: one of each, hidden (fx-warm.js)
    for (const ev of this.watch.step(view)) this.#start(this.#inMetres(ev, at));
    this.live = this.live.filter((e) => e.update(dt) || (e.dispose(), false));
    this.#trails(view, dt, at);
    this.#auras(view, dt, at);
  }

  // an event in cells -> metres, with the heights the actors fly at
  #inMetres(ev, at) {
    const { cellM, hero, ghost } = this.cfg, m = (c) => c * cellM, ground = this.cfg.decal.liftM;
    const base = { ...ev, x: m(ev.x ?? ev.x1), z: m(ev.y ?? ev.y1), ground };
    const height = { blast: ground, zap: ghost.hoverM, appear: hero.hoverM, leave: hero.hoverM, jump: hero.hoverM };
    const extra = { zap: () => ({ color: at.ghostColor(ev.ci) }),
                    jump: () => ({ from: { x: m(ev.x0), z: m(ev.y0) } }),
                    blast: () => ({ cells: ev.cells.map((c) => ({ x: m(c.x), z: m(c.y) })) }) };
    return { ...base, y: height[ev.kind], ...(extra[ev.kind]?.() ?? {}) };
  }

  #start(ev) { for (const make of MAKERS[ev.kind] ?? []) this.live.push(make(this.kit, ev, this.cfg.fx)); }

  // a trail per living hero, shown while it moves faster than trail.minMps (bigger on a boost); one that stops (or is
  // gone) fades out by itself, then goes
  #trails(view, dt, at) {
    const min = this.cfg.fx.trail.minMps, moving = (m) => m && Math.hypot(m.vx, m.vz) >= min ? m : null;
    const boost = new Set(this.watch.boosted(view));
    this.#keep(this.trails, this.watch.trailed(view), () => makeTrail(this.kit, this.cfg.fx), (id) => moving(at.hero(id)), dt, (id) => boost.has(id));
  }

  // an aura per hero on power; it fades out when the power ends
  #auras(view, dt, at) {
    this.#keep(this.auras, this.watch.powered(view), () => makeAura(this.kit, this.cfg.fx), (id) => at.hero(id), dt);
  }

  // one lasting effect per id in ids (made by make), fed its boat (or null) and extra(id) each frame;
  // gone when done
  #keep(map, ids, make, boat, dt, extra = () => undefined) {
    const on = new Set(ids);
    for (const id of on) if (!map.has(id)) map.set(id, make());
    for (const [id, e] of map) if (!e.follow(on.has(id) ? boat(id) : null, dt, extra(id))) { e.dispose(); map.delete(id); }
  }

  dispose() {
    for (const e of this.live) e.dispose();
    for (const t of [...this.trails.values(), ...this.auras.values()]) t.dispose();
    this.warm?.dispose(); this.warm = null;
    this.live = []; this.trails.clear(); this.auras.clear(); this.kit.dispose();
  }
}
