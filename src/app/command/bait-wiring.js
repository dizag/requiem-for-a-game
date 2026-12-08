// src/app/command/bait-wiring.js — ghost-command Task 6: the COMMAND panel's
// bait, wired to the page (the pattern of tempo/wiring.js). The panel's
// {k:"bait", type, x, y} / {k:"bait", clear:true} intents go to the relay as
// {t:"bait", code, ...} through net() (the room's net, else the lobby line),
// code = the maze the panel commands; the relay's {t:"bait"} answer shows
// refused (a lang key) in the panel, ok clears the line. The backpack the bait
// comes from is MY OWN, read from my main loop's View (view(v)), not from the
// side commander's view of the commanded maze.
//   o.net() -> a net with bait(code, intent); o.code() -> the commanded maze
//   (""= none); o.say(key|null) -> the panel's line. o.inRoom() -> a room is
//   open (its View's pack is mine); outside one the pack is o.kit(), the kit the
//   shop last received (the relay takes the bait from the KitBook there).
const packOf = (v) => (v && v.plugins && v.plugins.artifacts && v.plugins.artifacts.pack) || null;

export class BaitWiring {
  #net; #code; #say; #inRoom; #kit; #pack = null;

  constructor({ net, code, say, inRoom = () => true, kit = () => null }){
    this.#net = net; this.#code = code; this.#say = say; this.#inRoom = inRoom; this.#kit = kit;
  }

  /** my main loop's View, once per frame */
  view(v){ this.#pack = packOf(v); }

  /** my backpack: [{type, count, ...}] or null. In a room the View's (never
   *  the last room's once I left); outside one the shop's kit. */
  pack(){ return this.#inRoom() ? this.#pack : this.#kit(); }

  /** an intent from the panel -> true when it left (or has nowhere to go: no
   *  maze commanded); false = try again next frame */
  send(i){
    const code = this.#code();
    if (!code) return true;
    const n = this.#net();
    return !!n && n.bait(code, i) === true;
  }

  /** the relay's answer: a refusal shows its text, an ok clears the line */
  onMsg(m){
    if (!m || m.code !== this.#code()) return;
    this.#say(typeof m.refused === "string" ? m.refused : null);
  }
}
