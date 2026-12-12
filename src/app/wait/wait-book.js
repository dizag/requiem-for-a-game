// src/app/wait/wait-book.js — owner 2026-12-09: "a click must show it was
// taken". What the page still waits on (the relay's answer, the world
// showing a placed bait, a maze loading), by key, each with what it is for.
// A wait ends when its answer comes (end) or when the world shows it
// (endIf), and on its own after maxMs, so a lost answer never leaves a
// spinner turning forever. Pure: no DOM, no socket; time is o.now().
//   o.now() -> ms; o.maxMs: the longest wait (config wait.maxMs);
//   o.after(ms, fn), optional: a timer, so start()'s onOver can repaint a
//   view that only paints on an answer (the shop, the fee, the tempo)

/** nothing waits: the stand-in where no WaitBook is handed in */
export const NO_WAITS = Object.freeze({ start(){}, end(){}, endIf(){}, has: () => false, list: () => [] });

export class WaitBook {
  #now; #max; #after; #on = new Map();   // key -> {since, data}

  constructor({ now, maxMs, after = null }){
    this.#now = now; this.#max = maxMs; this.#after = after;
  }

  /** a wait starts (or starts again) for key; data says what it is for;
   *  onOver() runs if this same wait is still on at maxMs (it ends then) */
  start(key, data = null, onOver = null){
    const w = { since: this.#now(), data };
    this.#on.set(key, w);
    if (onOver && this.#after)
      // owner 2026-12-12: a wait that has() already let go at maxMs (a busy phone runs the timer late)
      // still gets its onOver, or its spinner would stay on the screen
      this.#after(this.#max, () => { const on = this.#on.get(key) === w; if (on) this.#on.delete(key); if (on || w.dropped) onOver(); });
  }

  /** the answer for key came */
  end(key){ this.#on.delete(key); }

  /** every wait whose data fits done(data, key) ends */
  endIf(done){
    for (const [k, w] of [...this.#on]) if (done(w.data, k)) this.#on.delete(k);
  }

  /** key still waits (a wait past maxMs is over) */
  has(key){ this.#drop(); return this.#on.has(key); }

  /** the waits still on: [{key, data, ms}] (ms: since it started) */
  list(){
    this.#drop();
    const now = this.#now();
    return [...this.#on].map(([key, w]) => ({ key, data: w.data, ms: now - w.since }));
  }

  // the waits past maxMs end on their own
  #drop(){
    const now = this.#now();
    for (const [k, w] of [...this.#on]) if (now - w.since >= this.#max){ w.dropped = true; this.#on.delete(k); }
  }
}
