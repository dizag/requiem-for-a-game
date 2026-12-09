// src/app/eventlog/model.js — the event log's lines (owner 2026-12-08: "a
// log like Counter-Strike": a small see-through console in the bottom-left
// corner of the maze, each event a line that stays a few seconds and fades).
// Display only: it never touches the shared world. Pure: no DOM, no clock —
// every call is told the time (ms).
//   o.showMs: how long a line stays (the fade is its last fadeMs);
//   o.fadeMs: the fade at the end of a line's life; o.max: lines at once
//   (a new one pushes the oldest out).
// A line is {id, key, args, at}: the text is a lang key (the view calls t).
// The same key with the same args while it still shows starts its time
// anew instead of a second line (one event can reach the page twice: the
// relay tells every socket of mine).
// Owner 2026-12-09: an open log shows recent() (the last max lines, no
// timer); closing it clear()s the timed lines, the new ones fade again.
const sameArgs = (a, b) => JSON.stringify(a || {}) === JSON.stringify(b || {});

export class EventLogModel {
  #showMs; #fadeMs; #max; #lines = []; #recent = []; #seq = 0;

  constructor({ showMs, fadeMs, max }){
    this.#showMs = showMs; this.#fadeMs = Math.min(fadeMs, showMs); this.#max = Math.max(1, max);
  }

  /** a new line at `now`; answers its id */
  add(key, args, now){
    this.#drop(now);
    const old = this.#lines.find((l) => l.key === key && sameArgs(l.args, args));
    if (old){ this.#lines.splice(this.#lines.indexOf(old), 1); }
    const line = Object.freeze({ id: old ? old.id : ++this.#seq, key, args: args || null, at: now });
    this.#lines.push(line);
    if (this.#lines.length > this.#max) this.#lines.splice(0, this.#lines.length - this.#max);
    this.#recent = this.#recent.filter((l) => !(l.key === key && sameArgs(l.args, args)));
    this.#recent.push(line);
    if (this.#recent.length > this.#max) this.#recent.splice(0, this.#recent.length - this.#max);
    return line.id;
  }

  /** the last max lines said, oldest first, none fading (the open log) */
  recent(){
    return this.#recent.map((l) => ({ id: l.id, key: l.key, args: l.args, at: l.at, fading: false }));
  }

  /** the timed lines go at once (the log was closed); recent() stays */
  clear(){ this.#lines = []; }

  /** the lines still shown at `now`, oldest first, each {id, key, args, at, fading} */
  lines(now){
    this.#drop(now);
    return this.#lines.map((l) => ({ id: l.id, key: l.key, args: l.args, at: l.at,
                                     fading: now - l.at >= this.#showMs - this.#fadeMs }));
  }

  /** ms from `now` until the next change (a line fades or goes), or null when empty */
  nextChange(now){
    this.#drop(now);
    let next = null;
    for (const l of this.#lines){
      const fade = l.at + this.#showMs - this.#fadeMs, end = l.at + this.#showMs;
      const at = fade > now ? fade : end;
      if (next === null || at < next) next = at;
    }
    return next === null ? null : next - now;
  }

  #drop(now){ this.#lines = this.#lines.filter((l) => now - l.at < this.#showMs); }
}
