// src/adapters/audio-webaudio/sound-groups.js — the player's volume knobs:
// one gain node per sound group (src/config/audio.js SOUND_GROUPS). "master"
// sits between the mix's master and the limiter; every other group feeds the
// mix's master. A level glides there in GLIDE_TC s, so a slider never clicks.
// CUE_GROUP: a cue name -> its group (a cue not listed is a game sound, "sfx");
// RIFF_GROUP: a riff kind -> its group.
//   createSoundGroups(ctx, {names, master, out, levels}) -> {node(g), set(g, gain)}
const GLIDE_TC = 0.02;
export const SFX = "sfx";
export const CUE_GROUP = Object.freeze({ order: "ui", delivered: "ui" });
// a riff kind (riffs.js) -> its group
export const RIFF_GROUP = Object.freeze({ danger: "riffDanger", log: "riffLog" });
export const cueGroupOf = (name) => (Object.hasOwn(CUE_GROUP, name) ? CUE_GROUP[name] : SFX);

export function createSoundGroups(ctx, { names, master, out, levels }){
  const nodes = {};
  for (const g of names){
    const n = ctx.createGain();
    n.gain.value = Object.hasOwn(levels, g) ? levels[g] : 1;
    nodes[g] = n;
  }
  // the master group: mix master -> it -> out; the rest: it -> mix master
  const DEST = { master: () => out };
  for (const g of names) nodes[g].connect((DEST[g] || (() => master))());
  if (nodes.master) master.connect(nodes.master); else master.connect(out);
  return {
    node: (g) => nodes[g],
    set(g, gain){
      if (!nodes[g]) return;
      nodes[g].gain.cancelScheduledValues(ctx.currentTime);
      nodes[g].gain.setTargetAtTime(gain, ctx.currentTime, GLIDE_TC);
    },
  };
}
