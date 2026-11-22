// upgrade.js — artifacts plan Task 10 (spec §6.11): a snapshot written
// before the artifacts (SNAP_V 2) brought up to SNAP_V 3, once, before
// restore's version check. One pure rule for the page (the artifacts
// plugin's hook upgradeSnap, run by sim.js restore) and the relay
// (server/world/snap-upgrade.cjs, which loads this module).
//
// upgradeSnap(d, {heroHp, cat}) -> d: a v2 snap with a layers object gets
//   - its `bombs` layer {stock, paid?, bombs, flames, box} turned into the
//     `artifacts` layer: each hero's box stock + paid bombs one `bombs`
//     slot, count min(max, stock + paid) (none at 0); every box key a floor
//     pile of one box's bombs (the row's count); the bombs and then the
//     flames numbered 0.. in their order (an old flame had no bomb id),
//     nextBomb the next number; sel, dash, hit and told empty (no told
//     entry: the first tick tells the relay the pack);
//   - hp: heroHp on every hero of the actors layer that has none;
//   - v: 3.
// Anything else comes back as the same object (a current snap, a foreign
// shape: restore refuses it as before). A `bombs` layer that is not an
// object stays as it is. The input is never changed.
//
// Pure: no DOM, no Math.random, no time.
"use strict";

import { fresh } from "./pack.js";

export const OLD_SNAP_V = 2;
export const NEW_SNAP_V = 3;
const BOMBS = "bombs";               // the old layer's id and the type its bombs became
const NOTHING = 0;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const own = Object.prototype.hasOwnProperty;
const listOf = (v) => (Array.isArray(v) ? v : []);
const mapOf = (v) => (isObj(v) ? v : {});

// by "the hero holds bombs": one slot, or no entry
const SLOTS = {
  true:  (pack, id, slot) => { pack[id] = [slot]; },
  false: () => undefined,
};
function packOf(old, cat){
  const row = cat.types[BOMBS], stock = mapOf(old.stock), paid = mapOf(old.paid), pack = {};
  const ids = [...new Set([...Object.keys(stock), ...Object.keys(paid)])];
  for (const id of ids){
    const count = Math.min(row.max, (stock[id] ?? NOTHING) + (paid[id] ?? NOTHING));
    SLOTS[count > NOTHING](pack, id, { type: BOMBS, count, ...fresh(cat, BOMBS) });
  }
  return pack;
}

function artifactsOf(old, cat){
  const bombs = listOf(old.bombs), flames = listOf(old.flames);
  const full = fresh(cat, BOMBS), count = cat.types[BOMBS].count;
  return {
    pack: packOf(old, cat), sel: {}, dash: {},
    floor: listOf(old.box).map((key) => ({ key, type: BOMBS, count, ...full })),
    bombs: bombs.map((b, i) => ({ id: i, key: b.key, fuse: b.fuse, by: b.by })),
    flames: flames.map((f, i) => ({ id: bombs.length + i, key: f.key, left: f.left, by: f.by })),
    hit: {}, nextBomb: bombs.length + flames.length, told: {},
  };
}

// by "the old layer is an object": converted, or left
const LAYER = {
  true:  (layers, cat) => {
    const out = { ...layers, artifacts: artifactsOf(layers[BOMBS], cat) };
    delete out[BOMBS];
    return out;
  },
  false: (layers) => layers,
};
const withHp = (h, heroHp) => (isObj(h) && !own.call(h, "hp") ? { ...h, hp: heroHp } : h);
// by "the actors layer lists heroes"
const ACTORS = {
  true:  (layers, heroHp) => ({ ...layers,
    actors: { ...layers.actors, he: layers.actors.he.map((h) => withHp(h, heroHp)) } }),
  false: (layers) => layers,
};

function upgradeLayers(layers, heroHp, cat){
  const art = LAYER[isObj(layers[BOMBS])](layers, cat);
  return ACTORS[isObj(art.actors) && Array.isArray(art.actors.he)](art, heroHp);
}

// by "the snap is a v2 snap with layers"
const UPGRADE = {
  true:  (d, heroHp, cat) => ({ ...d, v: NEW_SNAP_V, layers: upgradeLayers(d.layers, heroHp, cat) }),
  false: (d) => d,
};

export function upgradeSnap(d, { heroHp, cat }){
  return UPGRADE[isObj(d) && d.v === OLD_SNAP_V && isObj(d.layers)](d, heroHp, cat);
}
