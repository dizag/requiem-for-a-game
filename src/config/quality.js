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
//   detailM: the heavy models (the landmarks, the ghosts: 1.6 million triangles of the city's 1.8) are made
//     lighter as they load: no detail finer than this many metres is kept (model-thin.js; about a screen
//     pixel at that level's sharpness, so the outline hardly moves; measured: 1.05 M -> 0.34 / 0.18 / 0.13 M).
//     null: as they were made. The models load once, so it takes effect on the next page load
// storageKey: the level kept per browser (localStorage); query: ?quality=0..3
//   forces a level and stops the automatic steps (for a test or a weak machine)
// monitor: the steps' rules, on the frames the game draws (frame gaps in ms)
//   windowMs: frames are judged in windows this long (the mean gap of the window)
//   slowMs: a window whose mean gap is above it is slow. 21: on a 60 Hz screen that is one frame in four
//     missed. It was 25, and a machine that held 18-25 ms (40-55 fps, visibly uneven) was never made
//     lighter; the band between fastMs and slowMs is now only wide enough to stop a level from
//     flickering (a 50 Hz screen's steady 20 ms stays inside it)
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
    Object.freeze({ dprCap: Infinity, shadows: true, shadowPx: null, shadowSoft: true, antialias: null, lensBlur: true, detailM: null }),
    Object.freeze({ dprCap: 1.5, shadowPx: 2048, shadowSoft: false, detailM: 0.5 }),
    Object.freeze({ dprCap: 1.25, antialias: false, lensBlur: false, detailM: 0.8 }),
    Object.freeze({ dprCap: 1, shadows: false, detailM: 1 }),
  ]),
  monitor: Object.freeze({
    windowMs: 2000, slowMs: 21, fastMs: 18,
    downAfter: 2, upAfter: 15, backoff: 2, probeWindows: 5, gapMaxMs: 250,
  }),
});
