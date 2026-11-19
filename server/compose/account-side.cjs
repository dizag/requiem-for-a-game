// account-side.cjs — buildAccountSide: the composition root's builder of
// the identity side of one relay — the id tickets, the gate of the
// sockets and the POST /ident limiter.
/* containers-login Task 2. It reads no environment: the id key and rawIds
   (no PAC_FIREBASE_PROJECT) come from net-server.js. Each build has its own
   limiter (no module-level state). sessions (AccountSessions) comes in
   Task 3; until then the gate's claim is a no-op. */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");
const { IdTickets } = require("../identity/id-tickets.cjs");
const { IdentityGate } = require("../identity/identity-gate.cjs");
const { RateLimiter } = require("../http/rate-limiter.cjs");

function buildAccountSide({ idKey, rawIds, clock, idMax, sessions }) {
  const tickets = new IdTickets({ key: idKey, clock, accountTtlMs: N.ACCOUNT_TICKET_MS,
                                  idBytes: N.GUEST_ID_BYTES });
  const identity = new IdentityGate({ tickets, rawIds, idMax, sessions,
                                      tabMax: N.TAB_MAX, keyMax: N.KEY_MAX });
  const limiter = new RateLimiter({ clock, perMin: N.IDENT_PER_MIN });
  return { tickets, identity, idents: { tickets, limiter } };
}

module.exports = { buildAccountSide };
