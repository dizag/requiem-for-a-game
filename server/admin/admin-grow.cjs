// admin-grow.cjs — AdminGrow: the admin page adds free squares to the world
// map by hand (owner 2026-12-13). They come at the next spiral cells, grey
// (no owner, no record), in the form the admin picked out of world.json
// forms; they are saved at once and the relay keeps running.
"use strict";

class AdminGrow {
  constructor({ homes, forms, max }) {
    this.homes = homes;             // HomeSquares (addFree)
    this.forms = forms;             // world.json forms' map names
    this.max = max;                 // ADMIN_ADD_MAX: squares per press
  }
  info() { return { forms: [...this.forms], max: this.max }; }
  // {n, form} -> {squares} | {why: n | form}
  add({ n, form } = {}) {
    if (!Number.isInteger(n) || n < 1 || n > this.max) return { why: "n" };
    if (!this.forms.includes(form)) return { why: "form" };
    return { squares: this.homes.addFree(n, form) };
  }
}

module.exports = { AdminGrow };
