// src/adapters/audio-webaudio/voice-table.js — the music's instruments as
// data (sound design; the volumes and tempo are in config.json "audio").
// A voice = partials (ratio to the pitch, relative gain, wave, detune in
// cents) through a low-pass; the envelope: attack s, hold = share of the
// note's length held at full level (0 = the note just fades, like a struck
// key), release s (an exponential fade). `peak` scales the velocity.
export const A4 = Object.freeze({ hz: 440, midi: 69, octave: 12 });
export const FLOOR = 0.0001;     // the silence an exponential fade goes to

export const VOICES = Object.freeze({
  // soft electric piano: a sine, a quiet octave and a short bright tine
  keys: Object.freeze({
    partials: [{ ratio: 1, gain: 1, wave: "sine", detune: 0 },
               { ratio: 2, gain: 0.28, wave: "sine", detune: 3 },
               { ratio: 4, gain: 0.07, wave: "sine", detune: -4 }],
    cutoff: 2400, q: 0.3, attack: 0.012, hold: 0, release: 1.4, peak: 0.34, strum: 0.022,
  }),
  // a pad: two detuned triangles, a slow swell that overlaps the next bar's
  pad: Object.freeze({
    partials: [{ ratio: 1, gain: 1, wave: "triangle", detune: -7 },
               { ratio: 1, gain: 1, wave: "triangle", detune: 7 },
               { ratio: 0.5, gain: 0.5, wave: "sine", detune: 0 }],
    cutoff: 900, q: 0.2, attack: 0.9, hold: 0.8, release: 1.2, peak: 0.16, strum: 0,
  }),
  // upright-ish bass: a round triangle, short and soft
  bass: Object.freeze({
    partials: [{ ratio: 1, gain: 1, wave: "triangle", detune: 0 },
               { ratio: 2, gain: 0.18, wave: "sine", detune: 0 }],
    cutoff: 650, q: 0.5, attack: 0.02, hold: 0, release: 0.5, peak: 0.5, strum: 0,
  }),
});

// the brushed hat: noise through a band, a quick swish
export const HAT = Object.freeze({
  center: 6200, q: 0.8, attack: 0.012, release: 0.11, peak: 0.1, noiseSec: 1,
});
