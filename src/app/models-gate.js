// src/app/models-gate.js — owner 2026-12-12: "the player goes in only when every asset needed is in".
// ENTER already waited, but a maze is also picked by the world map, a ?room= link, a portal, BACK TO MY
// HERO: every way in goes through here. While the 3D models load, a pick waits (the last one wins) and
// goes the moment all are in; with nothing to load (the 2D canvas) it goes at once.

export class ModelsGate {
  #ready; #held = null;

  /** ready: true when nothing has to load first */
  constructor({ ready = true } = {}){ this.#ready = ready; }

  get ready(){ return this.#ready; }

  /** go() now, or when all models are in; a newer pick replaces the one held. A promise of go()'s result. */
  pass(go){
    if (this.#ready) return Promise.resolve().then(go);
    if (this.#held) this.#held.drop();
    return new Promise((ok, no) => { this.#held = { run: () => Promise.resolve().then(go).then(ok, no), drop: () => ok(null) }; });
  }

  /** all models are in (or failed): the held pick goes */
  open(){
    if (this.#ready) return;
    this.#ready = true;
    const h = this.#held; this.#held = null;
    if (h) h.run();
  }
}
