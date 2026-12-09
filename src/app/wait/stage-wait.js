// src/app/wait/stage-wait.js — owner 2026-12-09: a maze picked (ENTER, a
// portal, WATCH, the world map) shows a spinner over the game at once,
// until its first View is drawn, the relay refuses it, the lobby opens, or
// wait.maxMs passes. The element is index.html's #stageWait (its text set
// by main.js); the wait lives in a WaitBook (with a timer: the cap hides it).
//   o.el: the element; o.book: a WaitBook
const KEY = "maze";

export class StageWait {
  #el; #book;

  constructor({ el, book }){
    this.#el = el; this.#book = book;
    this.#paint();
  }

  start(){ this.#book.start(KEY, null, () => this.#paint()); this.#paint(); }

  /** a View came (every frame: cheap when nothing waits) */
  done(){
    if (!this.#book.has(KEY)) return;
    this.#book.end(KEY); this.#paint();
  }

  /** the lobby the session opener reaches: a refusal or the lobby itself ends the wait */
  guard(lobby){
    return {
      setOwned: (...a) => lobby.setOwned(...a),
      setRefused: (k) => { if (k) this.done(); lobby.setRefused(k); },
      open: () => { this.done(); lobby.open(); },
    };
  }

  #paint(){ if (this.#el) this.#el.hidden = !this.#book.has(KEY); }
}
