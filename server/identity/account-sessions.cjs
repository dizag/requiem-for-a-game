// account-sessions.cjs — AccountSessions: the newest tab of an id wins.
// claim(id, tab, ws) closes every open socket of id from another tab
// ({t:"ident", k:"elsewhere"}, then closeCode); one tab's sockets (its room
// socket and its lobby socket) stay together.
/* containers-login Task 3. The map is per instance: id -> {tab, sockets}.
   Evicted sockets leave the map before they are closed, so their close
   (release) later never touches the new tab (review focus 3). A socket the
   gate never claimed (today's raw m.id) is in no set: release ignores it.
   The seat of an evicted socket goes the way of any close: ResumeWindow
   holds it, and the newer tab resumes it as after a reload. Fix round 1:
   onEvicted(ws) runs that close path at once — the socket's own "close"
   comes only after the old tab's close handshake, and the newer tab's
   resume must find the seat's resume window already open. */
"use strict";

const ELSEWHERE = Object.freeze({ t: "ident", k: "elsewhere" });

class AccountSessions {
  constructor({ send, closeCode, onEvicted = () => {} }) {
    this.send = send;            // (ws, msg) -> the relay's JSON send
    this.closeCode = closeCode;  // the close code of an evicted socket
    this.onEvicted = onEvicted;  // ws -> its seat's close path, now
    this.byId = new Map();       // id -> { tab, sockets: Set<ws> }
  }

  claim(id, tab, ws) {
    const held = this.byId.get(id);
    if (held && held.tab === tab) { held.sockets.add(ws); return; }
    this.byId.set(id, { tab, sockets: new Set([ws]) });
    if (held) for (const old of held.sockets) this.evict(old);
  }
  evict(ws) {
    this.send(ws, ELSEWHERE);
    ws.close(this.closeCode);
    this.onEvicted(ws);
  }

  release(ws) {
    const held = ws && this.byId.get(ws.cid);
    if (!held || !held.sockets.delete(ws)) return;
    if (held.sockets.size === 0) this.byId.delete(ws.cid);
  }

  // Task 8: the sockets id holds now (a copy; a login moves them all)
  socketsOf(id) {
    const held = this.byId.get(id);
    return held ? [...held.sockets] : [];
  }

  tabOf(id) {
    const held = this.byId.get(id);
    return held ? held.tab : null;
  }
}

module.exports = { AccountSessions };
