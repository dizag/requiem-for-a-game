// src/app/identity/id-client.js — IdClient: who this tab is to the relay
// (containers-login Task 10, D1). ensure() gives the tab's {id, key, tab}:
// its book entry, or a new guest from POST /ident. An old relay (/ident
// 404) keeps today's way: an in-memory randomUUID CID and no {t:"ident"}
// (legacy). onIdent(m) answers the relay's {t:"ident", k} replies from a
// table; its true return means "send ident again on this socket".
// Events: "id" (this tab plays as another id now), "evicted" (a newer tab
// of this id took over; nothing reconnects — the notice is the page's),
// "nick" (players-admin T5: the relay's ok reply carried this id's nick),
// "banned" (players-admin T8: this id or connection was stopped by the
// game's owner; nothing is sent again — the notice is the page's). It is
// told once per page (an ident reply on each line, or POST /ident's 403,
// which may come before the page listens: banned reads it then).
// The key is never logged and never put in a URL.

/** A random CID / tab token (randomUUID, else a time + random string). */
export function makeCid(){
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return Date.now().toString(16) + "-" + String(Math.random()).slice(2, 12);
}
const okTicket = (j) => !!j && typeof j.id === "string" && j.id.length > 0
  && typeof j.key === "string" && j.key.length > 0;

export class IdClient {
  #book; #fetch; #url; #makeId;
  #legacy = false;       // the relay has no /ident: no ident at all
  #memId = null;         // the in-memory CID when there is no ticket
  #badOnce = false;      // a "bad" tab was re-made already (no loop)
  #on = new Map();       // event -> [fn]
  #replies;
  #status;               // a POST /ident status that is not a ticket -> what it means
  #banned = false;       // the relay said banned (told once)

  /** book: IdBook; fetch: window.fetch; url: "/ident"; makeId: the fallback CID. */
  constructor({ book, fetch, url = "/ident", makeId = makeCid }){
    this.#book = book; this.#fetch = fetch; this.#url = url; this.#makeId = makeId;
    this.#replies = {
      ok: (m) => { this.#nick(m); return this.#settled(false); },
      new: (m) => this.#adoptNew(m),
      expired: () => this.#expired(),
      elsewhere: () => { this.#emit("evicted"); return false; },
      bad: () => this.#bad(),
      banned: () => { this.#ban(); return false; },
    };
    this.#status = {
      404: () => { this.#legacy = true; },   // an old relay: no /ident
      403: () => this.#ban(),                // players-admin T8 fix round 1: a banned address
    };
  }

  get legacy(){ return this.#legacy; }
  /** true: the relay said this id or connection is banned. */
  get banned(){ return this.#banned; }

  /** -> {id, key, tab}: the tab's entry, else a new guest from /ident. */
  async ensure(){
    if (!this.#book.mine() && !this.#memId){
      const got = await this.#ask();
      if (got) this.#book.adopt({ id: got.id, key: got.key, kind: "guest" });
      else this.#memId = this.#makeId();
    }
    this.#book.played();
    return this.#current();
  }

  /** The relay's {t:"ident", k} -> true: send ident again on that socket. */
  onIdent(m){
    const k = m && m.k;
    return typeof k === "string" && Object.hasOwn(this.#replies, k) ? this.#replies[k](m) : false;
  }

  /** {ident, onIdent, waitReply} for relay-net (none for an old relay). */
  relayHooks(){
    if (this.#legacy) return {};
    return { ident: () => this.#current(), onIdent: (m) => this.onIdent(m),
             waitReply: () => this.#waitReply() };
  }

  on(name, fn){
    if (!this.#on.has(name)) this.#on.set(name, []);
    this.#on.get(name).push(fn);
  }

  // an account's ticket may have expired: the socket's join / home wait
  // for the ident answer, so its old id never goes out unidentified
  // (a relay with raw ids would take it as the socket's id; fix round 1)
  #waitReply(){
    const mine = this.#book.mine();
    return !!mine && mine.kind === "account";
  }
  #current(){
    const mine = this.#book.mine();
    if (mine) return { id: mine.id, key: mine.key, tab: this.#book.tab() };
    return { id: this.#memId, key: null, tab: this.#book.tab() };
  }
  // POST /ident -> {id, key} or null (404 = an old relay: legacy; 403 = banned)
  async #ask(){
    let r;
    try { r = await this.#fetch(this.#url, { method: "POST", cache: "no-store" }); }
    catch (e){ return null; }
    if (Object.hasOwn(this.#status, r.status)){ this.#status[r.status](); return null; }
    if (!r.ok) return null;
    try { const j = await r.json(); return okTicket(j) ? { id: j.id, key: j.key } : null; }
    catch (e){ return null; }
  }
  #ban(){
    if (this.#banned) return;
    this.#banned = true;
    this.#emit("banned");
  }
  #nick(m){ if (typeof m.nick === "string") this.#emit("nick", m.nick); }
  #settled(again){ this.#badOnce = false; return again; }
  #adoptNew(m){
    if (!okTicket(m)) return false;
    this.#book.adopt({ id: m.id, key: m.key, kind: "guest" });
    this.#memId = null;
    this.#emit("id", m.id);
    return this.#settled(false);
  }
  // an account ticket ran out: drop that entry, play as this tab's own
  // guest (pac.ids is shared: another tab's guest would evict that tab);
  // none: the next ident brings a new guest
  #expired(){
    const mine = this.#book.mine();
    if (mine && mine.kind === "account") this.#book.drop(mine.id);
    const guest = this.#book.ownGuest();     // this tab's own, never another tab's
    if (guest && this.#book.use(guest)) this.#emit("id", guest);
    else this.#book.useNone();
    return true;
  }
  #bad(){
    if (this.#badOnce) return false;
    this.#badOnce = true;
    this.#book.newTab();
    return true;
  }
  #emit(name, ...args){
    for (const fn of this.#on.get(name) || []) try { fn(...args); } catch (e){}
  }
}
