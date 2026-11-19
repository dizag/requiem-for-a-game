// world-queries.cjs — WorldQueries: a player's questions about its own
// world, each answered at once: its home square ({t:"home"}: onHome), its
// map ({t:"map"}: onMap) and its wallet's balance ({t:"wallet"}: onWallet).
/* SOLID split Task 14: these were inline branches of the relay's message
   listener; the replies (fields and their order) are as they were. */
"use strict";
const { refuse } = require("../protocol/wire.cjs");

class WorldQueries {
  constructor({ homes, records, knowledge, wallets }) {
    this.homes = homes;             // HomeSquares (placeHome; homes.grid set by its load)
    this.records = records;         // MazeRecords (ownedBy)
    this.knowledge = knowledge;     // MapKnowledge (mapOf)
    this.wallets = wallets;         // relay-wallet.cjs createWallets (points)
  }

  // Фаза A: {t:"home"} -> {t:"home", seed} — началното семе на този CID.
  // world-map Task 6: the home square — its seed, code, form, cell
  onHome(ws) {
    if (!ws.cid) { refuse(ws, "refused.noId"); return; }
    const sq = this.homes.placeHome(ws.cid);
    const own = this.records.ownedBy(ws.cid);
    ws.send(JSON.stringify({ t: "home", seed: sq.seed, code: sq.code, map: sq.form,
                             x: sq.x, y: sq.y,
                             ...(own ? { owned: true } : {}),
                             ...(own && own.snap ? { snap: own.snap } : {}) }));
  }
  // world-map Task 8: the player's map
  onMap(ws) {
    if (ws.cid && this.homes.grid) ws.send(JSON.stringify(this.knowledge.mapOf(ws.cid, ws)));
  }
  // world-map Task 9: the wallet's balance out
  onWallet(ws) {
    ws.send(JSON.stringify({ t: "wallet", points: this.wallets.points(ws.cid) }));
  }
}

module.exports = { WorldQueries };
