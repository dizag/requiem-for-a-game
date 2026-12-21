// compose/ban-side.cjs — buildBanSide: the owner's bans of one relay — the
// ban record (Firestore, else next to PAC_DATA, else memory), its own
// RecordQueue on the ONE shared daily budget (kindOf "account": a ban is
// never lost to the guest reserve), the BanBook, its BanGate and the door
// that shuts a banned address out of a new socket.
//   load()   the book's bans (before the relay listens)
//   start()  the queue's timer
//   stop()   the queue's last flush
/* players-admin Task 9 (the wiring of Task 8's parts). */
"use strict";
const crypto = require("crypto");
const N = require("../../src/config/relay-numbers.cjs");
const { pickBanRecord } = require("../players/ban-record.cjs");
const { RecordQueue } = require("../players/record-queue.cjs");
const { BanBook } = require("../players/ban-book.cjs");
const { BanGate } = require("../players/ban-gate.cjs");
const { banDoor } = require("../players/ban-door.cjs");

function buildBanSide({ db, documentId, dataPath, fs, clock, budget, log, ids = () => crypto.randomUUID() }) {
  const record = pickBanRecord({ db, documentId, dataPath, fs });
  const queue = new RecordQueue({ write: (id, ban) => record.put(ban), budget, kindOf: () => "account",
                                  flushMs: N.PLAYERS_FLUSH_MS, clock, log });
  const book = new BanBook({ record, queue, clock, ids });
  const gate = new BanGate({ bans: book });
  return {
    book, gate, door: banDoor(gate),
    load: () => book.load(),
    start: () => queue.start(),
    stop: () => queue.stop(),
  };
}

module.exports = { buildBanSide };
