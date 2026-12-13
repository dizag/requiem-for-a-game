// src/app/command/idle-pick.js — owner 2026-12-13: the maze of mine the
// player picked while no one is in it (no ghost control there). It waits
// here until someone comes in; meanwhile the world map shows its note.
const NOTE = "map.noOne";
const NOTES = { true: () => NOTE, false: () => null };

export class IdlePick {
  #code = "";
  hold(code){ this.#code = code; }
  clear(){ this.#code = ""; }
  code(){ return this.#code; }
  /** the world map's note: a lang key, or null */
  note(){ return NOTES[this.#code !== ""](); }
}
