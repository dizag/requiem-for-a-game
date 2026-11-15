// src/ports/assets.js — the Assets port (B0 T13). JSDoc typedefs only: no
// code. A renderer takes every colour, sprite or model from here, by name,
// so the look is swapped without touching the rules or the renderer. The
// adapter today is src/adapters/assets-pixelnight/theme.js ("Pixel night":
// canvas colours only); later a Meshy .glb manifest fills the same names.

/**
 * Names every manifest provides: "wall", "dot", "energizer", "hero",
 * "ghost", "tower", "bg", "palette" ({player:[...], ghost:[...]}) and
 * "hud" (overlay text and frames). Each entry is a frozen plain object.
 * @typedef {Object<string, Object>} AssetManifest
 */

/**
 * @typedef {Object} Assets
 * @property {function(string): Object} get  the named entry; an unknown
 *           name throws "assets: unknown asset <name>"
 */

/**
 * @callback LoadAssets
 * @param {AssetManifest} manifest
 * @returns {Assets}
 */

export {};
