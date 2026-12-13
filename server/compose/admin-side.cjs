// admin-side.cjs — buildAdminSide: the composition root's builder of the
// relay's admin socket — AdminFeed (login, room list, watch, seat labels)
// with its AdminGuard and, admin world map Task 1, the AdminMap it pushes
// (after login, every listMs, and after every players' map push:
// MapKnowledge.onPushAll). Moved out of net-server.js as it was; called
// once per relay, after RoomWake. The password comes in `pass`; it is never
// logged. owner 2026-12-13: RelayTune (the numbers' edit, `tune`) and
// AdminGrow (free squares by hand), GameTune (`game`: new mazes' numbers); AdminPower (restart, world wipe) on the
// world's store and the process exit. Returns the AdminFeed (the caller starts and stops it).
"use strict";
const { AdminFeed } = require("../admin/admin-feed.cjs");
const { AdminGuard } = require("../admin/admin-guard.cjs");
const { AdminMap } = require("../admin/admin-map.cjs");
const { AdminPower } = require("../admin/admin-power.cjs");
const { AdminGrow } = require("../admin/admin-grow.cjs");

function buildAdminSide({ pass, L, relayNums, std, registry, records, homes, knowledge, queries,
                          roomWake, refuseC, clients, clock, events, store, exit, tune, game, world }) {
  const feed = new AdminFeed({ pass, waitMs: L.ADMIN_WAIT_MS, tries: L.ADMIN_TRIES, listMs: L.ADMIN_LIST_MS,
                               relayNums, std, registry, records, queries, roomWake, refuseC, clients, clock,
                               guard: new AdminGuard({ clock }),
                               power: new AdminPower({ store, exit, clock, downMs: L.ADMIN_DOWN_MS, log: console.log }),
                               tune, game,
                               grow: new AdminGrow({ homes, forms: world.forms.map((f) => f.map), max: L.ADMIN_ADD_MAX }) });
  feed.map = new AdminMap({ homes, records, knowledge, registry, live: feed.h.live });
  events.on("sendNames", (r) => feed.sendNames(r));
  knowledge.onPushAll(() => feed.sendMapAll());
  return feed;
}

module.exports = { buildAdminSide };
