// src/config/lens.js — owner 2026-12-13: the map's photo lens, desktop view
// only, each effect switched on / off in Settings (src/app/lens/store.js).
// Both are CSS layers over the map's canvas (index.html .lens-*), so the 3D
// drawing does no more work: the browser composites them on the GPU.
//   dim:  the edges darken (a vignette); free
//   blur: the edges blur, the middle (the hero) stays sharp (tilt-shift);
//         the browser blurs what is under the layer, so it costs a little
// The clear middle is on the followed boat (the 3D renderer tells where it
// is drawn each frame; middle: where it is with no boat, as fractions of the
// map; focusStep: a smaller move is not written). rPct: the effect's ellipse,
// a % of the map's width and height; inPct / outPct: the clear part ends at
// inPct of it, the effect is full at outPct. vars: a number -> its CSS variable.
export const LENS = Object.freeze({
  storageKey: "pac.lens",
  middle: Object.freeze([0.5, 0.5]),
  focusStep: 0.002,
  effects: Object.freeze({
    dim: Object.freeze({ on: false, rPct: 80, inPct: 35, outPct: 100, alpha: 0.6 }),
    blur: Object.freeze({ on: false, rPct: 80, inPct: 25, outPct: 70, px: 5 }),
  }),
  // the effects on by default on a city look (?look=, city-looks.js); owner 2026-12-13: the blur on the day map
  onByLook: Object.freeze({ buildings: Object.freeze(["blur"]) }),
  // a number's name -> [CSS variable, unit]
  vars: Object.freeze({ rPct: ["r", "%"], inPct: ["in", "%"], outPct: ["out", "%"], alpha: ["a", ""], px: ["px", "px"] }),
});
