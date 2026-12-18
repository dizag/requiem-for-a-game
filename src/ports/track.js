// src/ports/track.js — the Track port: the ONE thing the drawing knows of the world's movement.
// JSDoc typedefs only: no code. The world runs in ticks; after each one its side publishes where
// every actor stands (control points). The drawing (src/app/draw) takes them and leads its own,
// drawn actors along the corridors towards them at the screen's rate (owner 2026-12-18: "the
// graphics and the real position are two separate things: the graphics are simply given control
// points where the animation should go, and those points come from the real position").
// Plain read-only data, one way: nothing here calls back into the world, and the world, the wire
// and the rules never see the drawing. The adapter today: src/app/track/feed.js.

/**
 * One actor at one tick.
 * @typedef {Object} TrackPoint
 * @property {number} x       mc (1000 per cell)
 * @property {number} y
 * @property {number} h       heading, a compass direction 0..3 (N, E, S, W)
 * @property {boolean} alive   false: a hero that is down
 * @property {boolean} jump   it did not walk here from the tick before (a respawn, a portal, a
 *                            hop, a new world): drawn here at once
 */

/**
 * The world after one tick.
 * @typedef {Object} TrackTick
 * @property {number} tick
 * @property {number} at              ms, when the tick ran (the page's clock)
 * @property {boolean} fresh          another world than the tick before (a new maze, a resume)
 * @property {TrackPoint[]} heroes    by seat (null: no hero there)
 * @property {TrackPoint[]} ghosts    by the world's ghost order
 */

/**
 * @typedef {Object} Track
 * @property {function(): TrackTick[]} take   the ticks since the last take, oldest first
 * @property {function(): boolean} live   the world runs now (false: a pause, the round's end —
 *           no tick is late, the actors stand where the last one put them)
 * @property {function(string, number, number): boolean} open   (kind "hero" | "ghost", cx, cy):
 *           may an actor of that kind stand on the cell (the corridors the drawing keeps to);
 *           answered from a copy made once per world (track/cells.js) — the world is not asked
 */
export {};
