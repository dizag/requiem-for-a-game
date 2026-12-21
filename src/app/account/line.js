// src/app/account/line.js — AccountLine: the account panel's socket to the
// relay (containers-login Task 11). The relay takes {t:"auth"} only from a
// socket that has identified, so the line says {t:"ident"} first (the id
// client's hooks: the key is sent, never logged) and holds what it sends
// until the ident answer; reident() does the same again on the open socket
// (after "out" the relay has unidentified it). It opens on the first send,
// or on open() ("Play here": always a new socket, a new ident). It never
// reconnects by itself: a socket that closed drops what it held, and after
// "elsewhere" (a newer tab of this id, C1) nothing is sent until open().
// Only the {t:"auth"} and {t:"profile"} replies reach onMsg.
// A socket that could not be made, or closed (not by close() and not by
// "elsewhere") while it still held messages or waited for their answers,
// tells onDrop(lost) — the messages that will never be answered — so the
// panel never hangs (a relay restart, a network blip).
//   hooks: IdClient.relayHooks() — {ident(), onIdent(m)}; {} = an old relay
// players-admin T8 fix round 1: "banned" ends the line as "elsewhere" does (IDENT_END)
import { endsLine } from "../../adapters/net-relay/relay-protocol.js";

const PASS = new Set(["auth", "profile"]);

export class AccountLine {
  #url; #WS; #ident; #onIdent; #onMsg; #onDrop;
  #ws = null;
  #held = [];        // what waits for the ident answer
  #sent = [];        // sent, its answer not here yet (oldest first)
  #settled = false;  // the ident answer came (an old relay: at once)

  constructor({ url, WebSocket, hooks = {}, onMsg, onDrop }){
    this.#url = url;
    this.#WS = WebSocket || globalThis.WebSocket;
    this.#ident = typeof hooks.ident === "function" ? hooks.ident : null;
    this.#onIdent = typeof hooks.onIdent === "function" ? hooks.onIdent : () => false;
    this.#onMsg = onMsg;
    this.#onDrop = typeof onDrop === "function" ? onDrop : () => {};
  }

  /** A new socket (the old one, if any, closes): ident, then what is held. */
  open(){
    this.close();
    this.#connect();
  }

  /** Send m once the socket has identified (opens it when there is none). */
  send(m){
    this.#held.push(m);
    if (!this.#ws) this.#connect();
    else this.#flush();
  }

  /** Ident again on the open socket; later sends wait for its answer. */
  reident(){
    if (!this.#ws || this.#ws.readyState !== 1 || !this.#ident) return;
    this.#settled = false;
    this.#say(this.#ws);
  }

  close(){
    const s = this.#ws;
    this.#drop();
    if (s) try { s.close(); } catch (e){}
  }

  #connect(){
    if (!this.#WS){ this.#lose(); return; }
    let s;
    try { s = new this.#WS(this.#url); } catch (e){ this.#lose(); return; }
    this.#ws = s; this.#settled = false;
    s.onopen = () => {
      if (this.#ws !== s) return;
      if (this.#ident) this.#say(s);
      else { this.#settled = true; this.#flush(); }
    };
    s.onmessage = (e) => { if (this.#ws === s) this.#hear(s, e.data); };
    s.onerror = () => {};
    s.onclose = () => { if (this.#ws === s) this.#lose(); };
  }
  #hear(s, data){
    let m; try { m = JSON.parse(String(data)); } catch (e){ return; }
    if (!m) return;
    if (m.t === "ident"){ this.#identReply(s, m); return; }
    if (!PASS.has(m.t)) return;
    this.#sent.shift();
    try { this.#onMsg(m); } catch (e){}
  }
  #identReply(s, m){
    let again = false;
    try { again = this.#onIdent(m) === true; } catch (e){}
    if (endsLine(m)){ this.#drop(); try { s.close(); } catch (e){} return; }
    if (again){ this.#say(s); return; }
    this.#settled = true;
    this.#flush();
  }
  #say(s){
    try { s.send(JSON.stringify({ t: "ident", ...this.#ident() })); } catch (e){}
  }
  #flush(){
    const s = this.#ws;
    if (!s || s.readyState !== 1 || !this.#settled) return;
    const out = this.#held; this.#held = [];
    for (const m of out) try { s.send(JSON.stringify(m)); this.#sent.push(m); } catch (e){}
  }
  #drop(){ this.#ws = null; this.#held = []; this.#sent = []; this.#settled = false; }
  // the socket failed or went away by itself: what it never answered is lost
  #lose(){
    const lost = [...this.#sent, ...this.#held];
    this.#drop();
    if (lost.length) try { this.#onDrop(lost); } catch (e){}
  }
}
