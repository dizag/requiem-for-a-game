// src/ports/quality.js — the automatic quality's ports (owner 2026-12-18:
// the 3D city is heavy on older machines). JSDoc typedefs only: no code.
// A monitor turns frame gaps into a level (src/app/quality/monitor.js); a
// level is mapped to settings (src/app/quality/levels.js); each part of the
// page that draws applies the settings it knows (the renderer: the shadows,
// Renderer.quality; the surface: the sharpness; the lens: its blur). None of
// it reaches the world: the drawing's cost never changes a tick.

/**
 * @typedef {Object} QualitySettings
 * @property {number} dprCap        the sharpest the canvas gets, x CSS px
 * @property {boolean} shadows      the sun casts shadows
 * @property {number|null} shadowPx the shadow map's side; null: the look's own
 * @property {boolean} shadowSoft   PCF soft (true) or plain PCF
 * @property {boolean|null} antialias false: none (the next page load); null: the look's own
 * @property {boolean} lensBlur     the map lens's blur may show
 * @property {number|null} detailM  the heavy models keep no detail finer than this, metres (the next page load); null: as made
 */

/**
 * @typedef {Object} QualityMonitor
 * @property {function(number): (number|null)} frame  one frame gap in ms -> the new level, or null (no change)
 * @property {function(): number} level  the level now
 */

/**
 * @typedef {Object} QualityStore
 * @property {number} level           the level to start with (forced or kept)
 * @property {boolean} forced         ?quality= named it: no automatic steps
 * @property {function(number): void} save  keep a level for this browser
 */

export {};
