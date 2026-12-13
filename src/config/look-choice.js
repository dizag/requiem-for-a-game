// src/config/look-choice.js — owner 2026-12-14: the map's look, picked in
// Settings (a button per look, src/adapters/hud-dom/settings-look.js) and kept
// in the browser under storageKey. order: the buttons, the first the default
// (CITY_LOOKS.fallback, the day city); each a city look of city-looks.js or
// classic, the 2D canvas. The address still wins (src/app/look/choice.js).
export const LOOK_CHOICE = Object.freeze({
  storageKey: "pac.look",
  classic: "classic",
  order: Object.freeze(["buildings", "neon-city", "neon", "classic"]),
});
