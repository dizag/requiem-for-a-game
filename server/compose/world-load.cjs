// world-load.cjs — loadWorld: the relay's world from its store, before it
// listens — the grid from its squares, the records (their sleeping mazes),
// the known lists, the wallets and the accounts' profiles.
/* World-map Task 6 (moved here as it was by containers-login Task 8, so
   net-server.js stays a short composition root). A data file the store
   refuses rejects here: the relay does not start (R10). Every owner is
   offline at the start: back within RESUME_MS or vacated. */
"use strict";

function loadWorld({ store, homes, records, knowledge, wallets, profiles, registry, roomSleep, vacancy,
                     clock, pluginsOf, dataPath }) {
  return Promise.all([store.loadAll(), store.loadProfiles()]).then(([d, saved]) => {
    homes.load(d.squares);
    records.load(d.records, pluginsOf, (rec) => {
      if (rec.rules && rec.pluginSet && !registry.has(rec.code)) {
        const nr = roomSleep.buildOwnedRoom(rec);
        if (nr) registry.set(rec.code, nr);
      }
    });
    knowledge.load(d.known);
    wallets.load(d.wallets);       // world-map Task 9
    profiles.load(saved);          // containers-login Task 5: accounts' squares stay
    vacancy.ownersOfflineFrom(clock.now());
    console.log("[свят] " + (dataPath ? "файл " + dataPath : "само в паметта") + ": " +
                d.squares.length + " квадрата, " + d.records.length + " записа");
  });
}

module.exports = { loadWorld };
