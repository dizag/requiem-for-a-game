// The effects' event watch (render-three-city/fx/fx-watch.js): what just happened between two Views.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FxWatch } from "../src/adapters/render-three-city/fx/fx-watch.js";
import { CITY_3D } from "../src/config/city-3d.js";

const view = (o = {}) => ({ heroes: o.heroes ?? [{ id: 0, x: 1, y: 1, alive: true }], ghosts: o.ghosts ?? [{ ci: 0, x: 4, y: 4, eaten: false }],
                            plugins: { artifacts: { bombs: o.bombs ?? [], flames: o.flames ?? [], jumps: o.jumps ?? [], fast: o.fast ?? [] } } });

test("the first View starts nothing; a bomb gone into flames is a blast with its cross", () => {
  const w = new FxWatch();
  assert.deepEqual(w.step(view({ bombs: [{ x: 5, y: 5, fuse: 1 }] })), []);
  const ev = w.step(view({ flames: [{ x: 5, y: 5 }, { x: 6, y: 5 }, { x: 5, y: 4 }, { x: 9, y: 9 }] }));
  assert.deepEqual(ev, [{ kind: "blast", x: 5, y: 5, cells: [{ x: 5, y: 5 }, { x: 6, y: 5 }, { x: 5, y: 4 }] }]);
  assert.deepEqual(w.step(view({ flames: [{ x: 5, y: 5 }] })), [], "once");
});

test("an eaten ghost, a downed hero and a new jump start once each", () => {
  const w = new FxWatch();
  w.step(view());
  const ev = w.step(view({ ghosts: [{ ci: 2, x: 3, y: 3, eaten: false }, { ci: 0, x: 4, y: 4, eaten: true }],
                           heroes: [{ id: 0, x: 1, y: 2, alive: false }], jumps: [{ id: 0, x0: 1, y0: 1, x1: 1, y1: 3, tick: 9 }] }));
  assert.deepEqual(ev.map((e) => e.kind), ["zap", "leave", "jump"]);
  assert.deepEqual(ev[0], { kind: "zap", x: 4, y: 4, ci: 0 });
  assert.deepEqual(w.step(view({ ghosts: [{ ci: 0, x: 4, y: 4, eaten: true }], heroes: [{ id: 0, x: 1, y: 2, alive: false }],
                                 jumps: [{ id: 0, x0: 1, y0: 1, x1: 1, y1: 3, tick: 9 }] })), []);
  const hs = { heroes: [{ id: 1, alive: true, pow: 9 }, { id: 2, alive: false, pow: 5 }, { id: 3, alive: true, pow: 0 }] };
  assert.deepEqual(w.trailed(hs), [1, 3]);
  assert.deepEqual(w.powered(hs), [1]);
  assert.deepEqual(w.boosted({ ...hs, ...view({ fast: [3] }), heroes: hs.heroes }), [3, 1]);
});

test("an eaten ghost sent home the same tick breaks where it was hit, not at home", () => {
  const w = new FxWatch();
  w.step(view({ ghosts: [{ ci: 1, x: 7, y: 2, eaten: false }] }));
  const ev = w.step(view({ ghosts: [{ ci: 1, x: 13, y: 11, eaten: true }] }));
  assert.deepEqual(ev, [{ kind: "zap", x: 7, y: 2, ci: 1 }]);
});

// owner 2027-01-01: a ship that appears or leaves makes a shockwave
const ships = (heroes, inside = []) => ({ heroes, ghosts: [], plugins: { gates: { gates: [], ships: inside, guards: [] } } });
const at = (x, y, o = {}) => ({ id: 0, x, y, alive: true, ...o });

test("a ship coming out of its portal appears once; while it waits inside there is nothing", () => {
  const w = new FxWatch();
  assert.deepEqual(w.step(ships([at(13, 15)], [0])), []);
  assert.deepEqual(w.step(ships([at(13, 15)], [0])), []);
  assert.deepEqual(w.step(ships([at(13, 15)])), [{ kind: "appear", x: 13, y: 15, id: 0 }]);
  assert.deepEqual(w.step(ships([at(13, 14)])), []);
});

test("a ship leaves where it was last seen, even when it is at the portal the same tick", () => {
  const gone = { down: ships([at(13, 15, { alive: false })]), anew: ships([at(13, 15)], [0]), out: ships([at(13, 15, { done: true })]), none: ships([]) };
  for (const [name, view] of Object.entries(gone)) {
    const w = new FxWatch();
    w.step(ships([at(3, 4)]));
    assert.deepEqual(w.step(view), [{ kind: "leave", x: 3, y: 4, id: 0 }], name);
  }
});

test("a ship that appears or leaves gets rings only: no fire, bolts, sparks or flash", () => {
  assert.deepEqual(Object.keys(CITY_3D.fx.shock.ship).sort(), ["lifeS", "rings"]);
  assert.deepEqual(Object.keys(CITY_3D.fx.blast), ["bomb"]);
});

test("another maze or a page back from sleep: nothing just happened, then it goes on", () => {
  const w = new FxWatch(40), v = (tick, ...a) => ({ tick, ...ships(...a) });
  w.step(v(100, [at(3, 4)]));
  assert.deepEqual(w.step(v(9000, [at(13, 15)], [0])), []);
  assert.deepEqual(w.step(v(9001, [at(13, 15)])).map((e) => e.kind), ["appear"]);
  assert.deepEqual(w.step(v(5, [])), []);
});

test("a new attempt sends the guards back inside: nobody ate them, no lightning", () => {
  const w = new FxWatch(), v = (attempt, eaten) => ({ heroes: [], plugins: {}, conquest: { attempt }, ghosts: [{ x: 1, y: 1, ci: 0, eaten }] });
  w.step(v(1, false));
  assert.deepEqual(w.step(v(2, true)), []);
  w.step(v(2, false));
  assert.deepEqual(w.step(v(2, true)).map((e) => e.kind), ["zap"]);
});
