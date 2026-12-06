// src/app/worldmap/view.js — world-map Task 11: the world map's only DOM
// code. The markup is index.html's <template id="tpl-worldmap"> (a titled
// panel with a <canvas>); this clones it into root, fills [data-t] with
// t(), sizes the canvas to the model's bounds and paints it through the
// canvas adapter (paintWorldMap) with the theme's palette. Read-only: no
// click handler on the canvas.
import { t } from "../../lang/index.js";
import { paintWorldMap } from "../../adapters/render-canvas2d/world-map.js";

// roots: {root, toggle} — the panel's place and the MAP button;
// o: {cellPx, palette, onToggle}
function createWorldMapView(roots, o){
  const root = roots.root;
  const doc = root.ownerDocument;
  const el = doc.getElementById("tpl-worldmap").content.firstElementChild.cloneNode(true);
  for (const n of el.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
  const canvas = el.querySelector("canvas");
  root.replaceChildren(el);
  root.hidden = true;
  if (roots.toggle){
    roots.toggle.textContent = t("map.toggle");
    roots.toggle.addEventListener("click", () => o.onToggle());
  }

  function render(model){
    const b = model.bounds, px = o.cellPx;
    canvas.width = Math.max(1, (b.x1 - b.x0 + 1) * px);
    canvas.height = Math.max(1, (b.y1 - b.y0 + 1) * px);
    paintWorldMap(canvas.getContext("2d"), model, { cellPx: px, palette: o.palette,
                                                      tempoText: (pct) => t("map.tempo", { pct }) });
  }
  function show(open){ root.hidden = !open; }
  return { render, show };
}

export { createWorldMapView };
