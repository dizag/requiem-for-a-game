// src/app/identity/id-book.js — IdBook: the ids this browser holds
// (containers-login Task 10, D1). localStorage "pac.ids" is one JSON record
// {[id]: {key, kind, copy}} shared by the tabs; sessionStorage "pac.me" is
// this tab's {id, tab}: the entry it plays as and its tab token (a reload
// keeps both, a new tab has neither). pac.me also names this tab's own
// guest ({id, tab, guest}): the one an expired account falls back to —
// pac.ids is shared, so another tab's guest is never picked (fix round 1).
//  * Every storage access is in try/catch: a corrupt or blocked store reads
//    as empty and a write that fails (quota, blocked) is dropped. What this
//    page wrote is also kept in memory, so play goes on with that id.
//  * copy is a display copy only (setCopy): never sent to the relay and
//    never read back as game truth — points, squares and the wallet are the
//    server's. The key is never logged.
//  * localStorage "pac.last" is the id this browser last played as (adopt /
//    use): the clans page, opened in a new tab, speaks for that player.
const IDS = "pac.ids";
const ME = "pac.me";
const LAST = "pac.last";

const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isEntry = (e) => isRecord(e) && typeof e.key === "string" && e.key.length > 0;
const isMe = (v) => isRecord(v) && typeof v.tab === "string" && v.tab.length > 0;

/** One store (localStorage / sessionStorage, or null): JSON in, JSON out, never throws. */
class SafeStore {
  #store;
  constructor(store){ this.#store = store; }
  read(name){
    try {
      const s = this.#store.getItem(name);
      return s ? JSON.parse(s) : null;
    } catch (e){ return null; }
  }
  write(name, value){
    try { this.#store.setItem(name, JSON.stringify(value)); } catch (e){}
  }
}

export class IdBook {
  #local; #session; #makeTab;
  #mem = { ids: {}, me: null };      // what this page wrote (a failed write too)

  /** local, session: Storage-like (or null); makeTab() -> a new tab token. */
  constructor({ local, session, makeTab }){
    this.#local = new SafeStore(local);
    this.#session = new SafeStore(session);
    this.#makeTab = makeTab;
  }

  /** This tab's entry {id, key, kind}, or null. */
  mine(){
    const me = this.#me();
    const e = me && typeof me.id === "string" ? this.#ids()[me.id] : null;
    return e ? { id: me.id, key: e.key, kind: e.kind } : null;
  }

  /** Keep {id, key, kind} in the book and make it this tab's entry. */
  adopt({ id, key, kind }){
    const ids = this.#ids();
    const k = kind || "guest";
    ids[id] = { ...(ids[id] || {}), key, kind: k };
    this.#setIds(ids);
    this.#patchMe({ id, tab: this.tab(), ...(k === "guest" ? { guest: id } : {}) });
    this.#local.write(LAST, id);
  }

  /** This tab plays as `id` (an entry of the book); false when there is none. */
  use(id){
    if (!Object.hasOwn(this.#ids(), id)) return false;
    this.#patchMe({ id, tab: this.tab() });
    this.#local.write(LAST, id);
    return true;
  }

  /** This tab's entry is the one last played as (IdClient.ensure). */
  played(){
    const mine = this.mine();
    if (mine) this.#local.write(LAST, mine.id);
  }

  /** The id this browser last played as (still in the book), or null. */
  last(){
    const id = this.#local.read(LAST);
    return typeof id === "string" && Object.hasOwn(this.#ids(), id) ? id : null;
  }

  /** This tab plays as no entry now (its next ident brings a new guest). */
  useNone(){ this.#patchMe({ id: null, tab: this.tab() }); }

  /** This tab's own guest id (still in the book), or null. */
  ownGuest(){
    const me = this.#me();
    const g = me && typeof me.guest === "string" ? me.guest : null;
    return g && Object.hasOwn(this.#ids(), g) ? g : null;
  }

  /** Forget `id`; a tab that played as it has no entry now. */
  drop(id){
    const ids = this.#ids();
    delete ids[id];
    this.#setIds(ids);
    const me = this.#me();
    if (me && me.id === id) this.#patchMe({ id: null });
    if (me && me.guest === id) this.#patchMe({ guest: null });
  }

  /** [{id, kind}] for "pick an existing player" (no keys). */
  entries(){
    return Object.entries(this.#ids()).map(([id, e]) => ({ id, kind: e.kind }));
  }

  /** A display copy on `id`'s entry (never game truth, never sent). */
  setCopy(id, copy){
    const ids = this.#ids();
    if (!Object.hasOwn(ids, id)) return;
    ids[id] = { ...ids[id], copy };
    this.#setIds(ids);
  }

  /** This tab's token (made once, kept across reloads). */
  tab(){
    const me = this.#me();
    if (me) return me.tab;
    const tab = this.#makeTab();
    this.#patchMe({ id: null, tab });
    return tab;
  }

  /** A new token for this tab (the relay called the old one bad). */
  newTab(){
    const tab = this.#makeTab();
    this.#patchMe({ tab });
    return tab;
  }

  // the stored record over what this page wrote; only well-formed entries
  #ids(){
    const stored = this.#local.read(IDS);
    const all = { ...this.#mem.ids, ...(isRecord(stored) ? stored : {}) };
    const ids = {};
    for (const [id, e] of Object.entries(all)) if (isEntry(e)) ids[id] = { ...e };
    return ids;
  }
  #setIds(ids){ this.#mem.ids = ids; this.#local.write(IDS, ids); }
  #me(){
    const stored = this.#session.read(ME);
    return isMe(stored) ? stored : this.#mem.me;
  }
  #patchMe(patch){
    const me = { id: null, ...(this.#me() || {}), ...patch };
    this.#mem.me = me; this.#session.write(ME, me);
  }
}
