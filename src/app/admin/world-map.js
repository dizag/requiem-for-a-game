// src/app/admin/world-map.js — admin world map Task 3: the admin page's
// world map controller. The drawing is the players' map view (worldmap/
// view.js, admin.html's #tpl-worldmap), shown from the start; the model
// is square-card.js adminMapModel (every square, busy pulses, the watched
// square framed).
//   o.view: {render(model), show(open)}; o.cellPx: pixels per square;
//   o.onPick(sq): a taken or busy square clicked (squareAction "watch").
// onMap(msg): a {t:"adminMap"} -> render; watched(code): the square watched
// now ("" = none) -> render; pick(px, py): a canvas pixel -> onPick for a
// square to watch, nothing otherwise; last(): the last map; empty(): it
// has no squares.
import { cellAt } from "../worldmap/model.js";
import { adminMapModel, squareAction, squareOf } from "./square-card.js";

function createAdminWorldMap({ view, cellPx, onPick }){
  let last = null, model = null, watching = "";
  const render = () => { if (last){ model = adminMapModel(last, watching); view.render(model); } };
  const ACT = { watch: (sq) => onPick(sq), none: () => undefined };
  view.show(true);
  return {
    onMap(msg){
      if (!msg || msg.t !== "adminMap") return;
      last = msg;
      render();
    },
    watched(code){ watching = String(code || ""); render(); },
    pick(px, py){
      const cell = model && cellAt(model, cellPx, px, py);
      const sq = cell ? squareOf(last, cell.code) : null;
      ACT[squareAction(sq)](sq);
    },
    last: () => last,
    empty: () => !last || !Array.isArray(last.squares) || last.squares.length === 0,
  };
}

export { createAdminWorldMap };
