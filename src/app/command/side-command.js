// src/app/command/side-command.js — remote-command Task 4: the side
// commander. The player picks one of their mazes on the world map; a second
// ("side") socket watches it as commander (the same commander as WATCH), while
// the hero's own game keeps the main loop and the big screen. The side loop
// never draws: its render is a no-op, its hud hands each View to onFrame (the
// command panel's mini-map, Task 5), its one input is `input` (the panel's
// orders, through CommandTarget). Never play(), the lobby or a portal: a side
// loop that ends only closes and says onGone(code).
// deps: dial(code) -> net (a side socket: watch, conquest, no warm);
// layoutOf(code) -> Promise<layout|null>; makeLoop({net, room, layout, hud,
// input, hooks, render}) -> loop; onFrame(v, info); onGone(code); doc ({hidden}).
import { requireDeps } from "../session/require-deps.js";

// the methods createLoop calls on its render (src/app/loop-frame.js: frame,
// the only one) — here they draw nothing
export const SIDE_RENDER = Object.freeze({ frame(){} });

const NOOP = () => {};
// the side socket's end: close() when the net has it (the relay adapter:
// {t:"leave"}, then the socket closes — a watcher's bare leave is ignored by
// the relay, lockstep.cjs onLeave, so the socket would stay), else leave()
const shut = (net) => (typeof net.close === "function" ? net.close() : net.leave());
const ALWAYS = () => true;

/** The side loop's one input: the panel's orders go in by emit(intent). */
class SideInput {
  #handler = null;
  onIntent(f){ this.#handler = typeof f === "function" ? f : null; }
  dispose(){ this.#handler = null; }
  // -> the loop's answer (net: the stamped tick or false); no loop: false
  emit(it){ return this.#handler ? this.#handler(it) : false; }
}

export class SideCommand {
  #dial; #layoutOf; #makeLoop; #onFrame; #onGone; #doc;
  #cur = null;       // {code, net, loop}
  #gen = 0;          // the latest open; an older one still loading gives up
  input = new SideInput();

  constructor(deps){
    requireDeps("SideCommand", deps, { fns: ["dial", "layoutOf", "makeLoop", "onFrame", "onGone"] });
    this.#dial = deps.dial; this.#layoutOf = deps.layoutOf; this.#makeLoop = deps.makeLoop;
    this.#onFrame = deps.onFrame; this.#onGone = deps.onGone;
    this.#doc = deps.doc || globalThis.document || { hidden: false };
  }

  code(){ return this.#cur ? this.#cur.code : ""; }

  async open(code){
    this.close();
    const gen = ++this.#gen;
    const layout = await this.#layoutOf(code);
    if (gen !== this.#gen) return;
    const net = this.#dial(code);
    const room = { code, opts: { watch: true, mode: "conquest" } };
    const cur = { code, net, loop: null };
    this.#cur = cur;
    cur.loop = this.#makeLoop({ net, room, layout, hud: this.#hud(), input: this.input,
                                hooks: this.#hooks(cur), render: SIDE_RENDER });
    try { await cur.loop.start(); }
    catch (e){ this.#lost(cur); }
  }

  close(){
    this.#gen++;
    const cur = this.#cur;
    if (!cur) return;
    this.#cur = null;
    this.input.dispose();
    if (cur.loop){ cur.loop.stop(); if (typeof cur.loop.dispose === "function") cur.loop.dispose(); }
    shut(cur.net);
  }

  // the side connection closed on its own: only while it is still the current one
  #lost(cur){
    if (this.#cur !== cur) return;
    this.close();
    this.#onGone(cur.code);
  }

  #hud(){
    return { update: (v, info) => this.#onFrame(v, { ...(info || {}), cmd: true, commander: true }) };
  }

  #hooks(cur){
    const gone = () => this.#lost(cur);
    return {
      commander: ALWAYS, panelOpen: ALWAYS, hidden: () => !!this.#doc.hidden,
      onDead: gone, onEnd: gone, onExit: gone,
      owned: NOOP, away: NOOP, frame: NOOP, onConquered: NOOP,
    };
  }
}

/**
 * makeLoop for SideCommand: createLoop as LoopMaker.room builds it, with a
 * world maker whose map is the side maze's (worldMaker over a shell-like
 * {mapOpts}), the side input only and the bundle replayed on join.
 */
export function sideLoopMaker({ core, createLoop, worldMaker, registry, replay }){
  return ({ net, room, layout, hud, input, hooks, render }) => createLoop({
    core, net, render, hud, inputs: [input], room, replay, hooks,
    makeWorld: worldMaker({ core, registry, shell: { mapOpts: () => (layout ? { layout } : {}) } }),
  });
}
