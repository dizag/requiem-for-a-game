// src/adapters/audio-webaudio/riff-seq.js — picks the next riff of a kind and
// spells it out as notes. Pure: no AudioContext, no clock, no Math.random;
// the only randomness is the seeded stream (mulberry32), so the same seed
// plays the same riffs. A kind never plays the same body twice in a row.
//   createRiffSeq({seed, root, table}) -> {next(kind, bpm), kinds()}
//   next(kind, bpm) -> null for an unknown kind, else {kind, body, ending,
//   dur: s, events: [{t: s from the start, dur: s, midi: number[], mute,
//   vel, bend, slide}]}
import { mulberry32 } from "./blues-seq.js";
import { RIFFS, SHAPES, RIFF_LIMITS } from "./riff-table.js";

const SEC_PER_MIN = 60, PER_BEAT = 4;               // sixteenths in a beat

const partLen = (steps) => steps.reduce((m, [at, len]) => Math.max(m, at + len), 0);

export function createRiffSeq({ seed = 1, root = 46, table = RIFFS } = {}){
  const rnd = mulberry32(seed);
  const lastBody = new Map();

  function pickBody(kind, n){
    let i;
    do { i = Math.floor(rnd() * n); } while (n > 1 && i === lastBody.get(kind));
    lastBody.set(kind, i);
    return i;
  }

  function spell(steps, from, sixteenth){
    return steps.map(([at, len, shape, off, opts = {}]) => {
      const s = SHAPES[shape];
      return {
        t: (from + at) * sixteenth, dur: len * sixteenth,
        midi: s.notes.map((iv) => root + off + iv), mute: s.mute,
        vel: s.vel * (1 - RIFF_LIMITS.shade * rnd()),
        bend: opts.bend || 0, slide: opts.slide || 0,
      };
    });
  }

  return {
    next(kind, bpm){
      if (!Object.hasOwn(table, kind)) return null;
      const r = table[kind];
      const sixteenth = SEC_PER_MIN / bpm / PER_BEAT;
      const body = pickBody(kind, r.bodies.length);
      const ending = Math.floor(rnd() * r.endings.length);
      const tail = r.endings[ending];
      const events = [...spell(r.bodies[body], 0, sixteenth), ...spell(tail, r.bodyLen, sixteenth)];
      return { kind, body, ending, dur: (r.bodyLen + partLen(tail)) * sixteenth, events };
    },
    kinds: () => Object.keys(table),
  };
}
