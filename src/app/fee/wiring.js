// src/app/fee/wiring.js — economy Task 14: the owner's transit fee field,
// wired. main.js mounts a field per place: the lobby panel (on every open),
// the world map panel, the HUD; each shows only when the player owns the
// square it is for (FeeModel.codeFor). SAVE sends {t:"fee", code, fee}
// through net() (the room's net in a maze, the lobby line outside one);
// onMsg(m) takes the relay's {t:"fee"} answer; refresh() repaints after
// the page's state changed (a maze owned or lost, an entry).
//   o.state: PageState; o.doc: the document; o.net() -> a net with fee()
//   o.nums: the numbers (TRANSIT_FEE, _MIN, _MAX, _STEP: the slider);
//   o.wait: a WaitBook (owner 2026-12-09: a sent SAVE spins until the answer);
//   o.createView: fee/view.js unless a test hands a fake.
import { FeeModel } from "./model.js";
import { createFeeView } from "./view.js";
import { NO_WAITS } from "../wait/wait-book.js";

export class FeeWiring {
  #state; #net; #model; #view; #nums; #wait;

  constructor({ state, doc, net, nums, wait = NO_WAITS, createView = createFeeView }){
    this.#wait = wait;
    this.#state = state;
    this.#nums = nums;
    this.#net = net;
    this.#model = new FeeModel();
    this.#view = createView(doc, { save: (place, text) => this.save(place, text) });
  }

  mount(place, host){
    if (!host) return;
    this.#view.mount(place, host);
    this.refresh();
  }

  refresh(){
    for (const place of this.#view.places()){
      const p = this.#model.panel(place, this.#state, this.#nums);
      this.#view.render(place, { ...p, busy: !!p.code && this.#wait.has(p.code) });
      if (p.show) this.#read(p.code);
    }
  }

  // the first read of an owned maze's fee (once a net is there)
  #read(code){
    const n = this.#net();
    if (n && this.#model.asked(code)) n.fee(code);
  }

  save(place, text){
    const code = this.#model.codeFor(place, this.#state);
    if (!code) return false;
    const v = this.#model.parse(text);
    if (v === null){ this.#model.bad(code); this.refresh(); return false; }
    const n = this.#net();
    const sent = !!n && n.fee(code, v) === true;
    if (sent){ this.#wait.start(code, null, () => this.refresh()); this.refresh(); }
    return sent;
  }

  onMsg(m){
    if (m && typeof m.code === "string") this.#wait.end(m.code);
    this.#model.apply(m);
    this.refresh();
  }
}
