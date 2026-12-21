// identity-gate.cjs — IdentityGate: who a socket is. {t:"ident", id, key,
// tab} with a valid ticket sets ws.cid; today's raw m.id only when rawIds.
/* containers-login Task 2. The ticket's verdict picks the answer from a
   table: guest / account accept the id; an expired account ticket answers
   "expired" and sets nothing; anything else (no key, a bad or over-long
   key) gets a fresh guest, never the asked id (review focus 1). A missing
   or over-long tab is "bad". An identified socket keeps its cid; an admin
   socket is never identified. sessions (AccountSessions, Task 3) is
   optional: without it, claim is a no-op. Task 5: onAccount(id) runs when
   an account (not a guest) is identified — the relay's ProfileBook.seen;
   optional, default nothing. Final fix wave I1: guests (the RateLimiter
   POST /ident uses) counts the mints per client address (ws.addr, set at
   the socket's connection); past it the answer is "later" and nothing is
   set. A valid ticket is never counted. Optional: none = no limit.
   Clans part 1: {side: true} is the clans page beside the game. A valid
   ticket names the socket (ws.side) but claims no tab, so the game's tab
   is never pushed out; anything else is "bad" — no guest is made.
   players-admin Task 5: the "ok" reply carries the player's own nick
   (nickOf, PlayerDirectory; "" for none) — never anyone else's.
   players-admin Task 8: banned(ws, id) (BanGate.refuses: the asked id,
   else the socket's cid, or ws.addr) is asked before the verdict table;
   a banned socket gets {k:"banned"}, nothing is set and it is closed (so
   no raw m.id names it later). Default: nobody is banned.
   players-admin Task 9: onGuest(ws) runs when a new guest is made at ident
   (the bus's "guestIssued": its visit starts; "identified"'s listeners are
   left as they were); a banned raw m.id (rawIds, dev only) is refused the
   same way and never names the socket. */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");

const reply = (ws, msg) => ws.send(JSON.stringify({ t: "ident", ...msg }));
const okString = (s, max) => typeof s === "string" && s.length > 0 && s.length <= max;

class IdentityGate {
  constructor({ tickets, rawIds, idMax, sessions, tabMax = N.TAB_MAX, keyMax = N.KEY_MAX,
                onAccount = () => {}, onIdentified = () => {}, guests = { allow: () => true },
                nickOf = () => "", banned = () => false, onGuest = () => {} }) {
    this.tickets = tickets;     // IdTickets (issueGuest, check, expired)
    this.rawIds = rawIds;       // true: a raw m.id (not "g-") is still a CID
    this.idMax = idMax;         // the longest CID
    this.tabMax = tabMax;       // the longest tab token
    this.keyMax = keyMax;       // the longest ticket
    this.sessions = sessions || { claim() {} };
    this.onAccount = onAccount;     // id -> an account was identified
    this.onIdentified = onIdentified; // ws -> a guest or account was accepted (owner 2026-12-14)
    this.guests = guests;           // RateLimiter: allow(client address)
    this.nickOf = nickOf;           // id -> the player's own nick ("" for none)
    this.banned = banned;           // (ws, id) -> true: this id or address is banned (BanGate)
    this.onGuest = onGuest;         // ws -> a new guest was made at ident (players-admin T9)
    this.verdicts = {
      guest: (ws, id, tab) => this.accept(ws, id, "guest", tab),
      account: (ws, id, tab) => { this.accept(ws, id, "account", tab); this.onAccount(id); },
      expired: (ws) => reply(ws, { k: "expired" }),
      none: (ws, id, tab) => this.newGuest(ws, tab),
    };
  }

  onIdent(ws, m) {
    if (ws.admin) return;
    if (this.banned(ws, ws.cid || m.id)) { this.refuse(ws); return; }
    if (ws.cid) { this.replyOk(ws, ws.cid); return; }
    if (!okString(m.tab, this.tabMax)) { reply(ws, { k: "bad" }); return; }
    if (m.side === true) { this.sideIdent(ws, m); return; }
    this.verdicts[this.verdictOf(m.id, m.key)](ws, m.id, m.tab);
  }
  verdictOf(id, key) {
    if (!okString(id, this.idMax) || !okString(key, this.keyMax)) return "none";
    return this.tickets.check(id, key) || (this.tickets.expired(id, key) ? "expired" : "none");
  }
  accept(ws, id, kind, tab) {
    ws.cid = id; ws.kind = kind; ws.tab = tab;
    this.sessions.claim(id, tab, ws);
    this.replyOk(ws, id);
    this.onIdentified(ws);
  }
  refuse(ws) { reply(ws, { k: "banned" }); ws.close(); }
  replyOk(ws, id) { reply(ws, { k: "ok", id, nick: this.nickOf(id) }); }
  sideIdent(ws, m) {
    const v = this.verdictOf(m.id, m.key);
    if (v !== "guest" && v !== "account") { reply(ws, { k: v === "expired" ? "expired" : "bad" }); return; }
    ws.cid = m.id; ws.kind = v; ws.tab = m.tab; ws.side = true;
    reply(ws, { k: "ok", id: m.id });
  }
  newGuest(ws, tab) {
    if (!this.guests.allow(ws.addr || "")) { reply(ws, { k: "later" }); return; }
    const g = this.tickets.issueGuest();
    ws.cid = g.id; ws.kind = "guest"; ws.tab = tab;
    this.sessions.claim(g.id, tab, ws);
    reply(ws, { k: "new", id: g.id, key: g.key });
    this.onGuest(ws);
  }

  // today's step 4: a non-empty string m.id, cut to idMax, once, never on
  // an admin socket — and only while rawIds, never a "g-" id. -> true when
  // the id is refused (banned): the router stops there (final fix wave T9)
  rawId(ws, m) {
    if (!this.rawIds || ws.cid || ws.admin) return false;
    if (typeof m.id !== "string" || !m.id || m.id.startsWith("g-")) return false;
    if (this.banned(ws, m.id)) { this.refuse(ws); return true; }
    ws.cid = m.id.slice(0, this.idMax);
    return false;
  }
}

module.exports = { IdentityGate };
