// src/app/worldmap/wiring.js — SOLID split Task 16: the world map's view
// and controller, built as main.js built them (world-map Task 11: the
// world map, read-only, and its MAP button; the relay pushes {t:"map"} on
// an entry and an owner change, opening asks again).
//   o.state: PageState; o.roots: {root, toggle}; o.cellPx; o.palette;
//   o.createView / o.createController: worldmap/view.js and controller.js
//   unless a test hands fakes.
import { createWorldMapController } from "./controller.js";
import { createWorldMapView } from "./view.js";

export class WorldMapWiring {
  constructor({ state, roots, cellPx, palette,
                createView = createWorldMapView, createController = createWorldMapController }){
    let map = null;
    const view = createView(roots, { cellPx, palette, onToggle: () => map.toggle() });
    map = createController({
      view, ask: () => !!(state.cur && state.cur.net) && state.cur.net.map(),
    });
    this.controller = map;
  }

  onMap(m){ this.controller.onMap(m); }
}
