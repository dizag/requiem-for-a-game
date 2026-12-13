// src/app/worldmap/map-pick.js — owner 2026-12-08: "crossing from one maze
// to another in command mode does not work". A pick on the world map only
// switched the COMMAND panel (a side socket); with no hero of mine here (I
// watch as the commander, e.g. after my hero died at home) the screen stayed
// where it was. Then a pick of another maze of mine moves the screen there:
// a watch of it, as the alert bar's WATCH does. With my hero here the pick
// stays a panel switch (the hero walks through portals, never jumps).
//   at: {watching, curCode, commandable(code)}; code: the picked maze
//   -> the pick to play, or null (the panel's pick only)
// owner 2026-12-13: only to a maze where someone is (commandable.js); an
// empty one is the panel's pick, which shows the map's note instead
export function mapPickWatch({ watching, curCode, commandable }, code){
  return watching && code && code !== curCode && commandable(code)
    ? { kind: "watch", code, mode: "conquest" } : null;
}

// owner 2026-12-08: after a reload the page knew only home as mine, so a
// click on my other mazes (drawn as mine: the relay's own word) was dropped.
// The map's message names them: msg {squares: [{whose, code}]} -> codes
export function mineCodesOf(msg){
  const list = msg && Array.isArray(msg.squares) ? msg.squares : [];
  return list.filter((s) => s.whose === "mine" && typeof s.code === "string" && s.code !== "").map((s) => s.code);
}
