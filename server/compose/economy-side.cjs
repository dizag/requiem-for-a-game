// economy-side.cjs — buildEconomySide: the composition that turns the
// economy on (economy plan, Task 12). It takes the parts buildEconomy
// (economy.cjs) built — pre-flight F4: never built twice — adds OwnerFees
// ({t:"fee"}, pre-flight F12) and owns the economy's timers: start() starts
// the mission spawn (MISSION_EVERY_MS) and the mission sweep (deadline and
// hand window, MISSION_SWEEP_MS), stop() clears both (the server's close).
// Maze tempo Task 5: + OwnerTempo ({t:"tempo"}, the owner's slider).
"use strict";

const { OwnerFees } = require("../world/owner-fees.cjs");
const { OwnerTempo } = require("../world/owner-tempo.cjs");

// until TempoSync (Task 6): a change reaches no room
const NO_SYNC = { change() {} };

function buildEconomySide({ economy, records, homes, feeOf, send, knowledge, clock, nums }) {
  const ownerFees = new OwnerFees({ records, homes, feeOf, send });
  const ownerTempo = new OwnerTempo({ records, homes, knowledge, sync: NO_SYNC, clock, nums, send });
  const timers = [economy.missionSpawn, economy.missionSweep];
  return {
    ...economy,
    ownerFees,
    ownerTempo,
    start: () => { for (const t of timers) t.start(); },
    stop: () => { for (const t of timers) t.stop(); },
  };
}

module.exports = { buildEconomySide };
