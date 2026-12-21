// account-side.cjs — buildAccountSide: the composition root's builder of
// the identity side of one relay — the id tickets, the gate of the
// sockets, the sessions (the newest tab wins) and the POST /ident limiter.
/* containers-login Task 2. It reads no environment: the id key and rawIds
   (no PAC_FIREBASE_PROJECT) come from net-server.js. Each build has its own
   limiter and sessions (no module-level state). Task 3: the gate claims
   each identified socket in AccountSessions; the root releases it at the
   socket's close (net-server.js, beside ResumeWindow's close). Fix round
   1: onEvicted (the seat's close path) comes from net-server.js.
   Task 5: the accounts' profiles (ProfileBook on the relay's store; the
   root loads them right after loadAll) and {t:"profile"} (ProfileQueries).
   An account's lastSeen is touched at its ident and at its socket's close
   (onClose, which also releases the session) — never per tick.
   Task 6: ProfileStats counts the game's events (net-server.js's bus;
   a side built alone has a bus of its own) into the profiles.
   players-admin Task 5: nickOf (PlayerDirectory) gives the ident reply's nick.
   players-admin Task 9: banned (BanGate.refuses) goes to the gate; a new
   guest made at ident is the bus's "guestIssued" (its visit). */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");
const { IdTickets } = require("../identity/id-tickets.cjs");
const { IdentityGate } = require("../identity/identity-gate.cjs");
const { RateLimiter } = require("../http/rate-limiter.cjs");
const { AccountSessions } = require("../identity/account-sessions.cjs");
const { ProfileBook } = require("../profile/profile-book.cjs");
const { ProfileQueries } = require("../profile/profile-queries.cjs");
const { ProfileStats } = require("../profile/profile-stats.cjs");
const { RelayEvents } = require("../events.cjs");

const sendJson = (ws, msg) => ws.send(JSON.stringify(msg));

function buildAccountSide({ idKey, rawIds, clock, idMax, onEvicted, store, events = new RelayEvents(),
                            nickOf = () => "", banned = () => false }) {
  const profiles = new ProfileBook({ store, clock, seenStepMs: N.SEEN_STEP_MS, historyKeep: N.HISTORY_KEEP });
  const profileQueries = new ProfileQueries({ profiles });
  new ProfileStats({ events, profiles });     // it lives on as the bus's listener
  const sessions = new AccountSessions({ send: sendJson, closeCode: N.CLOSE_ELSEWHERE, onEvicted });
  const tickets = new IdTickets({ key: idKey, clock, accountTtlMs: N.ACCOUNT_TICKET_MS,
                                  idBytes: N.GUEST_ID_BYTES });
  // final fix I1: POST /ident and the socket's mint share one limiter
  const limiter = new RateLimiter({ clock, perMin: N.IDENT_PER_MIN });
  const identity = new IdentityGate({ tickets, rawIds, idMax, sessions,
                                      tabMax: N.TAB_MAX, keyMax: N.KEY_MAX,
                                      onAccount: (id) => profiles.seen(id), guests: limiter,
                                      // owner 2026-12-14: the bus's "identified" (CarrierReminder)
                                      onIdentified: (ws) => events.emit("identified", ws), nickOf, banned,
                                      onGuest: (ws) => events.emit("guestIssued", ws) });
  // a socket's close: its session goes; an account was last seen now
  const onClose = (ws) => {
    sessions.release(ws);
    if (ws.kind === "account") profiles.seen(ws.cid);
  };
  return { tickets, identity, sessions, profiles, profileQueries, onClose, idents: { tickets, limiter } };
}

module.exports = { buildAccountSide };
