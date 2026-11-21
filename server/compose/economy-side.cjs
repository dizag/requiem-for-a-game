// economy-side.cjs — buildEconomySide: the composition that turns the
// economy on (economy plan, Task 12). It takes the parts buildEconomy
// (economy.cjs) built — pre-flight F4: never built twice — adds OwnerFees
// ({t:"fee"}, pre-flight F12) and owns the economy's timers: start() starts
// the mission spawn (MISSION_EVERY_MS) and the mission sweep (deadline and
// hand window, MISSION_SWEEP_MS), stop() clears both (the server's close).
"use strict";

const { OwnerFees } = require("../world/owner-fees.cjs");

function buildEconomySide({ economy, records, homes, feeOf, send }) {
  const ownerFees = new OwnerFees({ records, homes, feeOf, send });
  const timers = [economy.missionSpawn, economy.missionSweep];
  return {
    ...economy,
    ownerFees,
    start: () => { for (const t of timers) t.start(); },
    stop: () => { for (const t of timers) t.stop(); },
  };
}

module.exports = { buildEconomySide };
