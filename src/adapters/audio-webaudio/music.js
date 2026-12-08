// src/adapters/audio-webaudio/music.js — plays blues-seq's bars on an
// AudioContext: a look-ahead scheduler (a timer wakes every tickMs and
// schedules the bars that start within aheadMs, sample-accurate, so a slow
// or throttled timer never makes a gap). The music is endless: bars come
// from the sequencer one after another and each pad outlasts its bar by
// overlapMs and swells in under the previous one — there is no clip, no
// loop point and no restart to hear. A fade of the music's own gain starts
// and stops it.
//   createMusic({ctx, dest, voices, seq, numbers: AUDIO, timers}) ->
//   {start(), stop(), playing()}; timers {every, clear} default to setInterval.
const PAGE_TIMERS = { every: (f, ms) => setInterval(f, ms), clear: (h) => clearInterval(h) };
const MS = 1000, BAR_BEATS = 4, SOON = 0.08, FADE_TC = 3;   // SOON: s from now to the first bar

export function createMusic({ ctx, dest, voices, seq, numbers, timers = PAGE_TIMERS }){
  const spb = 60 / numbers.bpm;                  // seconds per beat
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(dest);
  let handle = null, next = 0;

  function bar(t0){
    const { events } = seq.nextBar();
    for (const ev of events){
      const pad = ev.kind === "pad" ? numbers.overlapMs / MS : 0;
      voices[ev.kind](out, { ...ev, t: t0 + ev.beat * spb, dur: ev.dur * spb + pad });
    }
  }
  function pump(){
    while (next < ctx.currentTime + numbers.aheadMs / MS){
      bar(next);
      next += BAR_BEATS * spb;
    }
  }
  const fade = (to) => {
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setTargetAtTime(to, ctx.currentTime, numbers.fadeMs / MS / FADE_TC);
  };
  return {
    start(){
      if (handle !== null) return;
      next = Math.max(next, ctx.currentTime + SOON);
      pump();
      handle = timers.every(pump, numbers.tickMs);
      fade(1);
    },
    stop(){
      if (handle === null) return;
      timers.clear(handle); handle = null;
      fade(0);
    },
    playing: () => handle !== null,
  };
}
