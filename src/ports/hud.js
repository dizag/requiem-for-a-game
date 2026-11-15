// src/ports/hud.js — the HUD port (B0 T14). JSDoc typedefs only: no code.
// The HUD is the text around the maze (score, dots %, the conquest attempt
// / cool countdown, the net status line), fed once per frame from the View
// (src/core/view.js) plus what the View does not carry. The adapter today
// is src/adapters/hud-dom/hud.js (a DOM overlay, no top bar).

/**
 * @typedef {Object} HudInfo
 * @property {boolean} owned  the relay says this tab owns its maze
 * @property {string} net     the net status line ("" = none)
 * @property {boolean} [cmd]  B0 T16: this tab may send commands now (solo,
 *                            or a live net seat) — the COMMAND button
 */

/**
 * @typedef {Object} Hud
 * @property {function(import("../core/view.js").View, HudInfo): void} update
 * @property {function(): void} dispose
 */

/**
 * @callback CreateHud
 * @param {*} root  where the HUD draws (a DOM element for hud-dom)
 * @returns {Hud}
 */

export {};
