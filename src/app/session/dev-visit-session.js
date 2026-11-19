// src/app/session/dev-visit-session.js — ?dev=visit: my maze with a foreign
// visitor, all local (final review I2: split from SessionOpener; a dev-only
// session of its own). A conquest world with 2 heroes (the win comes from
// play or a check); after own, hero 1 is foreign and the visit bot walks it
// toward the patrols.
// deps: state (PageState), loops (LoopMaker), createBot, createVisitPolicy.
import { requireDeps } from "./require-deps.js";
import { soloSeed } from "./session-opener.js";

export class DevVisitSession {
  #state; #loops; #createBot; #createVisitPolicy;

  constructor(deps){
    requireDeps("DevVisitSession", deps, { fns: ["createBot", "createVisitPolicy"],
                                           objs: ["state", "loops"] });
    this.#state = deps.state; this.#loops = deps.loops;
    this.#createBot = deps.createBot; this.#createVisitPolicy = deps.createVisitPolicy;
  }

  devVisit(){
    const seed = soloSeed();
    const loop = this.#loops.visit(seed,
      () => this.#createBot({ policy: this.#createVisitPolicy({ seed }) }));
    this.#state.cur = { loop, net: null };
    loop.start();
    loop.begin();
    return loop;
  }
}
