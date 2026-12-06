// world-load.cjs — loadWorld: the relay's world from its store, before it
// listens — the grid from its squares, the records (their sleeping mazes),
// the known lists, the wallets and the accounts' profiles.
/* World-map Task 6 (moved here as it was by containers-login Task 8, so
   net-server.js stays a short composition root). A data file the store
   refuses rejects here: the relay does not start (R10). Every owner is
   offline at the start: back within RESUME_MS or vacated. */
"use strict";
const { upgradeRecord } = require("../world/record-upgrade.cjs");
const { loseHomeless } = require("../mission/missions-at-load.cjs");

function loadWorld({ store, homes, records, knowledge, wallets, profiles, registry, roomSleep, vacancy,
                     clock, pluginsOf, storeLabel, kits = null, hues = null, missions = null, std = null }) {
  // economy Task 9: the paid kits (KitBook), read once beside the profiles
  const kitsRead = kits ? store.loadKits() : Promise.resolve(null);
  // the colour squares (HueBook), read once beside the kits
  const huesRead = hues ? store.loadHues() : Promise.resolve(null);
  // economy Task 10: the missions (MissionBook), read once before any
  // mission op (on Firestore they are empty until loadMissions)
  const missionsRead = missions ? store.loadMissions() : Promise.resolve(null);
  return Promise.all([store.loadAll(), store.loadProfiles(), kitsRead, huesRead, missionsRead])
    .then(([d, saved, kitMap, hueMap, missionMap]) => {
      homes.load(d.squares);
      // economy T16: a pre-plan record takes today's rules (record-upgrade.cjs)
      // and is stored so; std = readPlugins' { stdIds, stdRulesHex }
      const upgraded = new Set();
      const recs = d.records.map((rec) => {
        const up = upgradeRecord(rec, std);
        if (up !== rec) upgraded.add(up);
        return up;
      });
      records.load(recs, pluginsOf, (rec) => {
        // fix round 1 (C1): its snap too, hashed again in its set, stored once
        if (rec.rules && rec.pluginSet && rec.snap) {
          const snap = roomSleep.upgradedSnap(rec);
          if (snap !== rec.snap) { rec.snap = snap; upgraded.add(rec); }
        }
        if (upgraded.has(rec)) records.saveRec(rec);
        if (rec.rules && rec.pluginSet && !registry.has(rec.code)) {
          const nr = roomSleep.buildOwnedRoom(rec);
          if (nr) registry.set(rec.code, nr);
        }
      });
      knowledge.load(d.known);
      wallets.load(d.wallets);       // world-map Task 9
      profiles.load(saved);          // containers-login Task 5: accounts' squares stay
      if (kits) kits.load(kitMap);   // economy Task 9
      if (hues) hues.load(hueMap);
      if (missions) {
        missions.load(missionMap);   // economy Task 10
        loseHomeless(missions, registry);   // final review M1: rooms gone with the restart
      }
      vacancy.ownersOfflineFrom(clock.now());
      console.log("[свят] " + storeLabel + ": " +
                  d.squares.length + " квадрата, " + d.records.length + " записа");
    });
}

/* final fix wave M7: the store the relay really opened (relay-store.cjs):
   with a Firebase project Firestore wins and PAC_DATA is not read */
const LABELS = [
  [({ projectId }) => !!projectId, ({ projectId }) => "Firestore " + projectId],
  [({ dataPath }) => !!dataPath, ({ dataPath }) => "файл " + dataPath],
  [() => true, () => "само в паметта"],
];
function storeLabelOf(where) {
  return LABELS.find(([hit]) => hit(where))[1](where);
}

module.exports = { loadWorld, storeLabelOf };
