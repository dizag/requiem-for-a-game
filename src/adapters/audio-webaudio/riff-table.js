// src/adapters/audio-webaudio/riff-table.js — the distortion-guitar riffs as
// data: original short figures (composed for this game, not taken from any
// song) that only borrow a style. Sound design, not game numbers: the tempo,
// loudness and drive are in config.json "audio" (src/config/audio.js).
// A riff = one body + one ending, both picked by riff-seq.js's seeded stream,
// so a kind has bodies x endings different riffs and never sounds like a
// looped clip.
// A step: [at, len, shape, off, opts?] — at / len in sixteenth notes from the
// start of its part, shape a key of SHAPES, off semitones above the riff's
// root (the music's key), opts {bend: semitones up over the note, slide:
// semitones below the note it slides up from}.
const S = (...steps) => Object.freeze(steps.map((s) => Object.freeze(s)));

// a shape: the notes over the step's pitch and how it is picked
export const SHAPES = Object.freeze({
  chug: Object.freeze({ notes: Object.freeze([0, 7]), mute: true, vel: 0.8 }),       // palm-muted fifth
  pow: Object.freeze({ notes: Object.freeze([0, 7, 12]), mute: false, vel: 1 }),     // power chord
  note: Object.freeze({ notes: Object.freeze([0]), mute: false, vel: 0.95 }),        // a single string
});

export const RIFFS = Object.freeze({
  // danger: mid-tempo bluesy hard rock — palm-muted chugs on the low root
  // answered by minor-pentatonic power chords, a bent b7 or b3 and a slide in
  danger: Object.freeze({
    bodyLen: 12,
    bodies: Object.freeze([
      S([0, 1, "chug", 0], [1, 1, "chug", 0], [2, 2, "pow", 3], [4, 1, "chug", 0], [5, 1, "chug", 0],
        [6, 2, "pow", 5], [8, 1, "chug", 0], [9, 1, "chug", 0], [10, 2, "note", 10, { bend: 2 }]),
      S([0, 2, "pow", 0], [2, 1, "chug", 0], [3, 1, "chug", 0], [4, 2, "note", 3, { bend: 1 }],
        [6, 1, "chug", 0], [7, 1, "chug", 0], [8, 2, "pow", 7, { slide: 2 }], [10, 2, "pow", 5]),
      S([0, 1, "chug", 0], [1, 1, "chug", 0], [2, 1, "chug", 0], [3, 3, "pow", 5, { slide: 2 }],
        [6, 1, "chug", 0], [7, 1, "chug", 0], [8, 2, "pow", 3], [10, 1, "note", 5], [11, 1, "note", 3]),
      S([0, 3, "pow", 0], [3, 1, "chug", 0], [4, 1, "chug", 0], [5, 1, "note", 3, { bend: 1 }],
        [6, 2, "note", 0], [8, 1, "chug", 0], [9, 1, "chug", 0], [10, 2, "pow", 10, { slide: 1 }]),
    ]),
    endings: Object.freeze([
      S([0, 4, "pow", 0, { slide: 2 }]),
      S([0, 1, "chug", 0], [1, 1, "chug", 0], [2, 2, "pow", 0]),
      S([0, 2, "note", 3, { bend: 1 }], [2, 2, "pow", 0]),
    ]),
  }),
  // log: fast thrash — downpicked gallops (an eighth and two sixteenths) on
  // the muted low root, broken by power chords climbing up the minor scale
  log: Object.freeze({
    bodyLen: 16,
    bodies: Object.freeze([
      S([0, 2, "chug", 0], [2, 1, "chug", 0], [3, 1, "chug", 0], [4, 2, "chug", 0], [6, 1, "chug", 0],
        [7, 1, "chug", 0], [8, 2, "pow", 1], [10, 1, "chug", 0], [11, 1, "chug", 0], [12, 2, "pow", 3],
        [14, 1, "chug", 0], [15, 1, "chug", 0]),
      S([0, 1, "chug", 0], [1, 1, "chug", 0], [2, 1, "chug", 0], [3, 1, "chug", 0], [4, 2, "pow", 5],
        [6, 2, "pow", 6], [8, 1, "chug", 0], [9, 1, "chug", 0], [10, 1, "chug", 0], [11, 1, "chug", 0],
        [12, 2, "pow", 3], [14, 2, "pow", 2]),
      S([0, 2, "chug", 0], [2, 1, "chug", 0], [3, 1, "chug", 0], [4, 2, "note", 1], [6, 1, "chug", 0],
        [7, 1, "chug", 0], [8, 2, "note", 2], [10, 1, "chug", 0], [11, 1, "chug", 0], [12, 2, "note", 3],
        [14, 2, "pow", 7]),
      S([0, 1, "chug", 0], [1, 1, "chug", 0], [2, 2, "pow", 0], [4, 1, "chug", 0], [5, 1, "chug", 0],
        [6, 2, "pow", 3], [8, 1, "chug", 0], [9, 1, "chug", 0], [10, 2, "pow", 5], [12, 1, "chug", 0],
        [13, 1, "chug", 0], [14, 2, "pow", 6]),
    ]),
    endings: Object.freeze([
      S([0, 1, "chug", 0], [1, 1, "chug", 0], [2, 1, "chug", 0], [3, 1, "chug", 0], [4, 4, "pow", 0]),
      S([0, 2, "pow", 7], [2, 2, "pow", 6], [4, 4, "pow", 0]),
      S([0, 2, "pow", 3], [2, 1, "chug", 0], [3, 1, "chug", 0], [4, 4, "pow", 7, { slide: 1 }]),
    ]),
  }),
});

// a step's velocity is shaded by up to this share at random (a human hand)
export const RIFF_LIMITS = Object.freeze({ shade: 0.15 });
