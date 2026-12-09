// src/app/shop/commands.js — economy Task 14: the shop window's commands
// (the controller). open asks the relay for the shop's state, close hides
// the window, buy(item) buys one of a ware the model says fits and pays.
// What goes out goes through net(): the room's net in a maze, the lobby
// line outside one (shop/wiring.js picks); the relay's answer comes back
// through onMsg(m). render() repaints the view.
// Owner 2026-12-09: o.wait (a WaitBook) — a sent BUY spins until the
// relay answers (any {t:"shop"}), or wait.maxMs passes; busy() lists them.
import { NO_WAITS } from "../wait/wait-book.js";

const ONE = 1;   // a press buys one ware (the relay caps n by SHOP_BUY_MAX)

export class ShopCommands {
  #model; #net; #render; #wait;

  constructor({ model, net, render, wait = NO_WAITS }){
    this.#wait = wait;
    this.#model = model;
    this.#net = net;
    this.#render = render;
  }

  open(){
    this.#model.setOpen(true);
    const n = this.#net();
    if (n) n.shop();
    this.#render();
  }

  close(){
    this.#model.setOpen(false);
    this.#render();
  }

  buy(item){
    if (!this.#model.canBuy(item)) return false;
    const n = this.#net();
    const sent = !!n && n.buy(item, ONE) === true;
    if (sent){ this.#wait.start(item, null, this.#render); this.#render(); }
    return sent;
  }

  /** the wares whose BUY still waits for the relay */
  busy(){ return this.#wait.list().map(e => e.key); }

  onMsg(m){
    this.#wait.endIf(() => true);
    this.#model.apply(m);
    this.#render();
  }
}
