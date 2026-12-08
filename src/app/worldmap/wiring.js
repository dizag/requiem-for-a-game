// src/app/worldmap/wiring.js — SOLID split Task 16: the world map's view
// and controller, built as main.js built them (world-map Task 11: the
// world map, read-only, and its MAP button; the relay pushes {t:"map"} on
// an entry and an owner change, opening asks again).
//   o.state: PageState; o.roots: {root, toggle}; o.cellPx; o.palette;
//   o.goal: () -> my carried package's square or null (the star);
//   remote command Task 3, all optional: o.marks: () -> {attacked, viewing}
//   (default: the book's codes, nothing watched); o.onPick(code): my maze
//   clicked; o.book: an AttackBook, a change of it redraws; o.raf: the view's
//   animation frame (tests). o.startOpen: the map is open from the start
//   (owner 2026-12-06: no need to press MAP first; MAP still hides it).
//   o.createView / o.createController: worldmap/view.js and controller.js
//   unless a test hands fakes.
import { createWorldMapController } from "./controller.js";
import { createWorldMapView } from "./view.js";
import { mineCodesOf } from "./map-pick.js";

export class WorldMapWiring {
  #state;

  constructor({ state, roots, cellPx, palette, goal = () => null, marks, onPick, book, raf, startOpen = false,
                createView = createWorldMapView, createController = createWorldMapController }){
    this.#state = state;
    let map = null;
    const view = createView(roots, { cellPx, palette, onToggle: () => map.toggle(),
                                        onClick: (x, y) => map.pick(x, y), raf });
    const marksOf = marks || (book ? () => ({ attacked: book.codes(), viewing: "" }) : undefined);
    map = createController({
      view, goal, marks: marksOf, onPick, cellPx, ask: () => !!(state.cur && state.cur.net) && state.cur.net.map(),
    });
    this.controller = map;
    if (book) book.onChange(() => map.redraw());
    if (startOpen) map.open();
  }

  // the map names my mazes: the page learns them too (a click on one is a pick)
  onMap(m){
    for (const code of mineCodesOf(m)) this.#state.addMine(code);
    this.controller.onMap(m);
  }

  redraw(){ this.controller.redraw(); }
}
