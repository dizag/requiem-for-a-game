// src/app/worldmap/controller.js — world-map Task 11: the page's world map
// (spec "Общата карта на страницата"). Read-only: nothing on it is
// clickable (a click on a square is for the alert project).
//
// o.view: render(model) / show(open) — the DOM side (view.js);
// o.ask:  () -> asks the relay for my map again (net.map; the answer comes
//         back through onMap). Optional.
// onMap(msg): a {t:"map"} from the relay -> the view, as mapModel(msg).
// toggle(): opens or closes the map; opening asks for a fresh one.
// o.goal: () -> my carried package's square {x, y} or null (the star);
// redraw(): the last {t:"map"} again (a mission taken, paid or gone).
import { mapModel } from "./model.js";

function createWorldMapController(o){
  const view = o.view, ask = o.ask || (() => false), goal = o.goal || (() => null);
  let open = false, last = null;

  function onMap(msg){
    if (!msg || msg.t !== "map") return;
    last = msg;
    view.render(mapModel(msg, goal()));
  }
  const redraw = () => onMap(last);
  // opening asks; closing does not
  const ON_OPEN = { true: () => ask(), false: () => undefined };
  function toggle(){
    open = !open;
    view.show(open);
    ON_OPEN[open]();
  }
  return { onMap, redraw, toggle, isOpen: () => open };
}

export { createWorldMapController };
