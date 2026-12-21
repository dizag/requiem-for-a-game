// ban-gate.cjs — BanGate({bans}): does a socket or an address stand banned
// (bans = BanBook: activeFor({pid, ip}))?
//   refuses(ws, id = ws.cid)  the id (the one asked at ident, else the socket's) or ws.addr
//   refusesAddr(addr)         an address alone (a new socket, POST /ident)
/* players-admin Task 8. The wiring (net-server's connect line, IdentityGate's
   banned, HttpRoutes' banned) is Task 9's. */
"use strict";

const orNull = (v) => (typeof v === "string" ? v : null);

class BanGate {
  constructor({ bans }) { this.bans = bans; }
  refuses(ws, id = ws.cid) { return !!this.bans.activeFor({ pid: orNull(id), ip: orNull(ws.addr) }); }
  refusesAddr(addr) { return !!this.bans.activeFor({ pid: null, ip: orNull(addr) }); }
}

module.exports = { BanGate };
