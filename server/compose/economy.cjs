// economy.cjs — buildEconomy: the composition root's builder of the
// economy side (economy plan). Task 6: MissionReports, the mission reports
// {t:"K"} that every live seat agrees on -> "report" on the event bus.
// Task 7: RoomStamps, the relay's own stamped commands (kit, carry, pkg*).
// Task 9: KitBook (the paid kits: kit on "joined", the spent / capped
// reports) and Shop ({t:"shop"}, {t:"buy"}).
// Task 10: MissionBook (the open missions, read at the start by
// world-load.cjs) and MissionSpawn (its timer is started by Task 12's
// composition: until then no mission spawns).
/* Economy Task 6 fix round 1 (controller ruling): kept out of net-server.js
   (its line cap); later economy tasks add their objects here. */
"use strict";

const { MissionReports } = require("../mission/mission-reports.cjs");
const { RoomStamps } = require("../mission/room-stamps.cjs");
const { KitBook } = require("../mission/kit-book.cjs");
const { Shop } = require("../mission/shop.cjs");
const { MissionBook } = require("../mission/mission-book.cjs");
const { MissionSpawn } = require("../mission/mission-spawn.cjs");
const { DEFAULTS } = require("../../src/config/numbers.js");
const { storeErr } = require("../util.cjs");

function buildEconomy({ registry, queries, outcomes, events, timeline, clock, sendX, oPoll, oAhead,
                        cmdMax, store, wallets, homes, knowledge, maps, nums = DEFAULTS,
                        rand = Math.random }) {
  const missionReports = new MissionReports({ registry, queries, outcomes, events, timeline, clock,
                                              oPoll, oAhead, cmdMax });
  const roomStamps = new RoomStamps({ timeline, clock, queries, sendX });
  const kits = new KitBook({ store, events, stamps: roomStamps, registry, queries,
                             onStoreErr: storeErr("комплект") });
  const shop = new Shop({ kits, wallets, stamps: roomStamps, nums });
  const missionBook = new MissionBook({ store, clock, onStoreErr: storeErr("мисия") });
  const missionSpawn = new MissionSpawn({ book: missionBook, registry, homes, knowledge, queries,
                                          stamps: roomStamps, maps, nums, clock, rand });
  return { missionReports, roomStamps, kits, shop, missionBook, missionSpawn };
}

module.exports = { buildEconomy };
