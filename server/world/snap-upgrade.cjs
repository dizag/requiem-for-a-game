// snap-upgrade.cjs — upgradeSnap: a snap written by older code, brought up
// to today's layers before the relay hands it to a restore.
/* Economy plan, Task 16 (part B). An owned maze saved before the economy
   plan (record.snap) has no `paid` in its bombs layer and no mission layer;
   the core's restore refuses both (a refusal, never a guess), so the maze
   would not open. The relay upgrades such a snap where it reads a stored
   one (RoomSleep.buildOwnedRoom, the MY MAZE base in steps-new-room):
   a missing paid stock is zero ({}), a missing mission layer is empty —
   only for a layer the room's plugin set has. Pure and deterministic: the
   same snap and set give the same data on every relay, and every seat
   gets that data from the relay (the base / the room's snap), so every
   seat restores the same world. The input is not changed; a current snap
   comes back with the same content; anything that is not a snap with a
   layers object comes back as it was (restore refuses it as before).
   Artifacts plan Task 10 (spec §6.11): first a SNAP_V 2 snap gets the
   artifacts upgrade (src/plugins/artifacts/upgrade.js, the very rule the
   page's restore runs: the bombs layer becomes the artifacts layer,
   heroes get hp, v 3) with the relay's HERO_HP and the catalog. The old
   bombs layer's `paid` fill is gone with that layer.
   Maze tempo (2026-12-06): a snap of before the tempo plugin gets the
   tempo layer at the neutral 100 % with nothing pending; the relay then
   stamps the square's own tempo on the first join (tempo-sync.cjs).
   Round patrol (owner 2026-12-08): a patrol template of before it holds a
   square `region`, which today's ghost.patrol refuses (it takes a
   `center`). Such an entry becomes null: that ghost wakes free (its normal
   roaming) instead of the whole maze being refused. */
"use strict";

const { upgradeSnap: upgradeArtifacts } = require("../../src/plugins/artifacts/upgrade.js");
const { CATALOG } = require("../../src/plugins/artifacts/catalog.js");
const { DEFAULTS } = require("../../src/config/numbers.js");
const { TEMPO_PCT } = require("../../src/config/tempo.js");
const { upgradeTerrain } = require("./terrain-upgrade.cjs");
const { upgradeTowers } = require("./towers-upgrade.cjs");

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const ART = Object.freeze({ heroHp: DEFAULTS.HERO_HP, cat: CATALOG });
// layer id -> its empty data, for a layer an old snap does not have
const ADD = Object.freeze({
  mission: () => ({ carry: {}, rescue: {}, safe: {}, parcels: [] }),
  // spawn shield (2026-11-29): an old maze wakes with every hero shielded
  spawn: () => ({ until: {}, was: {} }),
  // maze tempo (2026-12-06): an old maze wakes at the normal speed
  tempo: () => ({ pct: TEMPO_PCT, next: null }),
  // bait radar (ghost-command Task 3): an old maze wakes with the radar rested never
  radar: () => ({ restUntil: -1 }),
  // portals (2027-01-01): in an old maze everyone comes out of the portal once
  gates: () => ({ ships: [], guards: [], line: [], at: {} }),
});

const layerIdsOf = (pluginSet) =>
  new Set((pluginSet || []).flatMap((p) => (p && p.layers) || []).map((l) => l.id));

// an old square patrol entry (owner 2026-12-08: the patrol is round now)
const isSquarePatrol = (t) => isObj(t) && t.kind === "ghost.patrol" && "region" in t;
// the ownership layer with every square patrol entry set free (null)
function freeSquarePatrols(own) {
  if (!isObj(own) || !Array.isArray(own.tpl) || !own.tpl.some(isSquarePatrol)) return own;
  return { ...own, tpl: own.tpl.map((t) => (isSquarePatrol(t) ? null : t)) };
}

function upgradeSnap(old, pluginSet) {
  if (!isObj(old) || !isObj(old.layers)) return old;
  const data = upgradeArtifacts(old, ART);
  const ids = layerIdsOf(pluginSet);
  const layers = { ...data.layers };
  for (const [id, add] of Object.entries(ADD))
    if (ids.has(id) && !(id in layers)) layers[id] = add();
  if ("terrain" in layers) layers.terrain = upgradeTerrain(layers.terrain);
  if ("ownership" in layers) layers.ownership = freeSquarePatrols(layers.ownership);
  return { ...data, layers: upgradeTowers(layers) };
}

/* Economy T16 fix round 1 (C1): the stored snap of a record (record.snap
   {tick, hash, data}) goes as it is to the owner's page ({t:"home"}), and
   the page checks its wireHash against snap.hash — a hash the old core
   computed on the old layers. So the record's snap itself is upgraded once
   (at load) and hashed again: build() makes the world the page and the
   relay restore an owned maze in (the record's set, SIEGE_SEATS heroes),
   the upgraded data is restored in it and its wireHash is the new hash.
   A snap upgradeSnap leaves as it is comes back as the same object; a
   restore that throws is the caller's (the snap stays as it was). */
function upgradeRecSnap(snap, pluginSet, build) {
  if (!isObj(snap) || !isObj(snap.data)) return snap;
  const data = upgradeSnap(snap.data, pluginSet);
  if (JSON.stringify(data) === JSON.stringify(snap.data)) return snap;
  const w = build();
  w.restore(data);
  return { ...snap, hash: w.wireHash() >>> 0, data };
}

module.exports = { upgradeSnap, upgradeRecSnap };
