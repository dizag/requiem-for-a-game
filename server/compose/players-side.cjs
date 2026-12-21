// compose/players-side.cjs — buildPlayersSide: the composition root's builder
// of the players part — the directory record (Firestore, else next to
// PAC_DATA, else memory), its RecordQueue on the relay's ONE shared daily
// budget, PlayerDirectory and NickDesk; the bans (ban-side.cjs: BanBook,
// BanGate, the door); the visits (visit-side.cjs: the record, the
// VisitTracker on the bus). The bus's "playerMoved" carries a guest's nick to
// the account it logged in as. exports: the player sections of GET /export
// (player-exports.cjs) for HttpRoutes — the live BanBook is their bans.
//   start()  loads the directory and the bans (before the relay listens), then the queues' timers
//            and the geo's load (not awaited: lookups are "?" until it is done);
//            it rejects when either read fails
//   stop()   every open visit ends now, then every queue's last flush, then the geo's timer;
//            never rejects nor throws: a failed step is logged by its error's name only
/* players-admin Task 5 (minimal, ruling F6); Task 7: the visit record and
   the exports; Task 9: the BanBook in place of the one-time bans read, the
   VisitTracker, the geo (PAC_GEO_DB: geoPath; a test hands geo in). A
   directory row's write books "account" for an account and "guest"
   otherwise (the guest reserve). */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");
const { pickDirectoryRecord } = require("../players/directory-record.cjs");
const { RecordQueue } = require("../players/record-queue.cjs");
const { PlayerDirectory } = require("../players/player-directory.cjs");
const { NickDesk } = require("../players/nick-desk.cjs");
const { pidGate } = require("../players/pid-safe.cjs");
const { playerExports } = require("../players/player-exports.cjs");
const { pickGeo } = require("../geo/pick-geo.cjs");
const { buildBanSide } = require("./ban-side.cjs");
const { buildVisitSide } = require("./visit-side.cjs");

// a row's kind -> the budget kind: only an account's row is kept past the guest reserve
const BOOKED = { account: "account" };
const directoryKind = (row) => BOOKED[row.kind] || "guest";
// final fix wave T4: one shutdown step, its sync throw or rejection caught and
// logged by the error's name only (never its text: a doc path may carry a pid)
const nameOf = (e) => (e && typeof e.name === "string" && e.name) || "error";
const settled = (step, log) => Promise.resolve().then(step)
  .catch((e) => log("players: stop step failed (" + nameOf(e) + ")"));

function buildPlayersSide({ db, documentId, dataPath, fs, clock, budget, events, log = console.log,
                            geoPath = "", geo = pickGeo({ path: geoPath, fs, clock, log }), ids }) {
  const record = pickDirectoryRecord({ db, documentId, dataPath, fs });
  const queue = new RecordQueue({ write: (pid, row) => record.put(pid, row), budget, kindOf: directoryKind,
                                  flushMs: N.PLAYERS_FLUSH_MS, clock, log });
  const directory = new PlayerDirectory({ record, queue, clock, safe: pidGate({ log }) });
  const nickDesk = new NickDesk({ directory, perMin: N.NICK_PER_MIN, clock });
  events.on("playerMoved", (move) => directory.onMoved(move));
  const bans = buildBanSide({ db, documentId, dataPath, fs, clock, budget, log, ids });
  const visitSide = buildVisitSide({ db, documentId, dataPath, fs, clock, budget, events, log, geo, directory });
  const { visits, tracker } = visitSide;
  return {
    directory, nickDesk, visits, tracker, bans: bans.book, gate: bans.gate, door: bans.door,
    exports: playerExports({ directory, bans: bans.book, visits }),
    start: () => Promise.all([directory.load(), bans.load()])
      .then(() => {
        queue.start(); bans.start(); visitSide.start(); log("players: directory record: " + record.kind);
        settled(() => geo.start(), log);   // final fix wave I2: the .mmdb loads off the start's path
      }),
    stop: () => {
      const visitsDone = settled(() => visitSide.stop(), log);   // first: the ended visits add to their rows
      return Promise.all([visitsDone, settled(() => bans.stop(), log), settled(() => queue.stop(), log),
                          settled(() => geo.stop(), log)]).then(() => {});
    },
  };
}

module.exports = { buildPlayersSide };
