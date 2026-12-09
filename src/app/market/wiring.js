// src/app/market/wiring.js — Market T8: the market page's model, commands
// and view, wired. main.js builds one; Market T7's portal opens it
// (onMarket -> open(m)) and market/replies.js hands it every {t:"market"}
// no marketIn ask waits for (onMsg: a swap's answer, the reload answer).
//   o.doc: the document (its #market host and templates); o.net() -> the
//   lobby line; o.app: {join, market, home} (portal/wiring.js's app);
//   o.world: world.json; o.say(key, args): a refused exit's notice at home;
//   o.wait: a WaitBook (a sent swap spins); o.createView: market/view.js
//   unless a test hands a fake.
// Market part 2 T6: the page's mission / sell / courier commands; onCourier(m),
// the poster's {t:"courier", id, why} (main.js's econ table) -> its line.
// isOpen(): the page is up (the game's keys are off then). No close(): Esc
// does not close the market, its exits and home are the ways out; leave():
// play() went into a maze some other way (the alert bar, the map).
import { MarketModel } from "./model.js";
import { MarketCommands } from "./commands.js";
import { createMarketView } from "./view.js";

export class MarketWiring {
  constructor({ doc, net, app, world, say, wait, createView = createMarketView }){
    const model = new MarketModel();
    let view = null;
    const commands = new MarketCommands({ model, net, app, world, say, wait,
      render: () => view.render({ ...model.panel(), busy: commands.busy(), missionBusy: commands.missionBusy() }) });
    view = createView(doc, {
      give: (type) => commands.give(type), swap: (take) => commands.swap(take),
      exit: (side, how) => commands.exit(side, how), home: () => commands.home(),
      mission: (id) => commands.mission(id), sell: () => commands.sell(), sellPrice: (v) => commands.sellPrice(v),
      courier: () => commands.courier(), courierSet: (part) => commands.courierSet(part),
    });
    this.model = model;
    this.commands = commands;
  }

  open(m){ this.commands.open(m); }

  onMsg(m){ this.commands.onMsg(m); }

  onCourier(m){ this.commands.onCourier(m); }

  isOpen(){ return this.model.state.open; }

  // fix round 1: main.js's play() calls it, so any way into a maze closes the page
  leave(){ this.commands.leave(); }
}
