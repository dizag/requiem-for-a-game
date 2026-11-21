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

module.exports = { upgradeSnap };
