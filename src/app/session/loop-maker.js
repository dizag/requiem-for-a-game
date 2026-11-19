// src/app/session/loop-maker.js — makes a session's loop (final review I2:
// SessionOpener's loop-building deps as one collaborator). Three shapes, each
// the createLoop call that SessionOpener / the dev visit made before:
//   solo(seedOf)        a local world (no relay); seedOf() is read where
//                       the seed was read before (after the inputs)
//   room(net, room)     a relay room, its bundle replayed on join
//   visit(seed, bot)    ?dev=visit: a 2-hero conquest world, bot on hero 1
// deps: core, render, huds, inputs() -> a fresh [keys, touch, panel],
// makeWorld(seed, n, r), replay (catchup.js replayBundle), createLoop,
// hooksFor(net) (SessionHooks.for).
import { requireDeps } from "./require-deps.js";

export class LoopMaker {
  #core; #render; #huds; #inputs; #makeWorld; #replay; #createLoop; #hooksFor;

  constructor(deps){
    requireDeps("LoopMaker", deps, { fns: ["inputs", "makeWorld", "replay", "createLoop", "hooksFor"],
                                     objs: ["core", "render", "huds"] });
    const { core, render, huds, inputs, makeWorld, replay, createLoop, hooksFor } = deps;
    this.#core = core; this.#render = render; this.#huds = huds; this.#inputs = inputs;
    this.#makeWorld = makeWorld; this.#replay = replay; this.#createLoop = createLoop;
    this.#hooksFor = hooksFor;
  }

  solo(seedOf){
    return this.#createLoop({ core: this.#core, net: null, render: this.#render, hud: this.#huds,
                              inputs: this.#inputs(), seed: seedOf(), makeWorld: this.#makeWorld,
                              hooks: this.#hooksFor(null) });
  }

  room(net, room){
    return this.#createLoop({ core: this.#core, net, render: this.#render, hud: this.#huds,
                              inputs: this.#inputs(), room, makeWorld: this.#makeWorld,
                              replay: this.#replay, hooks: this.#hooksFor(net) });
  }

  // bot(): the visit bot, made after the page's own inputs (as before)
  visit(seed, bot){
    return this.#createLoop({
      core: this.#core, net: null, render: this.#render, hud: this.#huds, seed,
      inputs: [...this.#inputs(), bot()],
      makeWorld: (sd) => this.#makeWorld(sd, 2, { mode: "conquest" }),
      hooks: this.#hooksFor(null),
    });
  }
}
