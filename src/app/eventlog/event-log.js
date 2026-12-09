// src/app/eventlog/event-log.js — the event log, wired: say(key, args) adds a
// line (model.js) and shows it (view.js); one timer redraws when the next
// line starts to fade or goes, so an empty log hides by itself. The log's
// only door: the signal router, the maze watch (watch.js) and the delivery
// window call say. Display only, outside the shared world.
//   o.view: {render(lines)}; o.now() -> ms; o.timers: {after(ms, f) -> stop};
//   o.showMs, o.fadeMs, o.max: the numbers (config eventLog).
import { EventLogModel } from "./model.js";

const NONE = () => {};

export class EventLog {
  #model; #view; #now; #timers; #stop = NONE;
  #open = false;   // owner 2026-12-09: opened by hand, the lines stay (no timer)

  constructor({ view, now, timers, showMs, fadeMs, max }){
    this.#model = new EventLogModel({ showMs, fadeMs, max });
    this.#view = view; this.#now = now; this.#timers = timers;
  }

  say(key, args){
    this.#model.add(key, args, this.#now());
    this.#render();
  }

  /** open: the last lines stay on screen; closed: the screen empties and new lines fade by themselves */
  setOpen(open){
    this.#open = !!open;
    if (!this.#open) this.#model.clear();
    this.#render();
  }

  #render(){
    this.#stop(); this.#stop = NONE;
    if (this.#open){ this.#view.render(this.#model.recent()); return; }
    const now = this.#now();
    this.#view.render(this.#model.lines(now));
    const ms = this.#model.nextChange(now);
    if (ms !== null) this.#stop = this.#timers.after(ms, () => { this.#stop = NONE; this.#render(); }) || NONE;
  }
}
