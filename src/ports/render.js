// src/ports/render.js — the Render port (B0 T13). JSDoc typedefs only: no
// code. The app hands a renderer one View per frame (src/core/view.js
// buildView) and nothing else: a renderer never reads the world, the net or
// page globals. The adapter today is src/adapters/render-canvas2d/render.js
// (createCanvas2D); the planned one is an isometric Three.js city.

/** @typedef {import("../core/view.js").View} View */

/**
 * A plugin's adapter-side module (the file a plugin's `view` URL names).
 * draw2d is called by the 2D canvas after the base layers (walls, dots,
 * energizers), in plugin order, with ctx in world space (cell centres at
 * cell * theme.cell), the plugin's own entry view.plugins[id] and the theme.
 * @typedef {Object} PluginView2D
 * @property {function(CanvasRenderingContext2D, Object, PluginTheme, number=): void} draw2d  (the last: my seat, v.me)
 */

/**
 * @typedef {Object} PluginTheme
 * @property {number} cell       pixels per cell
 * @property {string} halo       tower halo colour
 * @property {string} core       tower core colour
 * @property {string} neutral    a free tower's ring and flag colour
 * @property {string} base       a tower's plinth colour
 * @property {string[]} ghost    ghost palette (by ci)
 * @property {string[]} player   player palette (by hero id)
 * @property {{body:string, tape:string, rim:string}} parcel  a mission
 *           package's colours (economy Task 15)
 */

/**
 * @typedef {Object} RenderOpts
 * @property {import("./assets.js").Assets} assets
 * @property {Object<string, PluginView2D>} [views] plugin id -> its view
 *           module (the app loads them: `await import(plugin.view)`)
 * @property {function(string, Object=): string} [t] the text port
 *           (src/lang t(key, args)); without it the banner shows the keys
 * @property {Object<string, function(*, number, number, number, Object): void>} [sprites]
 *           artifacts T11: the skin's drawings by name, fn(ctx, x, y, size,
 *           theme), `box` the fallback (assets-pixelnight/artifacts.js DRAW);
 *           without it the floor piles are not drawn
 * @property {function(number): (number|null)} [seatTint] a seat -> its
 *           player's world-map colour index (app/worldmap/tint.js), null
 *           when unknown; the heroes, their tower flags and the minimap
 *           are painted with it (owner 2026-12-05: one colour per player)
 * @property {function(): (number|null)} [ownerTint] the colour index of
 *           the owner of the maze I am in, null when free or unknown (its
 *           flags while the owner is away)
 * @property {function(number): (string|null)} [seatTag] a seat -> its
 *           player's three characters (app/worldmap/tint.js tagOf), null
 *           when unknown; written in the ring under its ship (owner 2027-01-01)
 * @property {{cellMin:number, cellMax:number, edgeCells:number}} [desktop]
 *           the desktop numbers (src/config/desktop.js DESKTOP); the
 *           fixed-north camera needs them
 * @property {HTMLImageElement} [poster] the page's poster, behind the words while the shared maze
 *           has not started; without it (or until it has come) that screen is plain dark
 * @property {function(): {img:HTMLImageElement|undefined, shift:number[]}} [glint] the glint on the poster's
 *           line now: a picture of the poster's size, and how far along it is, in shares of its
 *           width and height (app/wait/poster-glint.js)
 * @property {number} [followZoom]  the 2D canvas's follow-rotate size
 *           (src/config/mobile.js), 1 without it; the 3D city has its own
 */

/**
 * @typedef {Object} Renderer
 * @property {function(*, *=): void} mount  (el, layer?) el = the drawing
 *           surface (a canvas for the 2D adapter); layer, optional = a
 *           see-through surface over every HUD text: the minimap goes there
 *           (owner 2026-12-08: nothing may cover the minimap)
 * @property {function(View, number, {away?:boolean, calm?:boolean, alarms?:boolean[]}=): void} frame  draw
 *           one View; alpha in [0, 1] is the sub-tick fraction (the 2D
 *           canvas draws the tick state as is, as the old page did); the
 *           optional extras: away = my hero is parked at a portal (alive
 *           false, but no death: no dead glyph, no death banner; world-map
 *           Task 10); calm = the ghosts are mine (app/ghosts-mine.js): no
 *           near-ghost frame (owner 2026-12-09), and no frightened look on
 *           them while I have power (owner 2026-12-14); alarms = per ghost:
 *           its police lights are on (app/guards/alarm.js; the 3D city only)
 * @property {function(): void} dispose     drop the surface; later frames
 *           draw nothing
 * @property {function(View, number, number): (number[]|null)} [toScreen]
 *           (view, wx, wy) cells -> [x, y] surface pixels, as frame() drew
 *           that view (the owner's command panel, B0 T16)
 * @property {function(string): void} [setCamera]  desktop Task 4: the
 *           camera mode, "follow-rotate" (the default: the map turns around
 *           my hero) or "fixed-north" (north up, the maze fitted to the
 *           surface); an unknown mode keeps the current one
 * @property {function(): string} [camera]  the current camera mode
 * @property {function(import("./quality.js").QualitySettings): void} [quality]
 *           owner 2026-12-18: the drawing's quality level's settings (the
 *           shadows; the page applies the canvas's sharpness itself); a
 *           renderer without it draws as it does
 */

/**
 * @callback CreateRenderer
 * @param {RenderOpts} opts
 * @returns {Renderer}
 */

export {};
