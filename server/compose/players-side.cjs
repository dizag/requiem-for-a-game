// compose/players-side.cjs — buildPlayersSide: the composition root's builder
// of the players part — the directory record (Firestore, else next to
// PAC_DATA, else memory), its RecordQueue on the relay's ONE shared daily
// budget, PlayerDirectory and NickDesk. The bus's "playerMoved" carries a
// guest's nick to the account it logged in as. exports: the player sections
// of GET /export (player-exports.cjs) for HttpRoutes.
//   start()  loads the directory and the bans (before the relay listens), then the queue's timer;
//            it rejects when the bans read fails, the same as the directory read
//   stop()   the queue's last flush (never rejects)
/* players-admin Task 5 (minimal, ruling F6); Task 9 adds the visits, the
   bans and the exports here. A directory row's write books "account" for
   an account and "guest" otherwise (the guest reserve).
   players-admin Task 7: the visit record and the exports. Until Task 9's
   BanBook, the bans are the record's, read once at start (nothing writes
   them before Task 8/9); Task 9 hands its BanBook (list()) to the exports. */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");
const { pickDirectoryRecord } = require("../players/directory-record.cjs");
const { RecordQueue } = require("../players/record-queue.cjs");
const { PlayerDirectory } = require("../players/player-directory.cjs");
const { NickDesk } = require("../players/nick-desk.cjs");
const { pidGate } = require("../players/pid-safe.cjs");
const { pickVisitRecord } = require("../players/visit-record.cjs");
const { pickBanRecord } = require("../players/ban-record.cjs");
const { playerExports } = require("../players/player-exports.cjs");

// a row's kind -> the budget kind: only an account's row is kept past the guest reserve
const BOOKED = { account: "account" };
const directoryKind = (row) => BOOKED[row.kind] || "guest";

function buildPlayersSide({ db, documentId, dataPath, fs, clock, budget, events, log = console.log }) {
  const record = pickDirectoryRecord({ db, documentId, dataPath, fs });
  const queue = new RecordQueue({ write: (pid, row) => record.put(pid, row), budget, kindOf: directoryKind,
                                  flushMs: N.PLAYERS_FLUSH_MS, clock, log });
  const directory = new PlayerDirectory({ record, queue, clock, safe: pidGate({ log }) });
  const nickDesk = new NickDesk({ directory, perMin: N.NICK_PER_MIN, clock });
  events.on("playerMoved", (move) => directory.onMoved(move));
  const visits = pickVisitRecord({ db, documentId, dataPath, fs });
  const banRecord = pickBanRecord({ db, documentId, dataPath, fs });
  let banList = [];
  const bans = { list: () => banList };
  const loadBans = () => banRecord.readAll().then((list) => { banList = list; });
  return {
    directory, nickDesk, visits,
    exports: playerExports({ directory, bans, visits }),
    start: () => Promise.all([directory.load(), loadBans()])
      .then(() => { queue.start(); log("players: directory record: " + record.kind); }),
    stop: () => queue.stop().catch(() => {}),   // a failed flush is logged by the queue
  };
}

module.exports = { buildPlayersSide };
