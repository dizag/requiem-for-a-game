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
 * @property {function(): void} dispose  drop the overlay and the strip's
 *           listener
 * @property {function(function(import("./input.js").Intent): void): void} onIntent
 *           artifacts T11: the HUD is an Input too: set the one handler (a
 *           later call replaces it), {k:"pick", i, from, n} on a tap on a pack slot, {k:"next"} on a tap elsewhere on the strip
 */

/**
 * @typedef {Object} HudOpts
 * @property {Object<string, function(*, number, number, number, Object): void>} [sprites]
 *           artifacts T11: the skin's drawings by name, `box` the fallback
 *           (assets-pixelnight/artifacts.js DRAW); none: no icons
 * @property {Object} [art]  the drawings' colours (the assets' "art")
 */

/**
 * @callback CreateHud
 * @param {*} root  where the HUD draws (a DOM element for hud-dom)
 * @param {HudOpts} [opts]
 * @returns {Hud}
 */

export {};
