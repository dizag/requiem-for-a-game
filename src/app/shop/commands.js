// src/app/shop/commands.js — economy Task 14: the shop window's commands
// (the controller). open asks the relay for the shop's state, close hides
// the window, buy(item) buys one of a ware the model says fits and pays.
// What goes out goes through net(): the room's net in a maze, the lobby
// line outside one (shop/wiring.js picks); the relay's answer comes back
// through onMsg(m). render() repaints the view.

const ONE = 1;   // a press buys one ware (the relay caps n by SHOP_BUY_MAX)

export class ShopCommands {
  #model; #net; #render;

  constructor({ model, net, render }){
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
    return !!n && n.buy(item, ONE) === true;
  }

  onMsg(m){
    this.#model.apply(m);
    this.#render();
  }
}
