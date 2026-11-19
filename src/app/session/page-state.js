// src/app/session/page-state.js — SOLID split Task 15: the page's session
// variables, moved from src/app/main.js as they were. One instance per page
// (main.js builds it); no services, no DOM, no time.
//   cur       the open session, {loop, net} (null between sessions)
//   owned     this identity owns its MY MAZE (the relay said so)
//   lastSnap  the last steward snap sent, {tick, hash} (for the checks)
//   mine      the mazes the relay says this identity owns (one Set, kept:
//             the lobby is handed the same object)
//   homeCode  my MY MAZE code; curCode the room this session is in
//   presence  the lobby socket (openPresence), once I own a maze
//   lobby     the lobby (built after the page's adapters)
//   warm      index.html's early ?room= socket, until the first room takes it
export class PageState {
  #cur = null;
  #owned = false;
  #lastSnap = null;
  #mine = new Set();
  #homeCode = "";
  #curCode = "";
  #presence = null;
  #lobby = null;
  #warm = null;

  constructor(o){
    this.#warm = (o && o.warm) || null;
  }

  get cur(){ return this.#cur; }
  set cur(v){ this.#cur = v; }
  get owned(){ return this.#owned; }
  set owned(v){ this.#owned = v; }
  get lastSnap(){ return this.#lastSnap; }
  set lastSnap(v){ this.#lastSnap = v; }
  get mine(){ return this.#mine; }
  get homeCode(){ return this.#homeCode; }
  set homeCode(v){ this.#homeCode = v; }
  get curCode(){ return this.#curCode; }
  set curCode(v){ this.#curCode = v; }
  get presence(){ return this.#presence; }
  set presence(v){ this.#presence = v; }
  get lobby(){ return this.#lobby; }
  set lobby(v){ this.#lobby = v; }
  get warm(){ return this.#warm; }
  set warm(v){ this.#warm = v; }

  // the warm socket goes to the first room open, once
  takeWarm(){ const w = this.#warm; this.#warm = null; return w; }

  addMine(code){ this.#mine.add(code); }
  dropMine(code){ this.#mine.delete(code); }
  isMine(code){ return this.#mine.has(code); }
}
