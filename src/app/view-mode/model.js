// src/app/view-mode/model.js — desktop mode Task 7: which view the page shows.
// A computer (a mouse: main.js reads matchMedia "(hover: hover) and (pointer: fine)")
// may switch to "desktop"; without one the view is always "mobile" and the
// toggle does nothing. The choice is read once from store "pac.view" and saved
// on every toggle; a store that throws is ignored (the choice lives in memory).
const KEY = "pac.view";
const OTHER = { mobile: "desktop", desktop: "mobile" };

export class ViewModel {
  #hasMouse; #store; #saved;

  constructor({ hasMouse, store }){
    this.#hasMouse = !!hasMouse;
    this.#store = store || null;
    let saved = null;
    try { saved = this.#store ? this.#store.getItem(KEY) : null; } catch (e){ saved = null; }
    this.#saved = saved === "desktop" ? "desktop" : "mobile";
  }

  view(){ return this.#hasMouse && this.#saved === "desktop" ? "desktop" : "mobile"; }

  canToggle(){ return this.#hasMouse; }

  // the mouse came or went (the media query's change); the saved choice stays
  setMouse(on){ this.#hasMouse = !!on; }

  toggle(){
    if (!this.canToggle()) return this.view();
    this.#saved = OTHER[this.view()];
    try { if (this.#store) this.#store.setItem(KEY, this.#saved); } catch (e){ /* in memory only */ }
    return this.view();
  }
}
