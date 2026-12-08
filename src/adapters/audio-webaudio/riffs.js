// src/adapters/audio-webaudio/riffs.js — plays riff-seq.js's riffs on the
// distortion guitar (guitar.js): one amp per riff, closed when its last note
// has rung out, and the music ducked under it (its bus dips to riffDuckPct
// and comes back as the riff ends). One riff at a time: a riff asked for
// while another still plays is dropped. The cooldown of a kind is the app's
// (src/app/audio/riff-gate.js).
//   createRiffs({ctx, dest, destOf(kind)?: a kind's own output (its volume
//   group; dest by default), musicGain: the music bus's gain AudioParam,
//   seq: createRiffSeq(...), numbers: AUDIO}) -> {play(kind) -> boolean}
import { createAmp, playRiffNote } from "./guitar.js";

const PCT = 100, DUCK_IN_TC = 0.03, DUCK_OUT_TC = 0.25, SOON = 0.02;

// a kind -> its tempo's key in the AUDIO numbers
const BPM_KEY = Object.freeze({ danger: "riffDangerBpm", log: "riffLogBpm" });

export function createRiffs({ ctx, dest, destOf = () => dest, musicGain, seq, numbers }){
  let busyUntil = -Infinity;
  const musicLevel = numbers.music / PCT;

  function duck(t0, t1){
    musicGain.cancelScheduledValues(t0);
    musicGain.setTargetAtTime(musicLevel * numbers.riffDuckPct / PCT, t0, DUCK_IN_TC);
    musicGain.setTargetAtTime(musicLevel, t1, DUCK_OUT_TC);
  }

  return {
    play(kind){
      if (!Object.hasOwn(BPM_KEY, kind)) return false;
      const t0 = ctx.currentTime + SOON;
      if (t0 < busyUntil) return false;
      const riff = seq.next(kind, numbers[BPM_KEY[kind]]);
      if (!riff) return false;
      const amp = createAmp(ctx, destOf(kind), { drive: numbers.riffDrive, toneHz: numbers.riffToneHz });
      // every riff ends on its longest, open note: when it stops, the amp goes
      const lastAt = riff.events.length - 1;
      let end = t0;
      riff.events.forEach((ev, i) => {
        end = Math.max(end, playRiffNote(ctx, amp, ev, t0, i === lastAt ? () => amp.close() : null));
      });
      busyUntil = end;
      duck(t0, t0 + riff.dur);
      return true;
    },
  };
}
