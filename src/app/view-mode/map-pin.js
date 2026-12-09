// src/app/view-mode/map-pin.js — owner 2026-12-09: in the desktop view the
// world map (where the ghosts of my mazes are commanded) stays open; its MAP
// button is not needed there, so it hides (the M hotkey presses only a shown
// button, desktop-calls.js clickShown). A view part (controller.js parts):
//   o.map: {open()} — the world map's controller; o.button: the MAP button.
// pinned() -> true in the desktop view: the Esc chain leaves the map open.
export function createMapPin({ map, button }){
  let pinned = false;
  return {
    mobile(){ pinned = false; button.hidden = false; },
    desktop(){ pinned = true; button.hidden = true; map.open(); },
    pinned: () => pinned,
  };
}
