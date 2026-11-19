// src/adapters/render-canvas2d/down.js — world-map Task 10 (review I1):
// is my hero down, for the canvas (the dead glyph, the death banner)?
// A hero parked at a portal has alive=false — it left the board, it did
// not die: the app says so with the frame's extras {away: true}.
// Pure: (hero, o?) -> boolean.
const heroDown = (hero, o) => !!hero && !hero.alive && !(o && o.away);

export { heroDown };
