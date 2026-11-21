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
   layers object comes back as it was (restore refuses it as before). */
"use strict";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// layer id -> the upgrade of its data in an old snap (the layer is there)
const FILL = Object.freeze({
  bombs: (d) => (isObj(d) && !("paid" in d) ? { ...d, paid: {} } : d),
});
// layer id -> its empty data, for a layer an old snap does not have
const ADD = Object.freeze({
  mission: () => ({ carry: {}, rescue: {}, safe: {}, parcels: [] }),
});

const layerIdsOf = (pluginSet) =>
  new Set((pluginSet || []).flatMap((p) => (p && p.layers) || []).map((l) => l.id));

function upgradeSnap(data, pluginSet) {
  if (!isObj(data) || !isObj(data.layers)) return data;
  const ids = layerIdsOf(pluginSet);
  const layers = { ...data.layers };
  for (const [id, fill] of Object.entries(FILL))
    if (ids.has(id) && id in layers) layers[id] = fill(layers[id]);
  for (const [id, add] of Object.entries(ADD))
    if (ids.has(id) && !(id in layers)) layers[id] = add();
  return { ...data, layers };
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
