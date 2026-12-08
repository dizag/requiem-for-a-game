// src/app/mission/wiring.js — economy Task 15: the delivery window's model
// and view, wired, and its two timers (the controller). main.js builds one;
// the relay's {t:"mission"} messages come in through onMsg(m) (the signal
// router: the room's net in a maze, the lobby line outside one). The
// relay sends them to the taker only, so only the taker's page shows it.
//   carrying: the window repaints every second (the countdown);
//   paid / gone: it shows the text, then closes after noticeMs;
//   none: no timer runs.
//   o.storage: {getItem,setItem} for the minimized choice (or null);
//   o.doc: the document (tpl-mission); o.host: the window's place;
//   o.now() -> ms; o.timers: {after(ms, fn), every(ms, fn)}, each -> a stop
//   function; o.noticeMs: how long the paid / gone text stays (config: the
//   look's notice.missionMs); o.createView: mission/view.js unless a test
//   hands a fake; o.here() -> my square {x, y} now or null (the way line;
//   main.js keeps the last {t:"map"}'s here; goal() reads it too);
//   o.map() -> the last {t:"map"} or null (goal(): only doors that lead
//   to an existing square, route.js); o.canLeave() -> I may pass a portal
//   (I own my maze); false: no door is lit, the window says to take a maze.
//   o.onPaid(reward): owner 2026-12-06 — a clear "delivered" line over the
//   game (main.js: the toast), once per paid message.
import { MissionModel } from "./model.js";
import { createMissionView } from "./view.js";
import { goalSide } from "./way.js";

const SECOND_MS = 1000;   // the countdown shows seconds
const NONE = () => {};
// by "this message pays": the delivered line, once per paid message
const PAID = { true: (f, reward) => f(reward), false: NONE };

export class MissionWiring {
  #model; #view; #now; #timers; #noticeMs; #phase; #here; #map; #canLeave; #onPaid;
  #stopTick = NONE; #stopClose = NONE; #ticking = false;

  constructor({ doc, host, storage = null, now, timers, noticeMs, here = () => null, map = () => null, canLeave = () => true, onPaid = NONE, createView = createMissionView }){
    this.#onPaid = onPaid;
    this.#now = now;
    this.#here = here;
    this.#map = map;
    this.#canLeave = canLeave;
    this.#timers = timers;
    this.#noticeMs = noticeMs;
    this.#model = new MissionModel({ now });
    this.#view = createView(doc, host, storage);
    // the timers by the model's phase
    this.#phase = {
      carry: () => { this.#cancelClose(); this.#tick(true); },
      paid: () => this.#closeLater(),
      gone: () => this.#closeLater(),
      none: () => { this.#cancelClose(); this.#tick(false); },
    };
  }

  get model(){ return this.#model; }

  // desktop mode Task 7: the Esc chain's closer (a view without them: never open)
  isOpen(){ return !!(this.#view.isOpen && this.#view.isOpen()); }
  close(){ if (this.#view.close) this.#view.close(); }

  // the door to light (owner 2026-12-06): {side, dest} while I carry a
  // package and its square is not mine now, else null (render + world map)
  goal(){
    if (!this.#canLeave()) return null;
    const dest = this.#model.dest, side = goalSide(this.#here(), dest, this.#map());
    return side ? { side, dest } : null;
  }

  onMsg(m){
    const was = this.#model.state;
    if (this.#model.apply(m) === was) return;   // not this window's: nothing changes
    PAID[Number.isFinite(m.paid)](this.#onPaid, m.paid);
    this.#phase[this.#model.phase]();
    this.#render();
  }

  #render(){ this.#view.render(this.#model.panel(this.#now(), this.#here(), this.#canLeave())); }

  // the countdown's repaint runs while on
  #tick(on){
    if (on === this.#ticking) return;
    this.#ticking = on;
    this.#stopTick();
    this.#stopTick = on ? this.#timers.every(SECOND_MS, () => this.#render()) : NONE;
  }

  #cancelClose(){ this.#stopClose(); this.#stopClose = NONE; }

  // the end text stays noticeMs (a repeat starts it anew), then the window closes
  #closeLater(){
    this.#tick(false);
    this.#cancelClose();
    this.#stopClose = this.#timers.after(this.#noticeMs, () => {
      this.#stopClose = NONE;
      this.#model.close();
      this.#phase.none();
      this.#render();
    });
  }
}
