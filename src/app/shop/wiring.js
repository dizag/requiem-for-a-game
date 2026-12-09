// src/app/shop/wiring.js — economy Task 14: the shop window's model,
// commands and view, wired. main.js builds one and mounts its SHOP button
// in each slot (the lobby panel on every open, the HUD).
//   o.doc: the document (its templates); o.net() -> the net to send on
//   (the room's in a maze, the lobby line outside one), or null;
//   o.wait: a WaitBook (a sent BUY spins); o.createView: shop/view.js unless a test hands a fake.
// onMsg(m): the relay's {t:"shop"} answer (any socket).
import { ShopModel } from "./model.js";
import { ShopCommands } from "./commands.js";
import { createShopView } from "./view.js";

export class ShopWiring {
  #view;

  constructor({ doc, net, wait, createView = createShopView }){
    const model = new ShopModel();
    let view = null;
    const commands = new ShopCommands({ model, net, wait,
      render: () => view.render({ ...model.panel(), busy: commands.busy() }) });
    view = createView(doc, {
      open: () => commands.open(), close: () => commands.close(), buy: (item) => commands.buy(item),
    });
    this.#view = view;
    this.model = model;
    this.commands = commands;
  }

  mount(host){ if (host) this.#view.mount(host); }

  onMsg(m){ this.commands.onMsg(m); }

  // desktop mode Task 7: the Esc chain's closer
  isOpen(){ return this.model.state.open; }
  close(){ this.commands.close(); }
}
