// opts-probe — a TEST-ONLY plugin (net §6.8 envelope tests, Task 7). Never in
// REGISTRY: the relay loads it only via PAC_TEST_PLUGINS, a test passes it to
// createWorld as an object. Its layer `probe` keeps w.opts.probe — a world
// option the core and the relay know nothing about — as state: it is in
// serialize and in the checksum (so in w.wireHash), and restore refuses a
// snap whose probe differs from this world's own w.opts.probe. A world built
// without the option holds null. Pure: no DOM, no time, no Math.random.
import { sumOf } from "../../src/core/hash.js";

const own = (w) => (w.opts && w.opts.probe !== undefined ? w.opts.probe : null);

const probeLayer = {
  id: "probe", kind: "EVENT", deps: [],
  init(w){ w.layerState.probe = { v: own(w) }; },
  serialize(w){ return { v: w.layerState.probe.v }; },
  check(w, d){
    if (!d || !("v" in d)) throw new Error("restore: невалиден пласт probe");
    if (JSON.stringify(d.v) !== JSON.stringify(own(w)))
      throw new Error("restore: probe " + JSON.stringify(d.v) + " ≠ " + JSON.stringify(own(w)));
  },
  restore(w, d){ w.layerState.probe = { v: d.v }; },
  checksum(w){ return sumOf(probeLayer.serialize(w)); },
};

export default {
  id: "opts-probe", version: 1,
  dims: [], layers: [probeLayer], kinds: [], rules: [],
  actions: {}, templates: [], hooks: {}, cmds: {},
};
