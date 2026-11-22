// artifacts — artifacts spec 2026-11-22 (plan Task 5): the plugin shell.
// The layer (layer.js) holds the backpacks, the floor and the bombs; the
// intent rows (tables.json):
//   next (units.js INTENT code 5), state artsOn: selectNext, the next
//        backpack slot (pack.js nextSel; 0 for an empty pack);
//   use  (code 4), state useOk (artUse and the selected slot has a use):
//        useSelected (effects.js), a turn back when nothing happened;
//        state useBack (artUse, not useOk): turnBack.
// Task 6 rows (effects.js): lifecycle hero.hurt (artsOn) absorbHit, the
// selected shield takes what it blocks; timers world.tick (artsOn) artTick;
// speed hero.pace (artFast: a running dash or a selected speed) mulArt,
// k times the larger % (base 100).
// Until Task 7 the bombs plugin is registered too and answers use (dropOk /
// dropBack). The walk runs the rows of every active state, so artUse holds
// only in a world without the bombs layer (!bombsLoaded): with bombs every
// use stays the bombs plugin's, unchanged (an armed hero drops and does not
// turn). Task 7 removes bombs and the bombsLoaded check.
// Pure: no DOM, no Math.random, no time.
import tables from "./tables.json" with { type: "json" };
import { CATALOG } from "./catalog.js";
import { nextSel, clampSel } from "./pack.js";
import { artifactsLayer, artOf, packOf } from "./layer.js";
import { BASE_PCT, canUse, useSelected, absorbHit, pacePct, artTick } from "./effects.js";
import { INTENT_METHODS } from "../../core/machine/intent.js";
import { CONV } from "../../config/numbers.js";
import { PERMILLE } from "../../core/units.js";

// the checks the states name (pure fn(w, o)):
//   hasArtifacts the world runs the artifacts layer (the state artsOn);
//   bombsLoaded  the world runs the bombs plugin's layer (Task 7 drops it);
//   artUsable    the hero's selected slot has a use;
//   artPaced     the hero has a running dash or a selected speed.
const checks = {
  hasArtifacts: (w) => artOf(w) !== null,
  bombsLoaded:  (w) => Boolean(w.layerState && w.layerState.bombs),
  artUsable:    (w, h) => artOf(w) !== null && canUse(w, h),
  artPaced:     (w, h) => artOf(w) !== null && pacePct(w, h) > BASE_PCT,
};

// by "the use happened": nothing more, or the base turn back
const USED = {
  true:  (acc) => acc,
  false: (acc, env) => INTENT_METHODS.turnBack(acc, env),
};

// the machine's methods (contract fn(acc, env, ...args) -> acc)
const methods = {
  // intent artsOn hero next: the next slot, from the clamped selection
  selectNext(acc, { world: w, subject: h }){
    const p = packOf(w, h), s = artOf(w);
    s.sel[h.id] = nextSel(p, clampSel(p, s.sel[h.id] ?? 0));
    return acc;
  },
  // intent useOk hero use: the selected slot's use; nothing happened: back
  useSelected: (acc, env) => USED[useSelected(env.world, env.subject)](acc, env),
  // lifecycle hero.hurt: the amount left over after the selected shield
  absorbHit: (acc, { world: w, subject: { hero, amount, source } }) =>
    absorbHit(w, hero, source, acc ?? amount),
  // timers world.tick: the selected timed slots and the dashes
  artTick: (acc, { world: w }) => { artTick(w); return acc; },
  // speed hero.pace: k times the hero's artifact speed (% -> ‰)
  mulArt: (acc, { world: w, subject: h }) =>
    ({ ...acc, k: (acc.k * CONV.speedPct(pacePct(w, h)) / PERMILLE) | 0 }),
};

// the plugin's own version, joined with the catalog's sum: the layer checks
// slot types against CATALOG.types (no numbers rows), so the rows reach
// the rules id (sessionHash: id@version) through here
const VERSION = 1;
const versionFor = (cat) => VERSION + ":" + cat.sum.toString(16);

export default {
  id: "artifacts", version: versionFor(CATALOG),
  layers: [artifactsLayer],
  kinds: [],
  tables,
  methods,
  checks,
  templates: [],
  hooks: {},
};

export { versionFor };
