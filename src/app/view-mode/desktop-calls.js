// src/app/view-mode/desktop-calls.js — desktop mode Task 7: what the desktop
// hotkeys call (createDesktopKeys opts). C / L press the button the mouse
// would press, and only while it is shown: no COMMAND button = no command right,
// so C does nothing. Escape calls the given Esc chain.
// escClosers(parts): the Esc chain's closers, topmost first.
export const clickShown = (el) => { if (el && !el.hidden) el.click(); };

export function hotkeyCalls(byId, onEscape){
  return {
    onMap: () => undefined,   // owner 2026-12-09: the world map is always open, no MAP button
    onCommand: () => clickShown(byId("cmdBtn")),
    onLog: () => clickShown(byId("eventLogBtn")),
    onEscape,
  };
}

const ESC_ORDER = ["exit", "shop", "portal", "mission", "command"];
export const escClosers = (parts) => ESC_ORDER.map((k) => parts[k]);
