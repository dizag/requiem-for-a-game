// src/app/signals.js — SOLID split Task 15: the relay's word on my mazes
// (any socket: a room's or the lobby's), moved from main.js onSignal.
// A {t: handler} table: home / owned / lost / alert change PageState and
// the alert bar, then the lobby socket opens (once I own a maze) and the
// lobby hears whether I own my maze; the transit types go to the portal only
// (world-map Task 10, R14). A handler answers false when the message is
// not one to act on (no code): nothing else happens, as before.
//   o.state: PageState; o.alertBar: code() / show(code, n) / hide();
//   o.portal: onTransit(m); o.lobby: setOwned(owned);
//   o.openPresence(onMsg, {home}) -> the lobby socket (home() asks a new
//   MY MAZE; home:false = opened for the shop only, no {t:"home"} yet)
//   o.econ (economy Task 14, optional): {shop(m), fee(m), changed()} — the
//   relay's {t:"shop"} / {t:"fee"} answers go to shop / fee (nothing else
//   happens), and changed() follows every state change above (the fee
//   field shows where I own a square); economy Task 15: mission(m), the
//   taker's {t:"mission"} (the delivery window), routed the same way
//   maze tempo Task 8: tempo(m), the relay's {t:"tempo"} answer (the slider)
//   Market part 2 T6: courier(m), the poster's {t:"courier", id, why}
//   owner 2026-12-19: wallet(m), my balance {t:"wallet", points} (the points line)
//   remote command Task 5, optional: o.book (an AttackBook, shared with the
//   world map); o.onLost(code), a maze of mine lost (the side commander shuts)
//   owner 2026-12-08, optional: o.log {say(key, args)} (the event log): a
//   maze taken / lost, an attack on my maze starts / ends
//   owner 2026-12-14, optional: o.onMap(m), the lobby line's {t:"map"}
//   (a carrier's reload: the world map pulses the destination); nothing else happens
import { AttackBook } from "./command/attack-book.js";
import { TRANSIT_T, ECON_T } from "../adapters/net-relay/relay-net.js";

const NO_ECON = { shop(){}, fee(){}, mission(){}, tempo(){}, bait(){}, market(){}, courier(){}, wallet(){}, changed(){} };
const NO_LOG = { say(){} };
// by "the maze was under attack before this alert" and "it is now": the log's line
const ATTACK_LINE = {
  "false,true": "log.underAttack",
  "true,false": "log.attackOver",
};

export class SignalRouter {
  #state; #book; #alertBar; #portal; #lobby; #openPresence; #table; #econ; #onLost; #log; #onMap;
  #econOnly = false;   // T14 fix round 1: the lobby socket is the shop's only

  constructor({ state, alertBar, portal, lobby, openPresence, econ, book, onLost, log, onMap }){
    this.#log = log || NO_LOG;
    this.#onMap = onMap || (() => {});
    this.#book = book || new AttackBook();
    this.#onLost = onLost || (() => {});
    this.#state = state;
    this.#alertBar = alertBar;
    this.#portal = portal;
    this.#lobby = lobby;
    this.#openPresence = openPresence;
    this.#econ = { ...NO_ECON, ...(econ || {}) };
    const table = {
      home: (m) => this.#home(m),
      owned: (m) => this.#owned(m),
      lost: (m) => this.#lost(m),
      alert: (m) => this.#alert(m),
      map: (m) => { this.#onMap(m); return false; },
    };
    for (const t of TRANSIT_T) table[t] = (m) => this.#transit(m);
    for (const t of ECON_T) table[t] = (m) => { this.#econ[t](m); return false; };
    this.#table = table;
  }

  onSignal(m){
    if (!m) return;
    const h = typeof m.t === "string" && Object.hasOwn(this.#table, m.t) ? this.#table[m.t] : null;
    if (!h || !h(m)) return;
    this.ensurePresence();
    const s = this.#state;
    if (this.#lobby) this.#lobby.setOwned(s.owned);
    this.#econ.changed();
  }

  // the lobby socket, once this identity owns a maze (economy Task 14:
  // force = the lobby's shop needs it now, owner or not). Fix round 1: a
  // socket the shop opened for a non-owner says no {t:"home"} (that places
  // a home square); it does once this identity owns a maze
  ensurePresence(force){
    const s = this.#state;
    if (s.presence){
      if (this.#econOnly && s.mine.size){ this.#econOnly = false; s.presence.home(); }
      return;
    }
    if (!force && !s.mine.size) return;
    this.#econOnly = !s.mine.size;
    s.presence = this.#openPresence((m) => this.onSignal(m), { home: !this.#econOnly });
  }

  // a room opens (its net carries the shop now): the shop-only socket goes
  releaseEcon(){
    const s = this.#state;
    if (!this.#econOnly || !s.presence) return;
    this.#econOnly = false;
    try { s.presence.close(); } catch (e){}
    s.presence = null;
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
    this.#log.say("log.mazeTaken", { code: m.code });
    return true;
  }

  #lost(m){
    if (!m.code) return false;
    const s = this.#state;
    s.dropMine(m.code);
    this.#book.drop(m.code);
    this.#onLost(m.code);
    this.#log.say("log.mazeLost", { code: m.code });
    if (this.#alertBar.code() === m.code) this.#alertBar.hide();
    // my MY MAZE went: the relay has a new starter code for me
    if (m.code === s.homeCode){ s.owned = false; s.homeCode = ""; if (s.presence) s.presence.home(); }
    return true;
  }

  #alert(m){
    if (!m.code) return false;
    const s = this.#state;
    s.addMine(m.code);
    const n = m.n | 0;
    const line = ATTACK_LINE[[this.#book.attacked(m.code), n > 0].join()];
    this.#book.note(m.code, n);
    if (line) this.#log.say(line, { code: m.code });
    if (n === 0){
      if (this.#alertBar.code() === m.code) this.#alertBar.hide();
    } else if (!(s.cur && s.cur.net && s.curCode === m.code)) this.#alertBar.show(m.code, n);
    return true;
  }

  // world-map Task 10 (R14): the lobby's socket; no lobby update after it
  #transit(m){
    this.#portal.onTransit(m);
    return false;
  }
}
