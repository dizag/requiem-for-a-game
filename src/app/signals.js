// src/app/signals.js — SOLID split Task 15: the relay's word on my mazes
// (any socket: a room's or the lobby's), moved from main.js onSignal.
// A {t: handler} table: home / owned / lost / alert change PageState and
// the alert bar, then the lobby socket opens (once I own a maze) and the
// lobby hears the new mazes; the transit types go to the portal only
// (world-map Task 10, R14). A handler answers false when the message is
// not one to act on (no code): nothing else happens, as before.
//   o.state: PageState; o.alertBar: code() / show(code, n) / hide();
//   o.portal: onTransit(m); o.lobby: setMine(mine, home) / setOwned(owned);
//   o.openPresence(onMsg) -> the lobby socket (home() asks a new MY MAZE)
import { TRANSIT_T } from "../adapters/net-relay/relay-net.js";

export class SignalRouter {
  #state; #alertBar; #portal; #lobby; #openPresence; #table;

  constructor({ state, alertBar, portal, lobby, openPresence }){
    this.#state = state;
    this.#alertBar = alertBar;
    this.#portal = portal;
    this.#lobby = lobby;
    this.#openPresence = openPresence;
    const table = {
      home: (m) => this.#home(m),
      owned: (m) => this.#owned(m),
      lost: (m) => this.#lost(m),
      alert: (m) => this.#alert(m),
    };
    for (const t of TRANSIT_T) table[t] = (m) => this.#transit(m);
    this.#table = table;
  }

  onSignal(m){
    if (!m) return;
    const h = typeof m.t === "string" && Object.hasOwn(this.#table, m.t) ? this.#table[m.t] : null;
    if (!h || !h(m)) return;
    this.ensurePresence();
    const s = this.#state;
    if (this.#lobby){ this.#lobby.setMine(s.mine, s.homeCode); this.#lobby.setOwned(s.owned); }
  }

  // the lobby socket, once this identity owns a maze
  ensurePresence(){
    const s = this.#state;
    if (s.presence || !s.mine.size) return;
    s.presence = this.#openPresence((m) => this.onSignal(m));
  }

  #home(m){
    const s = this.#state;
    if (typeof m.code === "string" && m.code) s.homeCode = m.code;
    if (m.owned && s.homeCode){ s.addMine(s.homeCode); s.owned = true; }
    return true;
  }

  #owned(m){
    if (!m.code) return false;
    const s = this.#state;
    s.addMine(m.code);
    if (m.code === s.homeCode) s.owned = true;
    return true;
  }

  #lost(m){
    if (!m.code) return false;
    const s = this.#state;
    s.dropMine(m.code);
    if (this.#alertBar.code() === m.code) this.#alertBar.hide();
    // my MY MAZE went: the relay has a new starter code for me
    if (m.code === s.homeCode){ s.owned = false; s.homeCode = ""; if (s.presence) s.presence.home(); }
    return true;
  }

  #alert(m){
    if (!m.code) return false;
    const s = this.#state;
    s.addMine(m.code);
    if (!(s.cur && s.cur.net && s.curCode === m.code)) this.#alertBar.show(m.code, m.n | 0);
    return true;
  }

  // world-map Task 10 (R14): the lobby's socket; no lobby update after it
  #transit(m){
    this.#portal.onTransit(m);
    return false;
  }
}
