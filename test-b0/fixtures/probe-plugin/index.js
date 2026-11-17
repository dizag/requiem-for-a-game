// probe-plugin — a TEST-ONLY plugin (net §8.1, siege Task 11): the
// encapsulation proof. A new plugin brings a layer, a command, a world
// option and a seat rule, and rides the protocol with no change to
// net-server.js, src/adapters/net-relay/* or src/app/loop.js. Never in
// STD_PLUGINS or REGISTRY: the page loads it only behind ?plugins=probe
// (src/plugins/index.js TEST_PLUGINS), the relay only via PAC_TEST_PLUGINS.
// (package.json here marks this folder ESM: the repo root is commonjs and
// the relay require()s this file.)
//  * layer `probe` {n}: in serialize and in its checksum (so in w.wireHash);
//  * world option `probeStart`: the starting n (an integer 0..PROBE_MAX,
//    default 0; anything else throws, so the relay refuses the worldOpts);
//  * command {k:"probeSet", n}: sets n; seat 1 only (seats count from 0,
//    seat 0 is the room's creator), every other seat is ignored;
//  * a seat "in" (state machine Task 12: the seats layer's row under the
//    state probeSeat, which always holds while this plugin is loaded, with
//    its claim row; was the hook onSeatIn): the hero enters on the first
//    open cell, scanning rows from the top-left, that no other live hero
//    stands on.
// devSkew(w) is a dev hook for the gate: it changes this layer on one tab
// only, a forced divergence the H check must catch and attribute to
// `probe`. Pure otherwise: no DOM, no time, no Math.random.
import { sumOf } from "../../../src/core/hash.js";

const PROBE_MAX = 1000000;
const okN = (v) => Number.isInteger(v) && v >= 0 && v <= PROBE_MAX;

function startOf(w){
  const v = w.opts ? w.opts.probeStart : undefined;
  if (v === undefined) return 0;
  if (!okN(v)) throw new Error("probeStart: expected an integer 0.." + PROBE_MAX + ", got " + JSON.stringify(v));
  return v;
}

const probeLayer = {
  id: "probe", kind: "EVENT", deps: [],
  init(w){ w.layerState.probe = { n: startOf(w) }; },
  serialize(w){ return { n: w.layerState.probe.n }; },
  check(w, d){
    if (!d || !okN(d.n)) throw new Error("restore: invalid layer probe");
  },
  restore(w, d){ w.layerState.probe = { n: d.n }; },
  checksum(w){ return sumOf(probeLayer.serialize(w)); },
};

const cmds = {
  probeSet: {
    check(w, seat, c){ return seat === 1 && okN(c.n); },
    apply(w, seat, c){ w.layerState.probe.n = c.n; },
  },
};

// the first open cell from the top-left with no other live hero on it
function firstFree(w, seat){
  const S = w.SCALE;
  for (let y = 0; y < w.ROWS; y++)
    for (let x = 0; x < w.COLS; x++){
      if (!w.cell(x, y)) continue;
      if (w.heroes.some((o, i) => i !== seat && o.alive &&
                        Math.round(o.x / S) === x && Math.round(o.y / S) === y)) continue;
      return [x, y];
    }
  return null;
}

// the seats layer's method (contract fn(acc, env) -> acc; subject
// {hero, seat, kind})
const methods = {
  probeSeatIn(acc, { world: w, subject }){
    const h = subject.hero, p = firstFree(w, subject.seat);
    if (p){ h.x = p[0] * w.SCALE; h.y = p[1] * w.SCALE; }
    h.alive = true; h.moving = false;
    return acc;
  },
};
const tables = {
  states: { probeSeat: [] },
  seats: { probeSeat: { hero: { in: [["probeSeatIn"]] }, claim: { in: [["claim"]] } } },
};

// dev only (the gate's forced divergence): this tab's probe layer moves on
function devSkew(w){ w.layerState.probe.n += 1; }

export { devSkew, firstFree };
export default {
  id: "probe", version: 1,
  dims: [], layers: [probeLayer], kinds: [], rules: [],
  actions: {}, templates: [], hooks: {}, cmds, tables, methods,
};
