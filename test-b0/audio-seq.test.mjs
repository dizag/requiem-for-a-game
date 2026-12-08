import { test } from "node:test";
import assert from "node:assert/strict";
import { createBlues, mulberry32 } from "../src/adapters/audio-webaudio/blues-seq.js";
import { BLUES_PROGRESSION } from "../src/adapters/audio-webaudio/blues-theory.js";
import { CUES } from "../src/adapters/audio-webaudio/cue-table.js";
import { AUDIO, checkAudio } from "../src/config/audio.js";

const bars = (o, n) => { const s = createBlues(o); return Array.from({ length: n }, () => s.nextBar()); };
const O = { seed: 7, root: AUDIO.root, swing: AUDIO.swing, hatPct: AUDIO.hatPct, fillPct: AUDIO.fillPct, restPct: AUDIO.restPct };

test("the same seed plays the same music, another seed another", () => {
  assert.deepEqual(bars(O, 30), bars(O, 30));
  assert.notDeepEqual(bars(O, 30), bars({ ...O, seed: 8 }, 30));
});

test("the generator does not use Math.random", () => {
  const r = Math.random; Math.random = () => { throw new Error("Math.random"); };
  try { bars(O, 24); } finally { Math.random = r; }
});

test("mulberry32 is a stream in [0,1) fixed by its seed", () => {
  const a = mulberry32(1), b = mulberry32(1);
  for (let i = 0; i < 50; i++){ const x = a(); assert.equal(x, b()); assert.ok(x >= 0 && x < 1); }
});

test("the form is the 12-bar blues, chorus after chorus, for ever", () => {
  const b = bars(O, 36);
  assert.deepEqual(b.slice(0, 12).map((x) => x.chord), [...BLUES_PROGRESSION]);
  assert.deepEqual(b.slice(24).map((x) => x.chord), [...BLUES_PROGRESSION]);
  assert.deepEqual(b.map((x) => x.chorus), [...Array(12).fill(0), ...Array(12).fill(1), ...Array(12).fill(2)]);
});

test("every bar has a pad on beat 0 and a bass note on beat 0 (no hole in the sound)", () => {
  for (const bar of bars(O, 48)){
    const at0 = (kind) => bar.events.filter((e) => e.kind === kind && e.beat === 0);
    assert.equal(at0("pad").length, 1);
    assert.equal(at0("bass").length, 1);
  }
});

test("events are in order, inside the bar, with sane pitches and velocities", () => {
  for (const bar of bars(O, 48)){
    const beats = bar.events.map((e) => e.beat);
    assert.deepEqual(beats, [...beats].sort((a, b) => a - b));
    for (const e of bar.events){
      assert.ok(e.beat >= 0 && e.beat < 4, "beat " + e.beat);
      assert.ok(e.vel > 0 && e.vel <= 1);
      assert.ok(["pad", "keys", "bass", "hat"].includes(e.kind));
      for (const m of e.midi) assert.ok(m >= 30 && m <= 100, "midi " + m);
      if (e.kind !== "hat") assert.ok(e.midi.length > 0);
    }
  }
});

test("the music varies: a long run has many different bars", () => {
  const sig = (b) => JSON.stringify(b.events);
  assert.ok(new Set(bars(O, 48).map(sig)).size >= 40);
});

test("swing: an off-beat comping hit lands at the swing share of the beat", () => {
  const hits = bars({ ...O, swing: 67 }, 60).flatMap((b) => b.events).filter((e) => e.kind === "keys").map((e) => e.beat);
  assert.ok(hits.some((b) => Math.abs(b % 1 - 0.67) < 1e-9));
});

test("with no chances the bar is only pad, comping and a full bass line", () => {
  const b = bars({ ...O, hatPct: 0, fillPct: 0, restPct: 0 }, 24);
  for (const bar of b){
    assert.ok(bar.events.every((e) => e.kind !== "hat"));
    assert.equal(bar.events.filter((e) => e.kind === "bass").length, 4);
  }
});

test("the bass leads into the next chord's root by a half step", () => {
  const b = bars({ ...O, restPct: 0 }, 12);
  const lastNote = (bar) => bar.events.filter((e) => e.kind === "bass").at(-1).midi[0];
  const rootOf = (bar) => bar.events.filter((e) => e.kind === "bass")[0].midi[0];
  for (let i = 0; i < 11; i++)
    if (rootOf(b[i]) !== rootOf(b[i + 1])) assert.equal(Math.abs(lastNote(b[i]) - rootOf(b[i + 1])), 1);
});

test("the config block is checked; a bad one is named", () => {
  assert.equal(checkAudio(AUDIO), null);
  assert.match(checkAudio({ ...AUDIO, music: 101 }), /audio\.music/);
  assert.match(checkAudio({ ...AUDIO, extra: 1 }), /unknown audio\.extra/);
  assert.match(checkAudio({ ...AUDIO, tickMs: AUDIO.aheadMs }), /tickMs/);
  assert.ok(AUDIO.music <= AUDIO.cue, "the music is quieter than the cues");
});

test("every cue is a short list of soft tones", () => {
  for (const [name, tones] of Object.entries(CUES)){
    assert.ok(tones.length > 0, name);
    for (const t of tones){
      assert.ok(["sine", "triangle"].includes(t.wave), name + " wave");
      assert.ok(t.at + t.dur <= 1.5, name + " is short");
      assert.ok(t.gain > 0 && t.gain <= 0.8, name + " gain");
    }
  }
});
