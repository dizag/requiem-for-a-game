// src/app/market/commands.js — Market T8: the market page's commands (the
// controller).
//   open(m): the portal stepped me onto a market (its state) -> the page;
//   onMsg(m): any other {t:"market"} (a swap's answer, the reload answer);
//   give(type): the pack slot I give; swap(take): one swap, only when the
//     model says it pays and no other swap still waits for its answer
//     (Review Focus 1: a double press sends once); a swap the line cannot
//     send (reconnecting) shows market.noLine (final fix M4);
//   exit(side, how): the page closes and I join the square beyond with the
//     market's via (portal/model.js viaOf: from, the opposite side, how,
//     the fee of a transit); a refusal opens my maze and says why (Review
//     Focus 3: never stuck at the market);
//   home(): the page closes, my maze opens;
//   leave(): the page closes (any play() goes into a maze, main.js).
// o.net() -> the lobby line; o.app: {join, market, home} (portal/wiring.js);
// o.world: world.json (opposite); o.say(key, args): the refusal's notice;
// o.wait: a WaitBook (a sent swap spins); o.render(): repaint.
// Final review fix 2: a wait ends only on my own answer — a state whose ack
// names my message (ACK) — or on a refusal; another player's push (no ack)
// keeps it, so a double click still sends once. Fix 3: my own sent action
// clears the courier's line (the model keeps it across states).
// After exit / home a late state (a swap's answer) does not reopen the
// page; the next open(m) (the portal again) does.
import { NO_WAITS } from "../wait/wait-book.js";
import { viaOf } from "../portal/model.js";
import { courierNote } from "./model.js";

const SWAP = "swap";
const MISSION = "mission";
// the relay's ack (the message's t) -> the wait it ends
const ACK = { swap: SWAP, sellMission: MISSION, unsellMission: MISSION, buyMission: MISSION,
              takeCourier: MISSION, postCourier: MISSION };
// by what the state says: [holds(m), end(wait, m)], the first that holds; else nothing ends
const ENDS = [
  [(m) => typeof m.refused === "string" && m.refused !== "", (w) => w.endIf(() => true)],
  [(m) => Object.hasOwn(ACK, m.ack), (w, m) => w.end(ACK[m.ack])],
  [() => true, () => undefined],
];
const endWaits = (wait, m) => ENDS.find(([holds]) => holds(m))[1](wait, m);
// T6: what a mission row's action sends
const SEND = {
  buy:    (n, a) => n.buyMission(a.id, a.price),
  take:   (n, a) => n.takeCourier(a.id),
  unsell: (n) => n.unsellMission(),
};
// T6: a courier's end, by "is the page up": its line there, else the notice
const COURIER_LINE = {
  true:  (c, key) => { c.model.tell(key); c.render(); },
  false: (c, key) => c.say(key),
};
// the way on by how: a market is opened, any other square joined
const GO = { market: (app, to, via) => app.market(to, via), default: (app, to, via) => app.join(to, via) };
const goOf = (how) => GO[Object.hasOwn(GO, how) ? how : "default"];
// a refusal goes home with its reason; "" is the join's own path
const AFTER = {
  true:  async (c, res) => { await c.app.home(); c.say(res.refused, res.args); },
  false: async () => undefined,
};
// a state that comes while I have left: only its waits end
const APPLY = { true: () => undefined, false: (model, m) => model.onState(m) };
// by "did the swap go out": wait for its answer, or say the line is down
const SENT = {
  true:  (c, key, data) => c.wait.start(key, data, c.render),
  false: (c) => c.model.note("market.noLine"),
};

export class MarketCommands {
  #model; #net; #wait; #app; #world; #say; #render;
  #left = false;

  constructor({ model, net, app, world, say, render, wait = NO_WAITS }){
    this.#model = model; this.#net = net; this.#wait = wait; this.#app = app;
    this.#world = world; this.#say = say; this.#render = render;
  }

  open(m){
    this.#left = false;
    this.#model.onState(m);
    this.#render();
  }

  onMsg(m){
    endWaits(this.#wait, m && typeof m === "object" ? m : {});
    APPLY[this.#left && !!m && typeof m.code === "string"](this.#model, m);
    this.#render();
  }

  give(type){ this.#model.selectGive(type); this.#render(); }

  swap(take){
    const q = this.#model.quoteOf(take);
    if (this.#wait.has(SWAP) || !q.can) return false;
    this.#model.tell("");
    const n = this.#net();
    const sent = !!n && n.swap(this.#model.give, take, q.cost) === true;
    SENT[sent]({ wait: this.#wait, model: this.#model, render: this.#render }, SWAP, take);
    this.#render();
    return sent;
  }

  /** the wares whose swap still waits for the relay */
  busy(){ return this.#busyOf(SWAP); }

  /** T6: the mission rows whose action still waits for the relay */
  missionBusy(){ return this.#busyOf(MISSION); }

  mission(id){
    const a = this.#model.missionAct(id);
    if (!a) return false;
    return this.#sendOne(id, (n) => SEND[a.action](n, a));
  }

  sell(){
    const q = this.#model.sellOf();
    if (!q.can) return false;
    return this.#sendOne("sell", (n) => n.sellMission(q.price));
  }

  courier(){
    const q = this.#model.courierOf();
    if (!q.can) return false;
    return this.#sendOne("courier", (n) => n.postCourier(q.dest, q.type, q.n, q.reward));
  }

  sellPrice(v){ this.#model.setSellPrice(v); this.#render(); }

  courierSet(part){ this.#model.setCourier(part); this.#render(); }

  onCourier(m){
    COURIER_LINE[this.#model.state.open]({ model: this.#model, render: this.#render, say: this.#say }, courierNote(m));
  }

  // one mission message at a time; it waits for the relay's {t:"market"}
  #sendOne(what, put){
    if (this.#wait.has(MISSION)) return false;
    this.#model.tell("");
    const n = this.#net();
    const sent = !!n && put(n) === true;
    SENT[sent]({ wait: this.#wait, model: this.#model, render: this.#render }, MISSION, what);
    this.#render();
    return sent;
  }

  #busyOf(key){ return this.#wait.list().filter((e) => e.key === key).map((e) => e.data); }

  async exit(side, how){
    const to = this.#model.exitTo(side, how);
    if (!to) return;
    const via = viaOf(this.#world, this.#model.code, side, to, how);
    this.#leave();
    const res = (await goOf(how)(this.#app, to, via)) || {};
    await AFTER[!!res.refused]({ app: this.#app, say: this.#say }, res);
  }

  /** fix round 1: play() went elsewhere (the alert bar, the map, ...):
   *  the page closes, a late state does not bring it back */
  leave(){ this.#leave(); }

  async home(){
    this.#leave();
    await this.#app.home();
  }

  #leave(){
    this.#left = true;
    this.#model.close();
    this.#render();
  }
}
