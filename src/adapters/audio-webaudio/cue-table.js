// src/adapters/audio-webaudio/cue-table.js — the event cues as data: short
// and soft (sines and triangles, no square waves). A cue is a list of tones
// {at s, dur s, hz, to (a glide to this hz, optional), wave, gain}. The
// overall loudness is config.json "audio".cue.
const T = (at, dur, hz, wave, gain, to) => Object.freeze(to ? { at, dur, hz, wave, gain, to } : { at, dur, hz, wave, gain });
const C = (...tones) => Object.freeze(tones);

export const CUES = Object.freeze({
  // dots: two soft notes in turn, like a waka but round
  pelletA: C(T(0, 0.07, 523, "sine", 0.5)),
  pelletB: C(T(0, 0.07, 659, "sine", 0.5)),
  // an energizer: a bright rising arpeggio
  power: C(T(0, 0.12, 392, "triangle", 0.5), T(0.07, 0.12, 523, "triangle", 0.5),
           T(0.14, 0.12, 659, "triangle", 0.5), T(0.21, 0.28, 784, "triangle", 0.55)),
  // a ghost eaten: an upward slide and a sparkle
  ghostEaten: C(T(0, 0.22, 330, "sine", 0.6, 990), T(0.16, 0.2, 1320, "triangle", 0.3)),
  // the hero dies: a slow fall
  die: C(T(0, 0.3, 392, "triangle", 0.55), T(0.24, 0.3, 330, "triangle", 0.55),
         T(0.48, 0.32, 262, "triangle", 0.55), T(0.74, 0.7, 196, "triangle", 0.6, 120)),
  // a ghost spots an intruder: two low dark pulses a half step apart
  ambush: C(T(0, 0.16, 220, "triangle", 0.5), T(0.18, 0.26, 233, "triangle", 0.55)),
  // ghosts run from a powered hero: a quick light rise
  flee: C(T(0, 0.09, 587, "sine", 0.4), T(0.08, 0.09, 740, "sine", 0.4), T(0.16, 0.16, 880, "sine", 0.4)),
  // a maze taken: a major chord opening upward
  conquered: C(T(0, 0.2, 392, "triangle", 0.5), T(0.13, 0.2, 494, "triangle", 0.5),
               T(0.26, 0.2, 587, "triangle", 0.5), T(0.4, 0.8, 784, "triangle", 0.55),
               T(0.4, 0.8, 494, "sine", 0.3)),
  // a maze lost: a minor line down
  lost: C(T(0, 0.26, 349, "triangle", 0.5), T(0.22, 0.26, 294, "triangle", 0.5), T(0.44, 0.6, 220, "triangle", 0.55)),
  // an order given in the command panel: a small soft tick
  order: C(T(0, 0.05, 740, "sine", 0.4), T(0.045, 0.07, 1109, "sine", 0.3)),
  // a maze of mine under siege (the alert bar): two quick bright warning pulses
  alert: C(T(0, 0.12, 880, "triangle", 0.6), T(0.15, 0.12, 880, "triangle", 0.6)),
  // a delivery done: two coins
  delivered: C(T(0, 0.09, 880, "sine", 0.45), T(0.08, 0.2, 1175, "sine", 0.45)),
});
