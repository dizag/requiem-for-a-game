// economy.cjs — buildEconomy: the composition root's builder of the
// economy side (economy plan). Task 6: MissionReports, the mission reports
// {t:"K"} that every live seat agrees on -> "report" on the event bus.
/* Economy Task 6 fix round 1 (controller ruling): kept out of net-server.js
   (its line cap); later economy tasks add their objects here. */
"use strict";

const { MissionReports } = require("../mission/mission-reports.cjs");

function buildEconomy({ registry, queries, outcomes, events, timeline, clock, oPoll, oAhead, cmdMax }) {
  const missionReports = new MissionReports({ registry, queries, outcomes, events, timeline, clock,
                                              oPoll, oAhead, cmdMax });
  return { missionReports };
}

module.exports = { buildEconomy };
