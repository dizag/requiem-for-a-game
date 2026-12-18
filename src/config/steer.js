// src/config/steer.js — which junction a side press means (src/app/seen-cell.js, loop-input.js).
// The input side only: the world's rules, the wire and the drawing never read these (the code on
// the wire carries the junction itself: core/input-code.js), so they are no part of the lockstep's
// rules. The press is judged against the WORLD's hero at the latest tick this page has run
// (owner 2026-12-18: "the real game, not the visualisation, must be as responsive as possible; no
// delay in the graphics may affect how the controller is perceived") — never against the drawing.
//   lateMc: how far past an open centre the world's hero may be and the press still means that
//     centre. 400 mc: what a healthy machine needs for a press made exactly when the hero is SHOWN
//     on the centre — the screen shows the world at least one tick old (config/draw.js minLag);
//     measured 2026-12-18 on the local relay: the drawn hero 1.10 ticks behind the world at the
//     median, 1.62 at the 95th percentile = 382 mc at the top pace (236 mc a tick). Past it the
//     press no longer means that centre: the hero the player sees is visibly past it (a third of
//     a cell at the base pace, a sixth at the top pace), and the world would pull it back.
//     A slow machine's drawing lag is NOT in this number: the drawing has to keep up by itself.
//   earlyMc: how far before a centre open that way a press means that centre (the world's early
//     turn is 600 too: config.json hero.earlyTurn). Further before it the press names nothing:
//     the want waits for the centre by the world's own rule, and its late turn covers the delay.
export const STEER = Object.freeze({ earlyMc: 600, lateMc: 400 });
