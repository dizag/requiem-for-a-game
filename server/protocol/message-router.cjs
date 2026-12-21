// message-router.cjs — MessageRouter: one socket message to its handler, in
// the relay's fixed order (onMessage).
/* SOLID split Task 14 (was the "message" listener of startServer). The order:
   1. bad JSON is dropped, and so is JSON that is not a plain object (null,
      a number, a string, an array: final fix wave C1);
   2. the admin login {t:"admin"} (admin.onAdmin) — before the id line, so
      an admin message's id never becomes a CID; players-admin Task 2: the
      login is async (the token is checked) and not awaited — a rejection
      is caught and logged (no token, no e-mail), never unhandled;
   3. an admin socket's own room messages (admin.handles / admin.handle;
      its Object.hasOwn lookup is the admin's, as before);
   4. the identity: a non-empty string m.id becomes ws.cid, cut to idMax,
      once, never on an admin socket (per-tab, kept in page memory);
      containers-login Task 2: with an `identity` (IdentityGate), {t:"ident"}
      goes to identity.onIdent first, and step 4 is identity.rawId; a raw
      id it refuses (rawId -> true: banned, the socket closed) ends the
      frame there (final fix wave T9);
   5. the types handled before the swap guard (`before`: home);
   6. the swap guard (guard(ws, m) -> true = drop the message);
   7. the table of the other types; a type in no table is dropped.
   Clans part 1: a side socket (the clans page, IdentityGate) sends only
   "clan…" types; the rest is dropped after the identity step.
   Steps 5 and 7 take only a string t that is an own key of their table:
   the old `m.t === "X"` chain matched nothing else. A handler gets
   (ws, m, buf): buf is the raw message (O, XC and X use its length). */
"use strict";

const isPlain = (m) => m !== null && typeof m === "object" && !Array.isArray(m);
const owns = (table, t) => typeof t === "string" && Object.hasOwn(table, t);

class MessageRouter {
  constructor({ admin, idMax, before, guard, table, identity, log = console.error }) {
    this.admin = admin;             // AdminFeed (onAdmin, handles, handle)
    this.idMax = idMax;             // the longest CID (characters of m.id)
    this.before = before;           // t -> (ws, m, buf): before the swap guard
    this.guard = guard;             // (ws, m) -> true when the message is dropped
    this.table = table;             // t -> (ws, m, buf): after the swap guard
    this.identity = identity;       // IdentityGate (onIdent, rawId), optional
    this.log = log;                 // (...words): a failed admin login check
  }

  onMessage(ws, buf) {
    let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; }
    if (!isPlain(m)) return;
    if (m.t === "admin") { this.adminLogin(ws, m); return; }
    if (ws.admin && this.admin.handles(m.t)) { this.admin.handle(ws, m); return; }
    if (this.identity) {
      if (m.t === "ident") { this.identity.onIdent(ws, m); return; }
      if (this.identity.rawId(ws, m) === true) return;
    } else if (typeof m.id === "string" && m.id && !ws.cid && !ws.admin)
      ws.cid = m.id.slice(0, this.idMax);
    if (ws.side && !(typeof m.t === "string" && m.t.startsWith("clan"))) return;
    if (owns(this.before, m.t)) { this.before[m.t](ws, m, buf); return; }
    if (this.guard(ws, m)) return;
    if (owns(this.table, m.t)) this.table[m.t](ws, m, buf);
  }

  // step 2: the admin login runs on; its failure is only logged (its name)
  adminLogin(ws, m) {
    Promise.resolve(this.admin.onAdmin(ws, m))
      .catch((e) => this.log("admin login check failed:", (e && e.name) || "error"));
  }
}

module.exports = { MessageRouter };
