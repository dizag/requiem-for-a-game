// artifacts — artifacts spec 2026-11-22 (plan Task 5): the plugin shell.
// The layer (layer.js) holds the backpacks, the floor and the bombs; the
// intent rows (tables.json):
//   next (units.js INTENT code 5), state artsOn: selectNext, the next
//        backpack slot (pack.js nextSel; 0 for an empty pack);
//   use  (code 4), state useOk (artsOn and the selected slot has a use):
//        useSelected (effects.js), a turn back when nothing happened;
//        state useBack (artsOn, not useOk): turnBack.
// Task 6 rows (effects.js): lifecycle hero.hurt (artsOn) absorbHit, the
// selected shield takes what it blocks; timers world.tick (artsOn) artTick;
// speed hero.pace (artFast: a running dash or a selected speed) mulArt,
// k times the larger % (base 100).
// Task 7 (the bombs plugin merged in, fuse.js): timers world.tick (artsOn)
// runs burnDown, fuseDown, detonate, flameHits after artTick; hooks
// onReset / onOwned clear the bombs, flames and hits (the packs stay).
// Task 8 (floor.js), the floor piles: timers world.schedule (artRoom:
// artsOn and fewer piles than artifacts.spawn.onMap) every
// artifacts.spawn.every runs spawnArtifact, which asks the spawn row
// world.artifact (placePickup, kind "artifact"); a pile cell is claimed by
// the spawn row cell.kind (artCell: artKind "artifact"), so heroAtCenter
// fires `enterCell hero artifact`: takeArtifact. Heroes move in index
// order: of two on one pile in one tick the lower index takes first. Hook
// onHeroDie scatterPack; onReset / onOwned also clear the floor.
// Task 9 (relay-cmds.js): the relay's kit / give carry the pack (shared
// with mission's rescue); timers world.tick (artsOn) runs tellPacks last,
// {k:"pack"} for every hero whose pack or hp changed; onHeroDie tells the
// scattered pack at once; onEnd tells them all on the tick the run ends.
// viewData: the bombs, flames and floor piles for view.js, and the HUD's
// bomb count per hero (the pack's bombs slot).
// Pure: no DOM, no Math.random, no time.
import tables from "./tables.json" with { type: "json" };
import { CATALOG, versionFor } from "./catalog.js";
import { nextSel, clampSel } from "./pack.js";
import { artifactsLayer, artOf, packOf } from "./layer.js";
import { BASE_PCT, canUse, useSelected, absorbHit, pacePct, artTick } from "./effects.js";
import { burnDown, fuseDown, detonate, flameHits, clearBombs } from "./fuse.js";
import { spawnArtifact, takeArtifact, scatterPack, clearFloor } from "./floor.js";
import { relayCmds, tellPack, tellPacks } from "./relay-cmds.js";
import { upgradeSnap } from "./upgrade.js";
import { keyXY } from "../../core/machine/util.js";
import { INTENT_METHODS } from "../../core/machine/intent.js";
import { CONV } from "../../config/numbers.js";
import { PERMILLE } from "../../core/units.js";

// the checks the states name (pure fn(w, o)):
//   hasArtifacts the world runs the artifacts layer (the state artsOn);
//   artUsable    the hero's selected slot has a use;
//   artPaced     the hero has a running dash or a selected speed;
//   artCapped    the floor holds artifacts.spawn.onMap piles or more;
//   isArtPile    a pile lies on the cell {key}.
const checks = {
  hasArtifacts: (w) => artOf(w) !== null,
  artUsable:    (w, h) => artOf(w) !== null && canUse(w, h),
  artPaced:     (w, h) => artOf(w) !== null && pacePct(w, h) > BASE_PCT,
  artCapped:    (w) => artOf(w) !== null && artOf(w).floor.length >= w.numbers.ART_ON_MAP,
  isArtPile:    (w, o) => artOf(w) !== null && artOf(w).floor.some((f) => f.key === o.key),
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
  // timers world.tick, after artTick: the bombs (fuse.js)
  burnDown:  (acc, { world: w }) => { burnDown(w); return acc; },
  fuseDown:  (acc, { world: w }) => { fuseDown(w); return acc; },
  detonate:  (acc, { world: w }) => { detonate(w); return acc; },
  flameHits: (acc, { world: w }) => { flameHits(w); return acc; },
  // timers world.tick, last: the changed packs to the relay (relay-cmds.js)
  tellPacks: (acc, { world: w }) => { tellPacks(w); return acc; },
  // timers artRoom world.schedule: one random pile (floor.js)
  spawnArtifact: (acc, { world: w }) => { spawnArtifact(w); return acc; },
  // spawn cell.kind: a pile's cell (the state artCell picked it)
  artKind: () => "artifact",
  // interaction enterCell hero artifact: the pile goes into the pack
  takeArtifact: (acc, { world: w, ctx }) => { takeArtifact(w, ctx.subj.a, ctx.key); return acc; },
  // speed hero.pace: k times the hero's artifact speed (% -> ‰)
  mulArt: (acc, { world: w, subject: h }) =>
    ({ ...acc, k: (acc.k * CONV.speedPct(pacePct(w, h)) / PERMILLE) | 0 }),
};

// the View's entry, plain data for view.js draw2d (cells): bombs {x, y,
// fuse}, flames {x, y}, boxes {x, y} (the floor piles), stock indexed by
// hero id (the count of its bombs slot, 0 without one). It only reads the
// world; null without the layer. Task 11 replaces it with the full HUD.
const xy = (k) => { const [x, y] = keyXY(k); return { x, y }; };
const isBombs = (slot) => CATALOG.types[slot.type].effect === "bombs";
const bombsIn = (s, h) => (s.pack[h.id] ?? []).filter(isBombs).reduce((n, slot) => n + slot.count, 0);
function viewData(w){
  const s = artOf(w);
  if (!s) return null;
  const stock = [];
  for (const h of (w.heroes || [])) stock[h.id] = bombsIn(s, h);
  return { bombs: s.bombs.map((b) => ({ ...xy(b.key), fuse: b.fuse })),
           flames: s.flames.map((f) => xy(f.key)),
           boxes: s.floor.map((f) => xy(f.key)),
           stock: Array.from(stock, (n) => n ?? 0) };
}

// a failed attempt, the maze owned: bombs, flames, hits and piles gone;
// the packs stay (spec §6.12)
const clearAll = (w) => { clearBombs(w); clearFloor(w); };
// restore (T10, spec §6.11): a SNAP_V 2 snap's bombs layer is brought up
// to this layer first, with the world's HERO_HP (upgrade.js)
const upgradeOld = (d, w) => upgradeSnap(d, { heroHp: w.numbers.HERO_HP, cat: CATALOG });
// a real death: the pack falls, and the relay hears it at once
const onHeroDie = (w, h) => { scatterPack(w, h); tellPack(w, h); };

// the version carries the catalog's sum (catalog.js versionFor): the layer
// checks slot types against CATALOG.types (no numbers rows), so the rows
// reach the rules id (sessionHash: id@version) through here
export default {
  id: "artifacts", version: versionFor(CATALOG),
  layers: [artifactsLayer],
  kinds: ["artifact"],
  tables,
  methods,
  checks,
  templates: [],
  hooks: { onReset: clearAll, onOwned: clearAll, onHeroDie, onEnd: tellPacks, upgradeSnap: upgradeOld },
  cmds: relayCmds,
  // adapter side only: `await import(plugin.view)`; the core never loads it
  view: new URL("./view.js", import.meta.url).href,
  viewData,
};

export { versionFor };
