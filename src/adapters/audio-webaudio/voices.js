// src/adapters/audio-webaudio/voices.js — the synthesis: one note of a voice,
// one noise stroke, one cue tone, on an AudioContext. No decisions here (what
// to play and when is blues-seq.js / music.js / cue-map); only sound.
import { A4, FLOOR, VOICES, HAT } from "./voice-table.js";

export const hz = (midi) => A4.hz * 2 ** ((midi - A4.midi) / A4.octave);

// level 0 -> peak over `attack`, held to `hold`, then an exponential fade over `release`
export function envelope(param, t, peak, attack, hold, release){
  param.setValueAtTime(FLOOR, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.setValueAtTime(peak, t + attack + hold);
  param.exponentialRampToValueAtTime(FLOOR, t + attack + hold + release);
}

function tonal(ctx, dest, spec, t, freq, dur, vel){
  const out = ctx.createGain(), lp = ctx.createBiquadFilter();
  lp.type = "lowpass"; lp.frequency.value = spec.cutoff; lp.Q.value = spec.q;
  envelope(out.gain, t, spec.peak * vel, spec.attack, Math.max(0, spec.hold * dur - spec.attack), spec.release);
  lp.connect(out); out.connect(dest);
  const stop = t + spec.attack + spec.hold * dur + spec.release + 0.05;
  for (const p of spec.partials){
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = p.wave; o.frequency.value = freq * p.ratio; o.detune.value = p.detune; g.gain.value = p.gain;
    o.connect(g); g.connect(lp);
    o.start(t); o.stop(stop);
  }
}

// kind -> how that event plays: {midi[], t, dur s, vel} on dest
export function createVoices(ctx, noise){
  const note = (name) => (dest, ev) => ev.midi.forEach((m, i) =>
    tonal(ctx, dest, VOICES[name], ev.t + i * VOICES[name].strum, hz(m), ev.dur, ev.vel));
  const hat = (dest, ev) => {
    const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noise; bp.type = "bandpass"; bp.frequency.value = HAT.center; bp.Q.value = HAT.q;
    envelope(g.gain, ev.t, HAT.peak * ev.vel, HAT.attack, 0, HAT.release);
    src.connect(bp); bp.connect(g); g.connect(dest);
    src.start(ev.t); src.stop(ev.t + HAT.attack + HAT.release + 0.05);
  };
  return { pad: note("pad"), keys: note("keys"), bass: note("bass"), hat };
}

// one cue tone at absolute time t
export function cueTone(ctx, dest, tone, t){
  const o = ctx.createOscillator(), g = ctx.createGain(), at = t + tone.at;
  o.type = tone.wave; o.frequency.setValueAtTime(tone.hz, at);
  if (tone.to) o.frequency.exponentialRampToValueAtTime(tone.to, at + tone.dur);
  envelope(g.gain, at, tone.gain, Math.min(0.01, tone.dur / 4), 0, tone.dur);
  o.connect(g); g.connect(dest);
  o.start(at); o.stop(at + tone.dur + 0.08);
}

// a buffer of white noise (made from a fixed integer stream, not Math.random: the same every run)
export function makeNoise(ctx, seconds){
  const n = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  let a = 123456789;
  for (let i = 0; i < n; i++){ a = (Math.imul(a, 1664525) + 1013904223) >>> 0; d[i] = a / 2147483648 - 1; }
  return buf;
}
