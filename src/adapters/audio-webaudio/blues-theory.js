// src/adapters/audio-webaudio/blues-theory.js — the music's fixed material:
// the 12-bar form and the note shapes (semitones above a chord's root) the
// generator (blues-seq.js) chooses from. Music theory and sound design, not
// game numbers: the loudness, tempo, swing and chances are in config.json
// "audio" (src/config/audio.js).

// root offset (semitones from the key) of each bar: I I I I IV IV I I V IV I V
export const BLUES_PROGRESSION = Object.freeze([0, 0, 0, 0, 5, 5, 0, 0, 7, 5, 0, 7]);

// piano voicings of a dominant 7th, no root (the bass has it):
// 3rd/b7/9th, b7/9th/3rd up, 3rd/b7/13th, b7/3rd/5th ...
export const VOICINGS = Object.freeze([
  [4, 10, 14], [10, 14, 16], [4, 10, 21], [10, 16, 19], [4, 10, 14, 21], [10, 14, 19],
].map((v) => Object.freeze(v)));

// comping: beats of the chord hit (an integer = on the beat; x.5 = the swung
// off-beat eighth of beat x), one pattern a bar
export const COMP_PATTERNS = Object.freeze([
  [0.5, 2.5], [1.5], [0, 2.5], [1.5, 3.5], [0.5], [2.5], [0.5, 1.5, 3.5], [],
].map((v) => Object.freeze(v)));

// walking-bass beats 1-3 above the root (beat 0 is the root; beat 4 leads on)
export const BASS_LINES = Object.freeze([
  [0, 4, 7, 9], [0, 7, 4, 9], [0, 4, 7, 10], [0, 3, 7, 9], [0, 7, 9, 7],
].map((v) => Object.freeze(v)));

// the blues scale (minor pentatonic + the flat five) above the root, and the
// shapes of a fill as steps in it
export const FILL_SCALE = Object.freeze([0, 3, 5, 6, 7, 10, 12, 15]);
export const FILL_SHAPES = Object.freeze([
  [4, 3, 2], [2, 3, 4, 5], [5, 4, 2], [3, 4, 3, 1], [6, 5, 4],
].map((v) => Object.freeze(v)));

export const MUSIC_LIMITS = Object.freeze({
  beats: 4, wrapAbove: 5, keysLift: 6, fillLift: 18, fillBeat: 2, fillStep: 0.5,
  padVel: 0.55, keysVel: 0.5, fillVel: 0.42, bassVel: 0.7, hatVel: 0.4, ghostVel: 0.6,
  keysDur: 1.6, fillDur: 0.9, bassDur: 0.9, hatDur: 0.3,
  turnFillMul: 2, restOddMul: 2, approach: Object.freeze([-1, 1]),
  hatBeats: Object.freeze([1, 3]), ghostBeat: 2, ghostMul: 0.7,
});
