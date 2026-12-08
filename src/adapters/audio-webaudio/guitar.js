// src/adapters/audio-webaudio/guitar.js — the distortion guitar, synthesized:
// an amp (high-pass -> overdrive curve -> mid bump -> cabinet low-pass) and
// the strings that feed it. Only sound; which riff and when is riff-seq.js /
// riffs.js. The sound design numbers are voice-table.js GUITAR.
//   driveCurve(k, points) -> Float32Array: a soft-clip (tanh) curve
//   createAmp(ctx, dest, {drive: 1..100, toneHz}) -> {input, close()}
//   playRiffNote(ctx, amp, ev, t0, onEnd?): one step of a riff (riff-seq.js's
//   event); onEnd runs when its last string has stopped
import { GUITAR as G } from "./voice-table.js";
import { hz, envelope } from "./voices.js";

const PCT = 100, OCTAVE = 12, STOP_PAD = 0.05;

export function driveCurve(k, points = G.amp.curvePoints){
  const c = new Float32Array(points), norm = Math.tanh(k);
  for (let i = 0; i < points; i++){
    const x = (i * 2) / (points - 1) - 1;
    c[i] = Math.tanh(k * x) / norm;
  }
  return c;
}

const filter = (ctx, type, freq, q) => {
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  return f;
};

export function createAmp(ctx, dest, { drive, toneHz }){
  const A = G.amp;
  const input = ctx.createGain(), shaper = ctx.createWaveShaper(), out = ctx.createGain();
  const low = filter(ctx, "highpass", A.lowCut, A.cabQ);
  const mid = filter(ctx, "peaking", A.midHz, A.midQ);
  const cab = filter(ctx, "lowpass", toneHz, A.cabQ);
  input.gain.value = G.pre;
  mid.gain.value = A.midDb;
  shaper.curve = driveCurve(1 + (A.drive * drive) / PCT);
  shaper.oversample = "4x";
  out.gain.value = A.out;
  input.connect(low); low.connect(shaper); shaper.connect(mid); mid.connect(cab); cab.connect(out); out.connect(dest);
  return { input, close(){ input.disconnect(); out.disconnect(); } };
}

// a pitch glide: a slide up from below the note, or a bend up over its first part
function glide(param, f, ev, t){
  if (ev.slide){
    param.setValueAtTime(f * 2 ** (-ev.slide / OCTAVE), t);
    param.exponentialRampToValueAtTime(f, t + Math.min(G.slideSec, ev.dur / 2));
    return;
  }
  param.setValueAtTime(f, t);
  if (ev.bend) param.linearRampToValueAtTime(f * 2 ** (ev.bend / OCTAVE), t + ev.dur * G.bendShare);
}

// one string: two detuned saws and a sub square through the pick's filter
function string(ctx, amp, f, ev, t, onEnd){
  const P = ev.mute ? G.mute : G.open;
  const env = ctx.createGain(), pick = filter(ctx, "lowpass", P.cutoff, 0.5);
  envelope(env.gain, t, ev.vel, P.attack, Math.max(0, P.hold * ev.dur - P.attack), P.release);
  pick.connect(env); env.connect(amp.input);
  const stop = t + P.attack + P.hold * ev.dur + P.release + STOP_PAD;
  const parts = [{ wave: "sawtooth", ratio: 1, detune: -G.detune, gain: 1 },
                 { wave: "sawtooth", ratio: 1, detune: G.detune, gain: 1 },
                 { wave: "square", ratio: 0.5, detune: 0, gain: G.subGain }];
  let last = null;
  for (const p of parts){
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = p.wave; o.detune.value = p.detune; g.gain.value = p.gain;
    glide(o.frequency, f * p.ratio, ev, t);
    o.connect(g); g.connect(pick);
    o.start(t); o.stop(stop);
    last = o;
  }
  if (onEnd) last.onended = onEnd;
  return stop;
}

/** one riff step at t0 + ev.t; answers when its last string stops (s) */
export function playRiffNote(ctx, amp, ev, t0, onEnd){
  let end = t0;
  ev.midi.forEach((m, i) => {
    end = Math.max(end, string(ctx, amp, hz(m), ev, t0 + ev.t, i === ev.midi.length - 1 ? onEnd : null));
  });
  return end;
}
