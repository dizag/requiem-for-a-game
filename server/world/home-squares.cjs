// home-squares.cjs — HomeSquares: the world grid of the home squares
// (relay-world.cjs createGrid, built at load) and its writes to the store.
// World-map Task 6: НАЧАЛНИЯТ ЛАБИРИНТ е квадрат от световната мрежа;
// {t:"home"} поставя CID-а (grid.place: същият квадрат, докато го държи).
// Every grid change goes to the store without waiting (the game never waits
// for the disk). The known lists live in MapKnowledge: addKnown comes in as a
// function dependency, and the root wires it to an event ("homeKnown") that
// MapKnowledge listens to, so HomeSquares never refers to MapKnowledge.
"use strict";
const { createGrid } = require("../../relay-world.cjs");

// the "x,y" key of a square (stateless)
const cellOf = (x, y) => x + "," + y;

class HomeSquares {
  constructor({ store, world, rnd, onStoreErr, addKnown, claimHue = () => {} }) {
    this.store = store;
    this.world = world;
    this.rnd = rnd;
    this.onStoreErr = onStoreErr;   // what -> (e) => log
    this.addKnown = addKnown;       // (cid, x, y): the CID now knows that square
    this.claimHue = claimHue;       // (cid, sq): the colour square, set once (HueBook)
    this.grid = null;               // set by load, before listen
  }

  load(squares) {
    this.grid = createGrid({ world: this.world, squares, rnd: this.rnd });
    // Market T2: the market square from world.json, saved when it is new
    this.grid.ensureMarket(this.world.market);
    this.saveGrid();
    return this.grid;
  }
  cellOf(x, y) { return cellOf(x, y); }
  homeSq(cid) { return cid ? this.grid.homeOf(cid) : null; }
  // every grid change goes to putSquare
  saveGrid() {
    for (const sq of this.grid.changed())
      this.store.putSquare(sq).catch(this.onStoreErr("квадрат " + cellOf(sq.x, sq.y)));
  }
  // owner 2026-12-13: n free squares in a form, added by the admin; saved
  addFree(n, form) {
    const made = this.grid.addFree(n, form);
    this.saveGrid();
    return made;
  }
  // the CID's home square (placed now when it has none), saved and known
  placeHome(cid) {
    const sq = this.grid.place(cid);
    this.saveGrid();
    this.addKnown(cid, sq.x, sq.y);
    this.claimHue(cid, sq);
    return sq;
  }
}

module.exports = { HomeSquares, cellOf };
