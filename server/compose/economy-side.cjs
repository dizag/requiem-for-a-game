// economy-side.cjs — buildEconomySide: the composition that turns the
// economy on (economy plan, Task 12). It takes the parts buildEconomy
// (economy.cjs) built — pre-flight F4: never built twice — adds OwnerFees
// ({t:"fee"}, pre-flight F12) and owns the economy's timers: start() starts
// the mission spawn (MISSION_EVERY_MS) and the mission sweep (deadline and
// hand window, MISSION_SWEEP_MS), stop() clears both (the server's close).
// Maze tempo Tasks 5-6: + OwnerTempo ({t:"tempo"}, the owner's slider), OwnerBait ({t:"bait"}) and
// TempoSync (the maze's tempo into its room: on a change, and on "joined").
"use strict";

const { OwnerFees } = require("../world/owner-fees.cjs");
const { OwnerTempo } = require("../world/owner-tempo.cjs");
const { OwnerBait } = require("../world/owner-bait.cjs");
const { TempoSync } = require("../world/tempo-sync.cjs");
const { CarrierReminder } = require("../mission/carrier-reminder.cjs");

function buildEconomySide({ economy, records, homes, feeOf, send, knowledge, clock, nums,
                            registry, events, roomMaps }) {
  const ownerFees = new OwnerFees({ records, homes, feeOf, send });
  const tempoSync = new TempoSync({ registry, homes, stamps: economy.roomStamps, nums });
  const ownerTempo = new OwnerTempo({ records, homes, knowledge, sync: tempoSync, clock, nums, send });
  // ghost-command Task 4: the owner's bait ({t:"bait"}, OwnerBait)
  const ownerBait = new OwnerBait({ records, homes, kits: economy.kits, stamps: economy.roomStamps,
                                    registry, events, roomMaps, send });
  events.on("joined", (j) => tempoSync.onJoin(j.r));
  // owner 2026-12-14: an identified carrier gets its window and its map again
  const reminder = new CarrierReminder({ book: economy.missionBook, carry: economy.missionCarry,
                                         mapOf: (ws) => (homes.grid ? knowledge.mapOf(ws.cid, ws) : null) });
  events.on("identified", (ws) => reminder.onIdentified(ws));
  const timers = [economy.missionSpawn, economy.missionSweep];
  return {
    ...economy,
    ownerFees,
    ownerTempo,
    ownerBait,
    tempoSync,
    start: () => { for (const t of timers) t.start(); },
    stop: () => { for (const t of timers) t.stop(); },
  };
}

module.exports = { buildEconomySide };
