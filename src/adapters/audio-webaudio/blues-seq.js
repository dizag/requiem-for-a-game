// src/adapters/audio-webaudio/blues-seq.js — the music's note generator: a
// slow 12-bar blues in dominant sevenths, one bar at a time, for ever. Pure:
// no AudioContext, no clock, no Math.random; the only randomness is the
// seeded stream (mulberry32) the sequencer owns, so the same seed plays the
// same music and a new seed a different one. The player (music.js) turns
// the events into sound.
//   createBlues({seed, root, swing, hatPct, fillPct, restPct}) -> {nextBar()}
//   nextBar() -> {chord: root offset in semitones, bar: 0..11 of the chorus,
//   chorus: n, events: [{beat, kind, midi: number[], dur, vel}]}
// kinds: "pad" (a held chord, dur in beats, longer than the bar's by the
// player's overlap), "keys" (electric-piano chord hit), "bass", "hat".
// beat is 0..4 in the bar (swung: an off-beat eighth is at beat + swing).
// Variation each bar: voicing of the chord, comping pattern, bass line,
// hats, fills; the pad always starts on beat 0 and the previous pad rings
// on under it, so there is no seam anywhere.
import { BLUES_PROGRESSION, VOICINGS, COMP_PATTERNS, BASS_LINES, FILL_SCALE, FILL_SHAPES, MUSIC_LIMITS }
  from "./blues-theory.js";

const PCT = 100;

export function mulberry32(seed){
  let a = seed >>> 0;
  return function(){
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// a root offset (0..11) as -5..6 semitones: the chords stay in one register
const wrap = (off) => (off > MUSIC_LIMITS.wrapAbove ? off - 12 : off);
const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];
const chance = (rnd, pct) => rnd() * PCT < pct;

export function createBlues({ seed = 1, root = 46, swing = 62, hatPct = 40, fillPct = 30, restPct = 12 } = {}){
  const rnd = mulberry32(seed);
  const off8 = swing / PCT;                       // the swung off-beat eighth, in beats
  let n = 0, lastVoicing = -1, lastBass = -1;

  function voicing(off){
    let i;
    do { i = Math.floor(rnd() * VOICINGS.length); } while (i === lastVoicing && VOICINGS.length > 1);
    lastVoicing = i;
    const base = root + MUSIC_LIMITS.keysLift + wrap(off);
    return VOICINGS[i].map((iv) => base + iv);
  }

  // the bass: one note a beat, the last leads to the next chord's root
  function bassLine(off, nextOff){
    let i;
    do { i = Math.floor(rnd() * BASS_LINES.length); } while (i === lastBass && BASS_LINES.length > 1);
    lastBass = i;
    const base = root + wrap(off), nextBase = root + wrap(nextOff);
    const line = BASS_LINES[i].map((iv) => base + iv);
    if (nextBase !== base) line[line.length - 1] = nextBase + pick(rnd, MUSIC_LIMITS.approach);
    return line;
  }

  function fill(off, beat0){
    const shape = pick(rnd, FILL_SHAPES);
    const base = root + MUSIC_LIMITS.fillLift + wrap(off);
    return shape.map((deg, k) => ({
      beat: beat0 + k * MUSIC_LIMITS.fillStep,
      kind: "keys", midi: [base + FILL_SCALE[deg % FILL_SCALE.length]],
      dur: MUSIC_LIMITS.fillDur, vel: MUSIC_LIMITS.fillVel,
    }));
  }

  function nextBar(){
    const bar = n % BLUES_PROGRESSION.length, chorus = Math.floor(n / BLUES_PROGRESSION.length);
    const off = BLUES_PROGRESSION[bar], nextOff = BLUES_PROGRESSION[(bar + 1) % BLUES_PROGRESSION.length];
    n++;
    const chord = voicing(off);
    const events = [{ beat: 0, kind: "pad", midi: chord, dur: MUSIC_LIMITS.beats, vel: MUSIC_LIMITS.padVel }];
    // the electric piano: a comping pattern, the chord struck low and soft
    for (const b of pick(rnd, COMP_PATTERNS)){
      const beat = Number.isInteger(b) ? b : Math.floor(b) + off8;
      events.push({ beat, kind: "keys", midi: chord, dur: MUSIC_LIMITS.keysDur, vel: MUSIC_LIMITS.keysVel });
    }
    // a fill, more likely in the last bar of the chorus (the turnaround)
    const turn = bar === BLUES_PROGRESSION.length - 1;
    if (chance(rnd, turn ? Math.min(PCT, fillPct * MUSIC_LIMITS.turnFillMul) : fillPct))
      events.push(...fill(off, MUSIC_LIMITS.fillBeat));
    // the walking bass, sparse: some beats are left out (never beat 0)
    bassLine(off, nextOff).forEach((m, b) => {
      if (b > 0 && chance(rnd, restPct * (b % 2 ? MUSIC_LIMITS.restOddMul : 1))) return;
      events.push({ beat: b, kind: "bass", midi: [m], dur: MUSIC_LIMITS.bassDur, vel: MUSIC_LIMITS.bassVel });
    });
    // brushed hat on the back beats, now and then a swung ghost stroke
    for (const b of MUSIC_LIMITS.hatBeats)
      if (chance(rnd, hatPct)) events.push({ beat: b, kind: "hat", midi: [], dur: MUSIC_LIMITS.hatDur, vel: MUSIC_LIMITS.hatVel });
    if (chance(rnd, hatPct * MUSIC_LIMITS.ghostMul))
      events.push({ beat: MUSIC_LIMITS.ghostBeat + off8, kind: "hat", midi: [], dur: MUSIC_LIMITS.hatDur,
                    vel: MUSIC_LIMITS.hatVel * MUSIC_LIMITS.ghostVel });
    events.sort((a, b) => a.beat - b.beat);
    return { chord: off, bar, chorus, events };
  }
  return { nextBar };
}
