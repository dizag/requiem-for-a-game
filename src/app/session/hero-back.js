// src/app/session/hero-back.js — owner 2026-12-06: WATCH (the alert bar's,
// EXIT's) leaves the room my pacman is in, and the watcher's only way out
// was EXIT to the lobby, whose ENTER is always my home maze. This keeps the
// last pick my hero came in by (my maze, a portal's square, a code) and,
// while I watch, shows BACK TO MY PACMAN: a click plays that pick again (a
// portal's square comes in through the same portal).
// deps: button (the page's #heroBack), label (its text), play(pick) (main's
// play, which calls note() for every pick).

// a BACK link's seat is the relay's for a reload only: the way back is a
// fresh entry
const heroPick = ({ resumeSeat, ...pick }) => pick;

// what each kind of pick does to the way back
const NOTE = {
  watch: (hb) => hb.show(),
  maze:  (hb, pick) => hb.keep(heroPick(pick)),
  join:  (hb, pick) => hb.keep(heroPick(pick)),
  create: (hb, pick) => hb.keep(heroPick(pick)),
  solo:  (hb) => hb.keep(null),
};

export class HeroBack {
  #pick = null; #button; #play;

  constructor({ button, label, play }){
    this.#button = button; this.#play = play;
    button.textContent = label;
    button.hidden = true;
    button.addEventListener("click", () => this.go());
  }

  note(pick){ (NOTE[pick && pick.kind] || ((hb) => hb.keep(this.#pick)))(this, pick); }

  keep(pick){ this.#pick = pick; this.#button.hidden = true; }

  show(){ this.#button.hidden = !this.#pick; }

  go(){ if (this.#pick) return this.#play(this.#pick); }
}
