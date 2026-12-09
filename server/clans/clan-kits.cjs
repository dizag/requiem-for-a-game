// clan-kits.cjs — ClanKits: the relay's backpacks (KitBook) as the clan
// desk's kits port (clans part 2d, the clan's store; design-clans.md,
// owner decision 7). The clans name a player by pseudonym; every method
// turns it into the CID (ClanIds.cidOf) and reads or changes that kit:
//   pieceOf(p, type) -> the piece one give would take ({type, left, hp}:
//     the last piece of a slot keeps its wear, else a fresh one — as
//     KitBook.takeOne), or null
//   fits(p, type)    -> one more piece of `type` fits the backpack (addTo)
//   busy(p)          -> the player sits in a maze (a live seat: the room's
//     hero holds the kit; the market refuses then too)
//   held(p)          -> [{type, count}] of the backpack
//   give(p, type)    -> one piece out (KitBook.takeOne)
//   take(p, piece)   -> the piece in, with its wear (KitBook.save)
// A pseudonym with no CID has no backpack.
"use strict";
const { CATALOG } = require("../../src/plugins/artifacts/catalog.js");
const { addTo, fresh } = require("../../src/plugins/artifacts/pack.js");
const { ZERO_KIT, copyKit } = require("../mission/shop-items.cjs");

const EMPTY = Object.freeze({ pack: [] });
const known = (type) => typeof type === "string" && Object.prototype.hasOwnProperty.call(CATALOG.types, type);
// the piece a give takes from `s`: by "the slot's last piece"
const PIECE = {
  true:  (s) => ({ type: s.type, left: s.left, hp: s.hp }),
  false: (s) => ({ type: s.type, ...fresh(CATALOG, s.type) }),
};

class ClanKits {
  constructor({ kits, ids }) {
    this.kits = kits;   // KitBook (kitOf, save, takeOne, seatOf)
    this.ids = ids;     // ClanIds (cidOf)
  }

  cid(p) { return this.ids.cidOf(p) || null; }
  kitOf(cid) { return (cid && this.kits.kitOf(cid)) || EMPTY; }

  pieceOf(p, type) {
    const s = this.kitOf(this.cid(p)).pack.find((x) => x.type === type && x.count > 0);
    return s ? PIECE[s.count === 1](s) : null;
  }

  fits(p, type) {
    const cid = this.cid(p);
    if (!cid || !known(type)) return false;
    return addTo(copyKit(this.kits.kitOf(cid) || ZERO_KIT).pack, CATALOG, type, 1) === 0;
  }

  busy(p) {
    const cid = this.cid(p);
    return !!cid && !!this.kits.seatOf(cid);
  }

  held(p) { return this.kitOf(this.cid(p)).pack.map((s) => ({ type: s.type, count: s.count })); }

  give(p, type) {
    const cid = this.cid(p);
    return cid ? this.kits.takeOne(cid, type) : null;
  }

  take(p, piece) {
    const cid = this.cid(p);
    if (!cid || !piece || !known(piece.type)) return;
    const kit = copyKit(this.kits.kitOf(cid) || ZERO_KIT);
    addTo(kit.pack, CATALOG, piece.type, 1, piece.left, piece.hp);
    this.kits.save(cid, kit);
  }
}

module.exports = { ClanKits };
