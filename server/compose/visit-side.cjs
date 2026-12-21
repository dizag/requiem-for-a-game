// compose/visit-side.cjs — buildVisitSide: the visits of one relay — the
// visit record (Firestore, else next to PAC_DATA, else memory), its
// RecordQueue on the ONE shared daily budget (an account's visit books
// "account", a guest's "guest": dropped at the guest reserve), the
// VisitTracker, and the bus events that drive it. Admin and side sockets are
// left out by the tracker itself.
//   start()  the queue's timer
//   stop()   every open visit ends now, then the queue's last flush
/* players-admin Task 9. */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");
const { pickVisitRecord } = require("../players/visit-record.cjs");
const { RecordQueue } = require("../players/record-queue.cjs");
const { VisitTracker } = require("../players/visit-tracker.cjs");

// a visit's kind -> the budget kind: only an account's visit is kept past the guest reserve
const BOOKED = { account: "account" };
const visitKind = (v) => BOOKED[v.kind] || "guest";
// the bus: event -> what the tracker does with its socket
const VISIT_EVENTS = {
  identified: (tracker, ws) => tracker.enter(ws),
  guestIssued: (tracker, ws) => tracker.enter(ws),
  accountTaken: (tracker, ws) => tracker.enter(ws),
  loggedOut: (tracker, ws) => tracker.leave(ws, "switch"),
  socketClosed: (tracker, ws) => tracker.leave(ws, "close"),
};

function buildVisitSide({ db, documentId, dataPath, fs, clock, budget, events, log, geo, directory }) {
  const visits = pickVisitRecord({ db, documentId, dataPath, fs });
  const queue = new RecordQueue({ write: (id, v) => visits.append(v), budget, kindOf: visitKind,
                                  flushMs: N.PLAYERS_FLUSH_MS, clock, log });
  const tracker = new VisitTracker({ geo, directory, queue, clock, graceMs: N.VISIT_GRACE_MS });
  for (const [name, act] of Object.entries(VISIT_EVENTS)) events.on(name, (ws) => act(tracker, ws));
  return {
    visits, tracker,
    start: () => queue.start(),
    stop: () => { tracker.stop(); return queue.stop(); },
  };
}

module.exports = { buildVisitSide };
