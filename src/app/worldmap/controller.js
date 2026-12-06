// src/app/worldmap/controller.js — world-map Task 11: the page's world map
// (spec "Общата карта на страницата"). A click on one of my mazes picks it
// (remote command Task 3: pick -> o.onPick(code)); the rest is not clickable.
//
// o.view: render(model) / show(open) — the DOM side (view.js);
// o.ask:  () -> asks the relay for my map again (net.map; the answer comes
//         back through onMap). Optional.
// onMap(msg): a {t:"map"} from the relay -> the view, as mapModel(msg).
// toggle(): opens or closes the map; opening asks for a fresh one.
// open(): opens the map if it is closed, never closes it (the alert bar's MAP).
// o.goal: () -> my carried package's square {x, y} or null (the star);
// o.marks: () -> {attacked: Set<code>, viewing: code} for the frames;
// o.cellPx: the map's pixels per square; o.onPick(code): my maze picked.
// pick(px, py): a canvas pixel -> onPick(code) for my maze with a code only.
// redraw(): the last {t:"map"} again (a mission taken, paid or gone).
import { mapModel, cellAt } from "./model.js";

function createWorldMapController(o){
  const view = o.view, ask = o.ask || (() => false), goal = o.goal || (() => null);
  const marks = o.marks || (() => undefined), onPick = o.onPick || (() => undefined);
  let open = false, last = null, model = null;

  function onMap(msg){
    if (!msg || msg.t !== "map") return;
    last = msg;
    model = mapModel(msg, goal(), marks());
    view.render(model);
  }
  const redraw = () => onMap(last);
  // opening asks; closing does not
  const ON_OPEN = { true: () => ask(), false: () => undefined };
  function toggle(){
    open = !open;
    view.show(open);
    ON_OPEN[open]();
  }
  const OPEN = { true: () => undefined, false: toggle };
  const openIt = () => OPEN[open]();
  // a pixel on my maze with a code -> onPick; any other cell or none: nothing
  const PICK = { true: (cell) => onPick(cell.code), false: () => undefined };
  function pick(px, py){
    const cell = model && cellAt(model, o.cellPx, px, py);
    PICK[!!cell && cell.fill === "mine" && cell.code !== ""](cell);
  }
  return { onMap, redraw, pick, toggle, open: openIt, isOpen: () => open };
}

export { createWorldMapController };
