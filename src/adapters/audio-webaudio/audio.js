// src/adapters/audio-webaudio/audio.js — the audio port (src/ports/audio.js)
// over Web Audio: every sound is synthesized here, no file is loaded. The
// AudioContext is made on unlock() — the first user gesture — because the
// browser allows sound only after one. Chain: cues, riffs and music ->
// master -> a soft limiter -> the speakers. A hidden tab suspends it all.
//   createAudio({numbers: AUDIO, win, doc, seed}) -> Audio
import { createBlues } from "./blues-seq.js";
import { createMusic } from "./music.js";
import { createVoices, cueTone, makeNoise } from "./voices.js";
import { CUES } from "./cue-table.js";
import { createRiffSeq } from "./riff-seq.js";
import { createRiffs } from "./riffs.js";

const PCT = 100, MS = 1000, FADE_TC = 3, NOISE_SEC = 1;
const LIMITER = Object.freeze({ threshold: -14, knee: 24, ratio: 6, attack: 0.005, release: 0.25 });

export function createAudio({ numbers, win, doc, seed }){
  let on = true, ctx = null, cueBus = null, music = null, master = null, riffs = null;
  const lastAt = new Map();

  function build(){
    const Ctor = win.AudioContext || win.webkitAudioContext;
    if (!Ctor) return;
    ctx = new Ctor();
    const lim = ctx.createDynamicsCompressor();
    for (const k of Object.keys(LIMITER)) lim[k].value = LIMITER[k];
    lim.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = on ? numbers.master / PCT : 0;
    master.connect(lim);
    cueBus = ctx.createGain(); cueBus.gain.value = numbers.cue / PCT; cueBus.connect(master);
    const musicBus = ctx.createGain(); musicBus.gain.value = numbers.music / PCT; musicBus.connect(master);
    const rootSeed = numbers.seed || (Date.now() >>> 0) || 1;
    music = createMusic({ ctx, dest: musicBus, voices: createVoices(ctx, makeNoise(ctx, NOISE_SEC)),
      seq: createBlues({ seed: seed || rootSeed, root: numbers.root, swing: numbers.swing, hatPct: numbers.hatPct,
                         fillPct: numbers.fillPct, restPct: numbers.restPct }), numbers });
    const riffBus = ctx.createGain(); riffBus.gain.value = numbers.riff / PCT; riffBus.connect(master);
    riffs = createRiffs({ ctx, dest: riffBus, musicGain: musicBus.gain, numbers,
      seq: createRiffSeq({ seed: (seed || rootSeed) + 1, root: numbers.root }) });
    if (on) music.start();
  }
  const fadeMaster = (v) => {
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(v, ctx.currentTime, numbers.fadeMs / MS / FADE_TC);
  };
  const onHidden = () => {
    if (!ctx) return;
    if (doc.hidden) ctx.suspend(); else ctx.resume();
  };
  if (doc && doc.addEventListener) doc.addEventListener("visibilitychange", onHidden);

  return {
    unlock(){
      if (!ctx) build();
      if (ctx && ctx.state === "suspended" && !(doc && doc.hidden)) ctx.resume();
    },
    cue(name){
      const tones = CUES[name];
      if (!ctx || !on || !tones) return;
      const now = ctx.currentTime;
      if (now - (lastAt.get(name) ?? -Infinity) < numbers.cueGapMs / MS) return;
      lastAt.set(name, now);
      for (const tone of tones) cueTone(ctx, cueBus, tone, now);
    },
    riff(kind){
      if (!ctx || !on) return false;
      return riffs.play(kind);
    },
    setEnabled(v){
      on = !!v;
      if (!ctx) return;
      fadeMaster(on ? numbers.master / PCT : 0);
      if (on) music.start(); else music.stop();
    },
    enabled: () => on,
    dispose(){
      if (doc && doc.removeEventListener) doc.removeEventListener("visibilitychange", onHidden);
      if (music) music.stop();
      if (ctx) ctx.close();
      ctx = null;
    },
  };
}
