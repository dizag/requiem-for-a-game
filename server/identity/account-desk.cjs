// account-desk.cjs — AccountDesk: login and logout over the socket
// ({t:"auth", token, tab} and {t:"logout"}; spec D3, C1, C3).
/* containers-login Task 8. onAuth checks, in order: no auth port -> "off";
   over perMin per socket, or an auth of this socket still in flight ->
   "busy"; a token that is not a string of 1..tokenMax, or a bad tab ->
   "bad" (verify is not called); the port's verdict: null -> "bad", an
   unconfirmed e-mail -> "unverified" (the socket stays a guest, D3). A
   verified account: profiles.ensure(uid); a guest's holdings move to uid
   (mover.move, only when ws.kind === "guest"); the guest's sockets (this
   tab's room and lobby sockets) leave the guest's session and are claimed
   under uid (evicting uid's other tabs, C1); the reply carries a fresh
   12 h id ticket. A re-auth of the same uid only renews the ticket. A
   socket closed while its token was checked is left alone; one closed
   while the move was committed is not claimed (and gets no reply).
   onLogout: the socket's session goes, the socket is unidentified again
   (no cid, kind, tab), reply "out"; the page re-idents as its guest (C3).
   Only uid ever reaches here (AuthPort): no name, no e-mail is kept or
   sent. The token is never logged.
   players-admin Task 5: the Google first name seeds the account's nick
   (nickSeed) AFTER the move, so a guest's own nick, carried by the move,
   wins; the "ok" reply carries the account's nick (nickOf). onTaken(ws)
   runs for each socket taken under the account, onOut(ws) at a logout
   before the socket's id is cleared (the visits, Task 9).
   Final fix wave C2: banned(ws, uid) (BanGate.refuses: the uid, or the
   socket's address) is asked after the verify and before anything moves.
   A banned account is refused the way IdentityGate refuses: the panel's
   pending login ends ({t:"auth", k:"bad"}), then {t:"ident", k:"banned"}
   (the page's banned path) and the socket is closed — no profile, no move,
   no claim. Default: nobody is banned.
   owner 2026-12-21: isAdmin(r) (AdminIdentity over the auth port's verify
   result) adds admin:true to the "ok" reply of an owner's login, so the page
   shows its admin icon; for anyone else the field is absent. Only the flag
   goes out, never the e-mail. Default: nobody is admin. */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");
const { RateLimiter } = require("../http/rate-limiter.cjs");

const reply = (ws, msg) => ws.send(JSON.stringify({ t: "auth", ...msg }));
const okString = (s, max) => typeof s === "string" && s.length > 0 && s.length <= max;
const OPEN_MAX = 1;   // readyState above this: closing or closed
const isOpen = (ws) => !(ws.readyState > OPEN_MAX);
// the "ok" reply's admin field: present only for an owner
const ADMIN_FLAG = { true: { admin: true }, false: {} };

class AccountDesk {
  constructor({ auth, tickets, sessions, profiles, mover, clock, tokenMax, perMin, tabMax = N.TAB_MAX,
                onErr = (e) => console.log("[вход] не мина: " + e.message),
                nickOf = () => "", nickSeed = () => {}, onTaken = () => {}, onOut = () => {},
                banned = () => false, isAdmin = () => false }) {
    this.auth = auth;           // AuthPort (verify) or null: no login on this relay
    this.tickets = tickets;     // IdTickets (forAccount)
    this.sessions = sessions;   // AccountSessions (claim, release, socketsOf)
    this.profiles = profiles;   // ProfileBook (ensure, seen)
    this.mover = mover;         // PlayerMove (move)
    this.tokenMax = tokenMax;   // the longest token
    this.tabMax = tabMax;       // the longest tab token
    this.onErr = onErr;         // an unexpected failure (never the token)
    this.nickOf = nickOf;       // uid -> the account's nick ("" for none)
    this.nickSeed = nickSeed;   // (uid, firstName) -> a first nick, only when it has none
    this.onTaken = onTaken;     // ws -> a socket was taken under the account
    this.onOut = onOut;         // ws -> the socket logs out (its cid still set)
    this.banned = banned;       // (ws, uid) -> true: this account or address is banned (BanGate)
    this.isAdmin = isAdmin;     // the auth port's result -> true: an owner (AdminIdentity)
    this.limiter = new RateLimiter({ clock, perMin });   // keyed by the socket
    this.inFlight = new WeakSet();
    this.verdicts = {
      none: (ws) => reply(ws, { k: "bad" }),
      unverified: (ws) => reply(ws, { k: "unverified" }),
      verified: (ws, r, tab) => this.login(ws, r.uid, tab, r.firstName, this.isAdmin(r) === true),
    };
  }

  async onAuth(ws, m) {
    if (ws.admin) return;
    if (!this.auth) { reply(ws, { k: "off" }); return; }
    if (this.inFlight.has(ws) || !this.limiter.allow(ws)) { reply(ws, { k: "busy" }); return; }
    if (!okString(m.token, this.tokenMax) || !okString(m.tab, this.tabMax)) {
      reply(ws, { k: "bad" }); return;
    }
    this.inFlight.add(ws);
    try {
      const r = await this.auth.verify(m.token);
      if (!isOpen(ws)) return;
      await this.verdicts[verdictOf(r)](ws, r, m.tab);
    } catch (e) {
      this.onErr(e);
      reply(ws, { k: "bad" });
    } finally {
      this.inFlight.delete(ws);
    }
  }

  async login(ws, uid, tab, firstName, admin = false) {
    if (this.banned(ws, uid)) { refuseBanned(ws); return; }
    this.profiles.ensure(uid);
    if (ws.cid !== uid) await this.switchTo(ws, uid, tab);
    else this.take(ws, uid, tab);
    this.nickSeed(uid, firstName);   // after the move: a carried guest nick wins
    if (!isOpen(ws)) return;
    const t = this.tickets.forAccount(uid);
    reply(ws, { k: "ok", id: t.id, key: t.key, nick: this.nickOf(uid), ...ADMIN_FLAG[admin] });
  }
  // the socket and its tab's mates leave their id for uid
  async switchTo(ws, uid, tab) {
    const from = ws.cid;
    const mates = from ? this.sessions.socketsOf(from) : [];
    if (!mates.includes(ws)) mates.push(ws);
    for (const s of mates) this.sessions.release(s);   // before the cid changes
    if (ws.kind === "guest") await this.mover.move(from, uid);
    // fix round 1: the move's commit is awaited; a socket that closed
    // meanwhile (its close released nothing) is never claimed
    for (const s of mates) if (isOpen(s)) this.take(s, uid, tab);
  }
  take(ws, uid, tab) {
    ws.cid = uid; ws.kind = "account"; ws.tab = tab;
    this.sessions.claim(uid, tab, ws);
    this.onTaken(ws);
  }

  onLogout(ws) {
    if (ws.admin) return;
    this.sessions.release(ws);
    if (ws.kind === "account") this.profiles.seen(ws.cid);
    this.onOut(ws);
    ws.cid = undefined; ws.kind = undefined; ws.tab = undefined;
    reply(ws, { k: "out" });
  }
}

// a banned account: the login ends, the page hears banned, the socket goes
function refuseBanned(ws) {
  reply(ws, { k: "bad" });
  ws.send(JSON.stringify({ t: "ident", k: "banned" }));
  ws.close();
}

// the auth port's result -> a key of the verdict table
function verdictOf(r) {
  if (!r) return "none";
  return r.verified ? "verified" : "unverified";
}

module.exports = { AccountDesk };
