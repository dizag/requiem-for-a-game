// server/compose/join-side.cjs — players-admin pre-review: the join chain's
// assembly, moved out of net-server.js as is (no behaviour change). One job:
// build the JoinFlow (join and create as a chain of steps) from the relay's
// parts; PAC_HOT and the random seed are read here, per call, as before.
"use strict";
const crypto = require("crypto");
const L = require("../config/relay-limits.cjs");
const { JoinFlow } = require("../join/join-flow.cjs");
const { STEPS } = require("../join/steps.cjs");
const { VIA_HOWS } = require("../portal/portal-entry.cjs");
const { rulesHexOf } = require("../config/plugins.cjs");
const { refuse, refuseC } = require("../protocol/wire.cjs");
const { SIEGE_SEATS } = require("../../src/plugins/siege/index.js");

/**
 * @param {object} parts   the relay parts JoinFlow reads (registry, records, homes, portal, ...)
 * @param {{plugins:object, createWorld:Function, maps:object, maxN:number,
 *          gameNums:Function, env:object}} o
 * @returns {JoinFlow}
 */
function buildJoinFlow(parts, { plugins, createWorld, maps, maxN, gameNums, env }) {
  return new JoinFlow({ ...parts, steps: STEPS, refuse, refuseC, viaHows: VIA_HOWS,
                        notAttack: L.NOT_ATTACK, proto: L.PROTO, stdIds: plugins.stdIds,
                        pluginsOf: plugins.pluginsOf, rulesHexOf, createWorld, maps,
                        worldOptsMax: L.WORLD_OPTS_MAX, siegeSeats: SIEGE_SEATS, maxN,
                        hotDefault: () => (env.PAC_HOT === undefined ? true : Number(env.PAC_HOT) !== 0),
                        randomSeed: () => crypto.randomBytes(4).readUInt32BE(0),
                        gameNums });
}

module.exports = { buildJoinFlow };
