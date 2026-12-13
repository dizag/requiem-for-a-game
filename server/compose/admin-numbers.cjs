"use strict";
// server/compose/admin-numbers.cjs — owner 2026-12-13: the numbers the admin
// page may change, read once when the relay starts.
//   relay: five relay numbers; the saved file (PAC_SETTINGS) wins over env
//          and DEFAULTS (RelaySettings.relayNumbersOf), the tune saves it.
//   game:  the in-maze game numbers (PAC_GAME_NUMBERS), put into every new
//          room's numbers (steps-new-room.cjs).
const { DEFAULTS, NUMBERS, CONV, CONFIG } = require("../../src/config/numbers.js");
const { TABLE } = require("../../src/config/numbers-table.js");
const { inMaze } = require("../../src/config/numbers-scope.js");
const RelaySettings = require("../config/relay-settings.cjs");
const { RelayTune } = require("../admin/relay-tune.cjs");
const { GameTune } = require("../admin/game-tune.cjs");

function adminNumbers({ env, fs, log }) {
  const relayPath = String(env.PAC_SETTINGS || "");
  const saved = RelaySettings.readSaved(fs, relayPath, TABLE, log);
  const gamePath = String(env.PAC_GAME_NUMBERS || "");
  return {
    RN: RelaySettings.relayNumbersOf({ env, saved, defaults: DEFAULTS }),
    tune: new RelayTune({ fs, path: relayPath, table: TABLE, saved }),
    game: new GameTune({ fs, path: gamePath, numbers: NUMBERS, conv: CONV, base: CONFIG.base, inMaze,
                         saved: GameTune.readFile(fs, gamePath, log) }),
  };
}

module.exports = { adminNumbers };
