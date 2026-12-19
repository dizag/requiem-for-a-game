// src/app/wallet/wiring.js — owner 2026-12-19: the points line on top of the
// maze and on top of the world map. onMsg(m) takes the relay's {t:"wallet"};
// refresh() runs once per frame too, and writes a place only when its text
// changed (textContent, no HTML).
//   o.places: {hud, map} -> an element (a missing one is skipped);
//   o.gained() -> the points of the running stay; o.t: the text port.
import { WalletModel } from "./model.js";

export class WalletWiring {
  #model = new WalletModel(); #places; #gained; #t; #shown = new Map();

  constructor({ places, gained, t }){
    this.#places = Object.entries(places).filter(([, el]) => !!el);
    this.#gained = gained;
    this.#t = t;
    this.refresh();
  }

  onMsg(m){ if (this.#model.onMsg(m)) this.refresh(); }

  refresh(){
    const gained = this.#gained();
    for (const [place, el] of this.#places) this.#write(place, el, this.#model.line(place, gained));
  }

  #write(place, el, { key, args }){
    const s = this.#t(key, args);
    if (this.#shown.get(place) === s) return;
    this.#shown.set(place, s);
    el.textContent = s;
  }
}
