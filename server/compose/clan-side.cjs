// compose/clan-side.cjs — buildClanSide: the composition root's builder of
// the clans part (clans part 1, design-clans.md „Кланът в релето“): the
// record (Firestore, else next to PAC_DATA, else memory), the keeper that
// writes it behind, and ClanSide with its message table.
"use strict";
const crypto = require("node:crypto");
const { pickClanRecord } = require("../clans/clan-record.cjs");
const { ClanKeeper } = require("../clans/clan-keeper.cjs");
const { ClanSide } = require("../clans/clan-side.cjs");
const CFG = require("../../src/config/clans.json");

function buildClanSide({ events, wallets, clock, db, dataPath, fs, clients, kits = null, log = console.log }) {
  const record = pickClanRecord({ db, dataPath, fs });
  const keeper = new ClanKeeper({ record, clock, saveMs: CFG.clan.saveMs,
                                  onErr: (e) => log("[кланове] записът: " + e.message) });
  const side = new ClanSide({ events, wallets, keeper, cfg: CFG, clock, clients,
                              newId: () => "c" + crypto.randomUUID().slice(0, 8), log, kits });
  return {
    side,
    start: () => side.start().then(() => log("[кланове] запис: " + record.kind)),
    stop: () => keeper.stop(),
  };
}

module.exports = { buildClanSide };
