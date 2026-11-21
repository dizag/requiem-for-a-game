// economy.cjs — buildEconomy: the composition root's builder of the
// economy side (economy plan). Task 6: MissionReports, the mission reports
// {t:"K"} that every live seat agrees on -> "report" on the event bus.
// Task 7: RoomStamps, the relay's own stamped commands (kit, carry, pkg*).
/* Economy Task 6 fix round 1 (controller ruling): kept out of net-server.js
   (its line cap); later economy tasks add their objects here. */
"use strict";

const { MissionReports } = require("../mission/mission-reports.cjs");
const { RoomStamps } = require("../mission/room-stamps.cjs");

function buildEconomy({ registry, queries, outcomes, events, timeline, clock, sendX, oPoll, oAhead,
                        cmdMax }) {
  const missionReports = new MissionReports({ registry, queries, outcomes, events, timeline, clock,
                                              oPoll, oAhead, cmdMax });
  const roomStamps = new RoomStamps({ timeline, clock, queries, sendX });
  return { missionReports, roomStamps };
}

module.exports = { buildEconomy };
