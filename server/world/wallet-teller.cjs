// wallet-teller.cjs — WalletTeller: owner 2026-12-19, a player sees its
// points grow. Its page hears {t:"wallet", points} when a socket of it is
// identified (a reload, a new room, a login) and on every move of its
// balance (the wallets emit "walletMoved"). Only the player itself hears it.
// Subscribes in its constructor, before any emit.
"use strict";

class WalletTeller {
  constructor({ events, wallets, toCid }) {
    this.wallets = wallets;   // points(cid)
    this.toCid = toCid;       // (cid, msg) -> every socket of the CID
    events.on("identified", (ws) => this.identified(ws));
    events.on("walletMoved", (cid) => this.moved(cid));
  }
  word(cid) { return { t: "wallet", points: this.wallets.points(cid) }; }
  identified(ws) { if (ws.cid) ws.send(JSON.stringify(this.word(ws.cid))); }
  moved(cid) { this.toCid(cid, this.word(cid)); }
}

module.exports = { WalletTeller };
