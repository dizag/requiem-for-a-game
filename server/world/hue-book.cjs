// hue-book.cjs — HueBook: every player's COLOUR SQUARE {x, y}, set once and
// never changed (the owner: a player's colour must not change). The maps
// colour a player by this square (MapKnowledge.ownerHome / seatsOf). It is
// the CID's first placed home; losing or freeing that square keeps it.
/* Ids: keyed by the player id the wallets use (ws.cid). claim sets it only
   when absent and sends one {k:"hue"} op to the store without waiting (a
   failure is logged, as the other books do). move (guest -> account): `to`
   keeps its own, else takes `from`'s; the caller commits the op. */
"use strict";

class HueBook {
  constructor({ store, onStoreErr, tagOf }) {
    this.store = store;
    this.onStoreErr = onStoreErr;   // what -> (e) => log
    this.tagOf = tagOf;             // cid -> its short log tag
    this.sqs = new Map();           // cid -> {x, y}
  }

  // the stored squares, once at startup ({pid: {x, y}} or null)
  load(map) {
    for (const [cid, sq] of Object.entries(map || {})) this.sqs.set(cid, { x: sq.x, y: sq.y });
  }
  // the CID's colour square {x, y} (a copy) or null
  of(cid) {
    const sq = this.sqs.get(cid);
    return sq ? { x: sq.x, y: sq.y } : null;
  }
  // set once: false when the CID has one already (or nothing to set)
  claim(cid, sq) {
    if (!cid || !sq || this.sqs.has(cid)) return false;
    const mine = { x: sq.x, y: sq.y };
    this.sqs.set(cid, mine);
    this.store.commit([{ k: "hue", pid: cid, sq: mine }])
      .catch(this.onStoreErr("цвят на " + this.tagOf(cid)));
    return true;
  }
  // login merge, in memory: `to` takes `from`'s when it has none; returns
  // `to`'s square after the move (a copy) or null — the caller commits it
  move(from, to) {
    const mine = this.sqs.get(from);
    this.sqs.delete(from);
    if (mine && !this.sqs.has(to)) this.sqs.set(to, mine);
    return this.of(to);
  }
}

module.exports = { HueBook };
