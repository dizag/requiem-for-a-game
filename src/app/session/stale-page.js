// src/app/session/stale-page.js — owner 2026-12-20: a page left open over a
// server restart with other numbers (or another game version) is refused on
// its next maze, and only a reload helps. The page reloads itself, once: the
// mark in the tab's storage stays until a maze opens, so a server that still
// refuses the fresh page gets its line on the screen, not a reload loop.
// storage: sessionStorage or null (blocked: no reload); reload(key).
const STALE = new Set(["refused.rules", "refused.proto"]);
const MARK = "pac.staleReload";

export class StalePage {
  #storage; #reload;

  constructor({ storage, reload }){ this.#storage = storage; this.#reload = reload; }

  /** a refusal's key -> true: the page is reloading, say nothing */
  refused(key){
    if (!STALE.has(key) || !this.#mark()) return false;
    this.#reload(key);
    return true;
  }

  /** a maze opened: the next restart may reload the page again */
  opened(){
    try { if (this.#storage) this.#storage.removeItem(MARK); } catch (e) { /* blocked storage */ }
  }

  // true: marked now; false: marked before, or the mark can't be kept
  #mark(){
    const s = this.#storage;
    try {
      if (!s || s.getItem(MARK)) return false;
      s.setItem(MARK, "1");
      return !!s.getItem(MARK);
    } catch (e) { return false; }
  }
}
