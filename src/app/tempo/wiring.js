// src/app/tempo/wiring.js — maze tempo Task 8: the owner's tempo slider,
// wired. main.js mounts a slider per place, beside the fee field: the lobby
// panel (on every open), the world map panel, the HUD; each shows only when
// the player owns the square it is for (TempoModel.codeFor). SET sends
// {t:"tempo", code, v} through net() (the room's net in a maze, the lobby
// line outside one); onMsg(m) takes the relay's {t:"tempo"} answer;
// refresh() repaints after the page's state changed and reads each owned
// maze's slider from the relay once ({t:"tempo", code}). An answer that
// says to wait locks the slider; one more read when the wait is over
// unlocks it.
//   o.state: PageState; o.doc: the document; o.net() -> a net with tempo()
//   o.nums: the numbers (TEMPO_MIN / MAX / STEP); o.after(ms, f): a timer
//   (none: the slider unlocks at the next answer)
//   o.wait: a WaitBook (owner 2026-12-09: a sent SET spins until the answer);
//   o.createView: tempo/view.js unless a test hands a fake.
import { TempoModel } from "./model.js";
import { createTempoView } from "./view.js";
import { NO_WAITS } from "../wait/wait-book.js";

const SEC_MS = 1000;
const NO_TIMER = () => {};

export class TempoWiring {
  #state; #net; #nums; #after; #model; #view; #wait;

  constructor({ state, doc, net, nums, after = NO_TIMER, wait = NO_WAITS, createView = createTempoView }){
    this.#wait = wait;
    this.#state = state;
    this.#net = net;
    this.#nums = nums;
    this.#after = after;
    this.#model = new TempoModel();
    this.#view = createView(doc, { save: (place, v) => this.save(place, v) });
  }

  mount(place, host){
    if (!host) return;
    this.#view.mount(place, host);
    this.refresh();
  }

  refresh(){
    this.#model.keep(this.#state.mine);
    for (const place of this.#view.places()){
      const p = this.#model.panel(place, this.#state, this.#nums);
      this.#view.render(place, { ...p, busy: !!p.code && this.#wait.has(p.code) });
      if (p.show) this.#read(p.code);
    }
  }

  // the first read of an owned maze's slider (once a net is there)
  #read(code){
    const n = this.#net();
    if (n && this.#model.asked(code)) n.tempo(code);
  }

  save(place, v){
    const code = this.#model.codeFor(place, this.#state);
    if (!code) return false;
    const n = this.#net();
    const sent = !!n && n.tempo(code, v) === true;
    if (sent){ this.#wait.start(code, null, () => this.refresh()); this.refresh(); }
    return sent;
  }

  onMsg(m){
    if (m && typeof m.code === "string") this.#wait.end(m.code);
    this.#model.apply(m);
    this.refresh();
    const wait = m && typeof m.code === "string" ? this.#model.waitOf(m.code) : 0;
    if (wait > 0) this.#after(wait * SEC_MS, () => this.#unlock(m.code));
  }

  // the wait is over: ask the relay how the slider stands now
  #unlock(code){
    const n = this.#net();
    if (n && this.#state.mine.has(code)) n.tempo(code);
  }
}
