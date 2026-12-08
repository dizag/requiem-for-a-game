import { test } from "node:test";
import assert from "node:assert/strict";
import { createMusic } from "../src/adapters/audio-webaudio/music.js";
import { createVoices, cueTone, makeNoise } from "../src/adapters/audio-webaudio/voices.js";
import { createBlues } from "../src/adapters/audio-webaudio/blues-seq.js";
import { createAudio } from "../src/adapters/audio-webaudio/audio.js";
import { CUES } from "../src/adapters/audio-webaudio/cue-table.js";
import { AUDIO } from "../src/config/audio.js";

// a recording stand-in for an AudioContext: no sound, only the calls
function fakeCtx(){
  const log = [];
  const param = () => new Proxy({ value: 0 }, { get: (o, k) => (k in o ? o[k] : (...a) => { log.push(["param", k, ...a]); }) });
  const node = (type) => new Proxy({ type, gain: param(), frequency: param(), detune: param(), Q: param(), buffer: null },
    { get: (o, k) => (k in o ? o[k] : (...a) => { log.push([type, k, ...a]); }), set: (o, k, v) => { o[k] = v; return true; } });
  const ctx = { currentTime: 0, sampleRate: 100, state: "running", log,
    destination: node("dest"), suspend(){ ctx.state = "suspended"; }, resume(){ ctx.state = "running"; }, close(){},
    createGain: () => node("gain"), createOscillator: () => node("osc"), createBiquadFilter: () => node("filter"),
    createBufferSource: () => node("src"), createDynamicsCompressor: () => node("comp"),
    createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }) };
  return ctx;
}
const fakeTimers = () => { const t = { fn: null, ms: 0, cleared: 0,
  every(f, ms){ t.fn = f; t.ms = ms; return 1; }, clear(){ t.cleared++; t.fn = null; } }; return t; };

function rig(over = {}){
  const ctx = fakeCtx(), timers = fakeTimers(), played = [];
  const voices = { pad: (d, e) => played.push(["pad", e]), keys: (d, e) => played.push(["keys", e]),
                   bass: (d, e) => played.push(["bass", e]), hat: (d, e) => played.push(["hat", e]) };
  const seq = createBlues({ seed: 3, root: AUDIO.root });
  const m = createMusic({ ctx, dest: ctx.destination, voices, seq, numbers: { ...AUDIO, ...over }, timers });
  return { ctx, timers, played, m };
}
const spb = 60 / AUDIO.bpm;

test("the scheduler fills the look-ahead and keeps it filled as time passes: endless, no gap", () => {
  const { ctx, timers, played, m } = rig();
  m.start();
  assert.equal(m.playing(), true);
  assert.equal(timers.ms, AUDIO.tickMs);
  const pads = () => played.filter(([k]) => k === "pad").map(([, e]) => e.t);
  assert.ok(pads().length >= 1);
  for (let i = 0; i < 6000; i++){ ctx.currentTime += AUDIO.tickMs / 1000; timers.fn(); }
  const t = pads();
  assert.ok(t.length > 40, "many bars: " + t.length);
  for (let i = 1; i < t.length; i++) assert.ok(Math.abs(t[i] - t[i - 1] - 4 * spb) < 1e-9, "bars follow without a gap or a restart");
  assert.ok(t.at(-1) >= ctx.currentTime, "scheduled ahead of the clock");
});

test("each pad outlasts its bar, so the next one swells in over its end (a crossfade)", () => {
  const { ctx, timers, played, m } = rig();
  m.start();
  for (let i = 0; i < 100; i++){ ctx.currentTime += AUDIO.tickMs / 1000; timers.fn(); }
  const pads = played.filter(([k]) => k === "pad").map(([, e]) => e);
  for (const p of pads) assert.ok(p.dur > 4 * spb, "the pad rings past the bar line");
  assert.ok(Math.abs(pads[0].dur - pads[1].t + pads[0].t - AUDIO.overlapMs / 1000) < 1e-9);
});

test("a late timer (a throttled tab) catches up in the next call, in order", () => {
  const { ctx, timers, played, m } = rig();
  m.start();
  ctx.currentTime += 40;
  timers.fn();
  const ts = played.map(([, e]) => e.t);
  assert.ok(ts.length > 0);
  const pads = played.filter(([k]) => k === "pad").map(([, e]) => e.t);
  assert.ok(pads.at(-1) > 40 && pads.length >= 3);
  assert.deepEqual(pads, [...pads].sort((a, b) => a - b));
});

test("stop halts the timer and fades; start again goes on from the sequencer, not from bar one", () => {
  const { ctx, timers, played, m } = rig();
  m.start(); m.start();
  m.stop(); m.stop();
  assert.equal(m.playing(), false);
  assert.equal(timers.cleared, 1);
  const before = played.length;
  ctx.currentTime += 100;
  m.start();
  assert.ok(played.length > before);
  const firstAfter = played.slice(before).find(([k]) => k === "pad")[1];
  assert.ok(firstAfter.t >= 100, "no old bar is replayed in the past");
});

test("the real voices and cues run on a context without error", () => {
  const ctx = fakeCtx();
  const v = createVoices(ctx, makeNoise(ctx, 1));
  for (const [kind, midi] of [["pad", [50, 54, 60]], ["keys", [52, 58]], ["bass", [40]], ["hat", []]])
    v[kind](ctx.destination, { midi, t: 1, dur: 2, vel: 0.5 });
  for (const tones of Object.values(CUES)) for (const tone of tones) cueTone(ctx, ctx.destination, tone, 0);
  assert.ok(ctx.log.length > 50);
});

test("the audio port: silent before unlock, cues gated by on/off and the gap, a toggle stops the music", () => {
  const ctx = fakeCtx();
  const win = { AudioContext: function(){ return ctx; } };
  const doc = { hidden: false, addEventListener(){}, removeEventListener(){} };
  const a = createAudio({ numbers: AUDIO, win, doc, seed: 5 });
  const oscs = () => ctx.log.filter((l) => l[0] === "osc" && l[1] === "start").length;
  a.cue("die");
  assert.equal(oscs(), 0, "no sound before the first gesture");
  a.unlock(); a.unlock();
  const base = oscs();
  a.cue("order");
  const one = oscs() - base;
  assert.equal(one, CUES.order.length);
  a.cue("order");
  assert.equal(oscs() - base, one, "the same cue again at once is held back");
  ctx.currentTime += 1;
  a.cue("order");
  assert.equal(oscs() - base, 2 * one);
  a.setEnabled(false);
  assert.equal(a.enabled(), false);
  ctx.currentTime += 1;
  a.cue("die");
  assert.equal(oscs() - base, 2 * one, "off: silent");
  a.setEnabled(true);
  a.cue("die");
  assert.ok(oscs() - base > 2 * one);
  a.cue("no such cue");
  a.dispose();      // stops the music's timer
});

test("the audio port without Web Audio does nothing and does not throw", () => {
  const a = createAudio({ numbers: AUDIO, win: {}, doc: { hidden: false } });
  a.unlock(); a.cue("die"); a.setEnabled(false); a.setEnabled(true); a.dispose();
});
