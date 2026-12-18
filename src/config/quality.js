// src/config/quality.js — the 3D city's automatic quality (owner 2026-12-18:
// "the render engine comes heavy on older machines"). The page measures how
// long its frames take (src/app/quality/monitor.js) and steps through these
// levels: down when the frames are slow, back up slowly and with care. Only
// the drawing changes; the world, the net and the other views never see it.
//
// levels: each one lays its keys over the level before it (level 0 = today:
//   the look's own numbers, src/config/city-3d.js and city-looks.js).
//   dprCap: the sharpest the canvas gets, x the screen's CSS px (the look's maxDpr still caps it)
//   shadowPx: the sun's shadow map side; shadowSoft: PCF soft (true) or plain PCF (false)
//   shadows: false draws no sun shadows at all
//   antialias: false asks the graphics card for no MSAA; the WebGL context is
//     made once, so it takes effect on the next page load (the level is kept)
//   lensBlur: false hides the map lens's blur layer (the browser blurs what is
//     under it every frame); the player's own switch stays as it is
// storageKey: the level kept per browser (localStorage); query: ?quality=0..3
//   forces a level and stops the automatic steps (for a test or a weak machine)
// monitor: the steps' rules, on the frames the game draws (frame gaps in ms)
//   windowMs: frames are judged in windows this long (the mean gap of the window)
//   slowMs: a window whose mean gap is above it is slow (~40 fps or less)
//   fastMs: a window whose mean gap is below it is fast (~55 fps or more on a 60 Hz screen)
//   downAfter: this many slow windows in a row step one level down
//   upAfter: this many fast windows in a row step one level up (slow and careful: 30 s)
//   backoff: a level that was left again for slowness within `probeWindows`
//     after a step up waits backoff x longer before it is tried again
//   gapMaxMs: a gap longer than this is not a frame (a hidden tab, a pause, the
//     lobby): it starts a new window and counts for nothing
export const QUALITY = Object.freeze({
  storageKey: "pac.quality",
  query: "quality",
  levels: Object.freeze([
    Object.freeze({ dprCap: Infinity, shadows: true, shadowPx: null, shadowSoft: true, antialias: null, lensBlur: true }),
    Object.freeze({ dprCap: 1.5, shadowPx: 2048, shadowSoft: false }),
    Object.freeze({ dprCap: 1.25, antialias: false, lensBlur: false }),
    Object.freeze({ dprCap: 1, shadows: false }),
  ]),
  monitor: Object.freeze({
    windowMs: 2000, slowMs: 25, fastMs: 18,
    downAfter: 2, upAfter: 15, backoff: 2, probeWindows: 5, gapMaxMs: 250,
  }),
});
