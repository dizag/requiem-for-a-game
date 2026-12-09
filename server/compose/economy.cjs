// economy.cjs — buildEconomy: the composition root's builder of the
// economy side (economy plan). Task 6: MissionReports, the mission reports
// {t:"K"} that every live seat agrees on -> "report" on the event bus.
// Task 7: RoomStamps, the relay's own stamped commands (kit, carry, pkg*).
// Task 9: KitBook (the paid kits: kit on "joined", the spent / capped
// reports) and Shop ({t:"shop"}, {t:"buy"}).
// Task 10: MissionBook (the open missions, read at the start by
// world-load.cjs) and MissionSpawn (its timer is started by Task 12's
// composition: until then no mission spawns).
// Task 11: MissionCarry (the package reports, seatOut, joined, roomWiped;
// its window messages go out as "tellCid") and MissionSweep (deadline and
// hand window; its timer, too, is started by Task 12's composition).
// Market T6: MarketStays and MarketDesk ({t:"marketIn"}, {t:"market"},
// {t:"swap"}); `portal` (PortalEntry, world-side.cjs, built before the
// economy) gives the exits' toOf and the fee's held (its statsOf).
/* Economy Task 6 fix round 1 (controller ruling): kept out of net-server.js
   (its line cap); later economy tasks add their objects here. */
"use strict";

const { MissionReports } = require("../mission/mission-reports.cjs");
const { RoomStamps } = require("../mission/room-stamps.cjs");
const { KitBook } = require("../mission/kit-book.cjs");
const { Shop } = require("../mission/shop.cjs");
const { MissionBook } = require("../mission/mission-book.cjs");
const { MissionSpawn } = require("../mission/mission-spawn.cjs");
const { MissionCarry } = require("../mission/mission-carry.cjs");
const { MissionSweep } = require("../mission/mission-sweep.cjs");
const { MarketStays } = require("../market/market-stays.cjs");
const { MarketDesk } = require("../market/market-desk.cjs");
const { MarketListings } = require("../market/market-listings.cjs");
const { MissionSale } = require("../market/mission-sale.cjs");
const { Courier } = require("../market/courier.cjs");
const { CourierSettle } = require("../market/courier-settle.cjs");
const { MarketView } = require("../market/market-view.cjs");
const { pushOnEnd } = require("../market/end-push.cjs");
const { worthOf } = require("../../src/plugins/market/price.js");
const { MISSION_SWEEP_MS, MISSION_HAND_MS } = require("../../src/config/relay-numbers.cjs");
// numbers.js DEFAULTS only (artifacts T10): a ware's price and cap come from
// the artifacts catalog (shop-items.cjs), not from these numbers
const { SHOP_NUMS } = require("../mission/shop-nums.cjs");
const { storeErr } = require("../util.cjs");

function buildEconomy({ registry, queries, outcomes, events, timeline, clock, sendX, oPoll, oAhead,
                        cmdMax, store, wallets, homes, knowledge, maps, nums = SHOP_NUMS,
                        rand = Math.random, records = null, portal = null }) {
  const missionReports = new MissionReports({ registry, queries, outcomes, events, timeline, clock,
                                              oPoll, oAhead, cmdMax });
  const roomStamps = new RoomStamps({ timeline, clock, queries, sendX });
  const kits = new KitBook({ store, events, stamps: roomStamps, registry, queries,
                             onStoreErr: storeErr("комплект") });
  const shop = new Shop({ kits, wallets, nums });
  const missionBook = new MissionBook({ store, clock, onStoreErr: storeErr("мисия") });
  const missionSpawn = new MissionSpawn({ book: missionBook, registry, homes, knowledge, queries,
                                          stamps: roomStamps, maps, nums, clock, rand,
                                          // only a player who owns its maze passes a portal
                                          ...(records ? { canLeave: (cid) => !!records.ownedBy(cid) } : {}) });
  const missionCarry = new MissionCarry({ book: missionBook, stamps: roomStamps, wallets, homes, knowledge,
                                          registry, events, maps, clock, rand, handMs: MISSION_HAND_MS,
                                          send: (cid, msg) => events.emit("tellCid", cid, msg) });
  const missionSweep = new MissionSweep({ book: missionBook, carry: missionCarry, clock,
                                          every: MISSION_SWEEP_MS });
  const marketStays = new MarketStays();
  // Market part 2 T5: each built once (CourierSettle and MissionSale subscribe to book.onEnd)
  const tell = (cid, msg) => events.emit("tellCid", cid, msg);
  const marketListings = new MarketListings();
  const marketView = new MarketView({ book: missionBook, listings: marketListings, knowledge, homes, clock: () => clock.now(), nums });
  const marketDesk = new MarketDesk({ homes, portal, kits, wallets, carry: missionCarry, stays: marketStays,
                                      events, nums, heldOf: (cid) => (portal ? portal.statsOf(cid).held : 0),
                                      view: marketView, tell });
  const missionSale = new MissionSale({ book: missionBook, carry: missionCarry, listings: marketListings, stays: marketStays,
                                        wallets, desk: marketDesk, knowledge, homes, nums, events });
  const courier = new Courier({ book: missionBook, kits, wallets, knowledge, homes, stays: marketStays, desk: marketDesk,
                                carry: missionCarry, nums, clock: () => clock.now() });
  const courierSettle = new CourierSettle({ book: missionBook, kits, wallets, knowledge, homes, tell, worthOf });
  // final review fix 3: after the others (the refund is in), an end re-pushes its markets
  pushOnEnd({ book: missionBook, desk: marketDesk, stays: marketStays });
  return { missionReports, roomStamps, kits, shop, missionBook, missionSpawn, missionCarry, missionSweep,
           marketStays, marketDesk, marketListings, missionSale, courier, courierSettle, marketView };
}

module.exports = { buildEconomy };
